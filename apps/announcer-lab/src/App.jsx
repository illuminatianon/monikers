import React, { useEffect, useRef, useState } from 'react';
import { alignedEntries, canonical, latest, list, mergeEntry, mergeMetrics, variantId } from './session-state.js';
import { distribution as sorted, metric, percentile, sessionMetrics, validPlayback } from './metrics.js';
import { historyStale, classifyModifiers, normalizeTag } from '@monikers/announcer';

const request = async (url, options = {}) => {
  const response = await fetch(url, {
    ...options,
    headers: options.body instanceof FormData ? options.headers : { 'Content-Type': 'application/json', ...options.headers },
  });
  if (!response.ok) {
    const body = await response.text();
    let message = body;
    try { const parsed = JSON.parse(body); message = parsed.error || parsed.message || body; } catch { /* The server returned plain text. */ }
    throw new Error(message || `${response.status} ${response.statusText}`);
  }
  if (response.status === 204) return null;
  return response.json();
};
const put = (url, value) => request(url, { method: 'PUT', body: JSON.stringify(value) });
const post = (url, value, signal) => request(url, { method: 'POST', body: JSON.stringify(value), signal });
const pretty = (value) => JSON.stringify(value, null, 2);

const eventText = (event) => {
  if (typeof event === 'string') return event;
  return event?.description || event?.text || event?.name || event?.type || 'Untitled event';
};
const ms = (value) => typeof value === 'number' && Number.isFinite(value) ? `${Math.round(value)} ms` : '—';
const field = (label, value, onChange, props = {}) => <label className="field"><span>{label}</span><input value={value ?? ''} onChange={(event) => onChange(event.target.value)} {...props} /></label>;
const area = (label, value, onChange, rows = 4, hint) => <label className="field"><span>{label}</span>{hint && <small>{hint}</small>}<textarea rows={rows} value={value ?? ''} onChange={(event) => onChange(event.target.value)} /></label>;
const tagName = (tag) => typeof tag === 'string' ? tag : tag?.tag || '';
const summary = (session, observations = []) => {
  const variants = list(session?.entries).map(canonical).filter(Boolean);
  const generated = variants.filter((item) => item.dialogue);
  const counts = new Map();
  let unknownCount = 0, unauthorizedCount = 0, missingCount = 0, verifiedCount = 0, ineffectiveCount = 0;
  const catalog = list(session?.config?.modifierCatalog);
  const requested = list(session?.config?.persona?.modifiers).map(tagName).filter(Boolean);
  let taggedCount = 0;
  for (const variant of generated) {
    const occurrences = classifyModifiers(variant.dialogue, { catalog, selected: requested, observations,
      model: session?.config?.persona?.ttsModel, provider: variant.requestInspector?.tts?.responseMetadata?.provider,
      voice: variant.voice || session?.config?.persona?.voice });
    if (occurrences.length) taggedCount++;
    missingCount += list(variant.missingModifiers).length;
    for (const occurrence of occurrences) {
      const tag = normalizeTag(occurrence.tag);
      counts.set(tag, (counts.get(tag) || 0) + 1);
      if (occurrence.state === 'unknown') unknownCount++;
      if (occurrence.state.startsWith('unselected')) unauthorizedCount++;
      if (occurrence.verifiedObservations.some((item) => item.effectObservation === 'audible intended effect')) verifiedCount++;
      if (occurrence.verifiedObservations.some((item) => ['no effect', 'spoken literally'].includes(item.effectObservation))) ineffectiveCount++;
    }
  }
  const metrics = sessionMetrics(session);
  return { variants, generated, counts, requested, taggedCount, unknownCount, unauthorizedCount,
    missingCount, verifiedCount, ineffectiveCount, promptTokens: metrics.inputTokens, completionTokens: metrics.outputTokens,
    tokenObservations: metrics.totalLlm.filter((item) => metric(item.metrics, 'promptTokens', 'completionTokens') != null).length,
    cost: metrics.selectedLlmCost, averageWords: metrics.words, averageMediaMs: metrics.audioAverage,
    mediaCount: metrics.selected.filter((item) => metric(item.metrics?.clientTiming, 'audioMediaDurationMs') != null).length };
};
const MetricDistribution = ({ label, values }) => <div className="metric-distribution"><span>{label} <small>n={values.length}</small></span><strong>{ms(percentile(values, .5))} / {ms(percentile(values, .95))}</strong></div>;
const measurementWarnings = (metrics) => list(metrics?.measurementFlags).map(String);


export default function App() {
  const [bootstrap, setBootstrap] = useState({ personas: [], scenarios: [], sessions: [], modifiers: [], hasKey: false });
  const [personaId, setPersonaId] = useState('');
  const [scenarioId, setScenarioId] = useState('');
  const [personaDraft, setPersonaDraft] = useState(null);
  const [scenarioDraft, setScenarioDraft] = useState('');
  const [modifierDraft, setModifierDraft] = useState('[]');
  const [session, setSession] = useState(null);
  const [selectedIndex, setSelectedIndex] = useState(0);
  const [variantIndex, setVariantIndex] = useState(-1);
  const [historyCount, setHistoryCount] = useState(6);
  const [contextMode, setContextMode] = useState('full');
  const [promptStrategy, setPromptStrategy] = useState('illustrative');
  const [modifierUsage, setModifierUsage] = useState('');
  const [executionMode, setExecutionMode] = useState('voice');
  const [modifierPolicy, setModifierPolicy] = useState('flag');
  const [mode, setMode] = useState('live');
  const [replayTiming, setReplayTiming] = useState('continuous');
  const [interEventGap, setInterEventGap] = useState(0);
  const [runState, setRunState] = useState('idle');
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [comparisonId, setComparisonId] = useState('');
  const [comparison, setComparison] = useState(null);
  const [keyDraft, setKeyDraft] = useState('');
  const [notes, setNotes] = useState({});
  const [audition, setAudition] = useState({ text: '', voice: '', model: '', instructions: '' });
  const [auditionResult, setAuditionResult] = useState(null);
  const [auditions, setAuditions] = useState([]);
  const [auditionNotes, setAuditionNotes] = useState('');
  const [auditionEffect, setAuditionEffect] = useState('');
  const [matrixTags, setMatrixTags] = useState([]);
  const [matrixVoices, setMatrixVoices] = useState(null);
  const [customMatrixTag, setCustomMatrixTag] = useState('');
  const fileRef = useRef(null);
  const audioRef = useRef(null);
  const sessionRef = useRef(null);
  const controllerRef = useRef(null);
  const runRef = useRef(0);
  const stateRef = useRef('idle');
  const playbackResolve = useRef(null);
  const resumeRef = useRef(null);
  const pausedRef = useRef(false);
  const pausedAtRef = useRef(null);
  const pausedTotalRef = useRef(0);
  const notesKey = session ? `monikers-notes:${session.id}` : '';
  const entries = list(session?.entries);
  const selected = entries[selectedIndex];
  const variants = list(selected?.variants);
  const variant = variants[variantIndex < 0 ? variants.length - 1 : variantIndex];
  let dialogueSource = variant;
  const seenSources = new Set();
  while (dialogueSource?.sourceVariantId && !seenSources.has(dialogueSource.sourceVariantId)) {
    seenSources.add(dialogueSource.sourceVariantId);
    const source = variants.find((item, index) => variantId(item, index) === dialogueSource.sourceVariantId);
    if (!source) break;
    dialogueSource = source;
  }
  const llmInspector = dialogueSource?.requestInspector?.llm || variant?.requestInspector?.llm;
  const persona = list(bootstrap.personas).find((item) => item.id === personaId);
  const scenario = list(bootstrap.scenarios).find((item) => item.id === scenarioId);
  const selectedModifiers = (() => { try { return list(personaDraft?.modifiersText === undefined ? personaDraft?.modifiers : JSON.parse(personaDraft.modifiersText)); } catch { return list(personaDraft?.modifiers); } })();
  const catalog = list(bootstrap.modifiers);
  const modifierGroups = Object.groupBy(catalog, (item) => item.category || 'Other');
  const knownTags = new Set(catalog.map((item) => normalizeTag(item.tag)));
  const unknownPersonaTags = selectedModifiers.filter((tag) => !knownTags.has(normalizeTag(tag)));
  const selectedModifierNames = new Set(selectedModifiers.map(normalizeTag));
  const setSelectedModifiers = (items, checked) => {
    const changing = new Set(items.map((item) => normalizeTag(item.tag)));
    const next = selectedModifiers.filter((tag) => !changing.has(normalizeTag(tag)));
    if (checked) next.push(...items.map((item) => item.tag));
    setPersonaDraft({ ...personaDraft, modifiers: next, modifiersText: undefined });
  };
  const personaDirty = !!personaDraft && JSON.stringify(personaDraft) !== JSON.stringify(persona);
  const scenarioDirty = !!scenario && scenarioDraft !== pretty(scenario);

  const updateSession = (value) => { sessionRef.current = value; setSession(value); };
  const applyEntry = (update) => updateSession(mergeEntry(sessionRef.current, update));
  const applyMetrics = (update) => updateSession(mergeMetrics(sessionRef.current, update));
  const refresh = async () => {
    const data = await request('/api/bootstrap');
    setBootstrap(data);
    setPersonaId((current) => current || data.personas?.[0]?.id || '');
    setScenarioId((current) => current || data.scenarios?.[0]?.id || '');
    return data;
  };
  useEffect(() => { refresh().catch((failure) => setError(`Could not load lab data: ${failure.message}`)); }, []);
  useEffect(() => { setPersonaDraft(persona ? structuredClone(persona) : null); }, [personaId, bootstrap.personas]);
  useEffect(() => { setScenarioDraft(scenario ? pretty(scenario) : ''); }, [scenarioId, bootstrap.scenarios]);
  useEffect(() => { setModifierDraft(pretty(list(bootstrap.modifiers))); }, [bootstrap.modifiers]);
  useEffect(() => { setAudition((current) => ({ ...current, model: persona?.ttsModel || current.model, voice: persona?.voice || current.voice, instructions: persona?.ttsInstructions || current.instructions })); }, [personaId]);
  useEffect(() => { setMatrixTags([]); setMatrixVoices(null); setCustomMatrixTag(''); }, [personaId]);
  useEffect(() => { request('/api/auditions').then((items) => setAuditions(list(items))).catch((failure) => setError(`Could not load saved auditions: ${failure.message}`)); }, []);
  useEffect(() => {
    if (!notesKey) { setNotes({}); return; }
    try { setNotes(JSON.parse(localStorage.getItem(notesKey) || '{}')); } catch { setNotes({}); }
  }, [notesKey]);
  useEffect(() => () => { runRef.current++; controllerRef.current?.abort(); audioRef.current?.pause(); playbackResolve.current?.(); }, []);

  const action = async (label, work) => {
    setError(''); setNotice(''); setBusy(label);
    try { await work(); } catch (failure) { if (failure.name !== 'AbortError') setError(failure.message); }
    finally { setBusy(''); }
  };
  const personaPayload = () => {
    const payload = { ...personaDraft };
    for (const key of ['providerOrder', 'modifiers', 'examples', 'pronunciations']) {
      if (payload[`${key}Text`] !== undefined) {
        try { payload[key] = JSON.parse(payload[`${key}Text`]); }
        catch { throw new Error(`${key} must be valid JSON before saving.`); }
      }
      delete payload[`${key}Text`];
    }
    return payload;
  };
  const savePersona = () => action('Saving persona', async () => {
    const updated = await put(`/api/personas/${encodeURIComponent(personaId)}`, personaPayload());
    setBootstrap((data) => ({ ...data, personas: data.personas.map((item) => item.id === personaId ? updated : item) }));
    setPersonaDraft(structuredClone(updated));
    setNotice('Persona saved. New sessions will use this configuration.');
  });
  const createPersona = (duplicate = false) => action(duplicate ? 'Duplicating persona' : 'Creating persona', async () => {
    const source = duplicate ? personaPayload() : { ...persona, name: 'New announcer', systemInstructions: 'Describe this announcer.', examples: [], modifiers: [], pronunciations: [] };
    const created = await post('/api/personas', { ...source, id: undefined, name: duplicate ? `${source.name} copy` : source.name });
    setBootstrap((data) => ({ ...data, personas: [...data.personas, created] }));
    setPersonaId(created.id);
    setPersonaDraft(structuredClone(created));
    setNotice(duplicate ? 'Independent persona copy created.' : 'Persona created. Edit and save it before starting a session.');
  });
  const saveModifiers = () => action('Saving modifier catalog', async () => {
    const modifiers = JSON.parse(modifierDraft);
    if (!Array.isArray(modifiers)) throw new Error('Modifier catalog must be a JSON array.');
    const result = await put('/api/modifiers', { modifiers });
    setBootstrap((data) => ({ ...data, modifiers: result.modifiers }));
    setNotice('Modifier catalog saved. New generations will use it.');
  });
  const saveScenario = () => action('Saving scenario', async () => {
    const parsed = JSON.parse(scenarioDraft);
    if (!Array.isArray(parsed.events)) throw new Error('Scenario JSON must contain an events array.');
    const updated = await put(`/api/scenarios/${encodeURIComponent(scenarioId)}`, parsed);
    setBootstrap((data) => ({ ...data, scenarios: data.scenarios.map((item) => item.id === scenarioId ? updated || parsed : item) }));
    setNotice('Scenario saved. New sessions will use these events.');
  });
  const createScenario = (duplicate = false) => action(duplicate ? 'Duplicating scenario' : 'Creating scenario', async () => {
    const source = duplicate ? JSON.parse(scenarioDraft) : { name: 'New scenario', context: '', events: [{ type: 'custom', description: 'Describe the announcer event here.' }] };
    const created = await post('/api/scenarios', { name: duplicate ? `${source.name || 'Scenario'} copy` : source.name, events: source.events });
    const full = source.context ? await put(`/api/scenarios/${encodeURIComponent(created.id)}`, { ...source, id: created.id, name: created.name }) : created;
    setBootstrap((data) => ({ ...data, scenarios: [...data.scenarios, full || created] }));
    setScenarioId(created.id);
    setNotice(duplicate ? 'Scenario duplicated.' : 'Scenario created. Add events in the JSON editor.');
  });
  const importScenario = (file) => action('Importing scenario', async () => {
    const parsed = JSON.parse(await file.text());
    if (!Array.isArray(parsed.events)) throw new Error('Imported scenario must contain an events array.');
    const created = await post('/api/scenarios/import', parsed);
    setBootstrap((data) => ({ ...data, scenarios: [...data.scenarios, created] }));
    setScenarioId(created.id);
    setNotice('Scenario imported.');
  });
  const selectSession = (id) => action('Loading session', async () => {
    stop();
    const result = await request(`/api/sessions/${encodeURIComponent(id)}`);
    updateSession(result); setSelectedIndex(0); setVariantIndex(-1); setComparisonId(''); setComparison(null);
  });
  const newSession = async () => {
    if (!personaId || !scenarioId) throw new Error('Select a persona and scenario first.');
    if (personaDirty || scenarioDirty) throw new Error('Save persona and scenario edits before creating a session; generation uses saved snapshots.');
    const created = await post('/api/sessions', { personaId, scenarioId, historyCount: Number(historyCount), contextMode,
      modifierUsage: modifierUsage || persona?.modifierUsage || 'natural', modifierPolicy, promptStrategy });
    updateSession(created); setSelectedIndex(0); setVariantIndex(-1); setComparisonId(''); setComparison(null);
    const sessionSummary = { id: created.id, createdAt: created.createdAt, eventCount: created.entries.length,
      config: { personaId, scenarioId, personaName: persona?.name, scenarioName: scenario?.name } };
    setBootstrap((data) => ({ ...data, sessions: [sessionSummary, ...data.sessions.filter((item) => item.id !== created.id)] }));
    return created;
  };
  const generate = async (activeSession, index, stage = 'all', dispatchAt = performance.now(), sourceVariantId = null) => {
    controllerRef.current = new AbortController();
    const requestAt = performance.now();
    const result = await post(`/api/sessions/${encodeURIComponent(activeSession.id)}/events/${index}/generate`,
      { stage, modifierPolicy, ...(sourceVariantId ? { variantId: sourceVariantId } : {}), clientDispatchAt: new Date().toISOString(),
        clientTiming: { eventToRequestMs: requestAt - dispatchAt } }, controllerRef.current.signal);
    const responseAt = performance.now();
    const generatedVariant = result.entry.variants.at(-1);
    if (generatedVariant) generatedVariant.metrics = { ...generatedVariant.metrics,
      serializationMs: result.serializationMs, saveMs: result.saveMs,
      transportMs: Math.max(0, responseAt - requestAt - (generatedVariant.metrics.backendTotalMs || 0) -
        (result.serializationMs || 0) - (result.saveMs || 0)) };
    const updated = mergeEntry(sessionRef.current, result);
    updateSession(updated);
    const createdIndex = list(result.entry.variants).length - 1;
    const id = variantId(result.entry.variants[createdIndex], createdIndex);
    controllerRef.current = null;
    post(`/api/sessions/${encodeURIComponent(activeSession.id)}/events/${index}/timing`,
      { variantId: id, clientTiming: { eventToRequestMs: requestAt - dispatchAt, responseReceivedMs: responseAt - dispatchAt } })
      .then(applyMetrics).catch((failure) => setNotice(`Generation timing not saved: ${failure.message}`));
    return { session: updated, variantId: id, timing: { dispatchAt, requestAt, responseAt } };
  };
  const skip = (index) => action('Skipping event', async () => {
    const result = await post(`/api/sessions/${encodeURIComponent(session.id)}/events/${index}/skip`, {});
    applyEntry(result);
    setSelectedIndex(Math.min(index + 1, session.entries.length - 1));
  });
  const stop = () => {
    runRef.current++; controllerRef.current?.abort(); controllerRef.current = null;
    pausedRef.current = false; resumeRef.current?.(); resumeRef.current = null;
    pausedAtRef.current = null; pausedTotalRef.current = 0;
    audioRef.current?.pause(); if (audioRef.current) audioRef.current.currentTime = 0;
    playbackResolve.current?.(); playbackResolve.current = null;
    stateRef.current = 'idle'; setRunState('idle');
  };
  const pause = () => {
    if (stateRef.current !== 'running') return;
    pausedRef.current = true; stateRef.current = 'paused'; setRunState('paused');
    pausedAtRef.current = performance.now();
    audioRef.current?.pause();
  };
  const resume = () => {
    if (stateRef.current !== 'paused') return;
    if (pausedAtRef.current != null) pausedTotalRef.current += performance.now() - pausedAtRef.current;
    pausedAtRef.current = null;
    pausedRef.current = false; stateRef.current = 'running'; setRunState('running');
    if (audioRef.current?.src && playbackResolve.current) audioRef.current.play().catch((failure) => setError(`Playback could not resume: ${failure.message}`));
    resumeRef.current?.(); resumeRef.current = null;
  };
  const awaitResume = async (token) => {
    if (pausedRef.current && token === runRef.current) await new Promise((resolve) => { resumeRef.current = resolve; });
  };
  const playEntry = async (current, index, chosen, token, playbackKind, generationTiming = null) => {
    if (!chosen?.audioUrl) throw new Error(`Event ${index + 1} has no audio. Retry its TTS stage or skip it.`);
    await awaitResume(token);
    if (token !== runRef.current) return;
    setSelectedIndex(index);
    const audio = audioRef.current;
    const loadAt = performance.now();
    audio.src = chosen.audioUrl;
    audio.load();
    let playingAt = null;
    let endedAt = null;
    let startedAtIso = null;
    let pausesBeforePlaying = 0;
    let endedAtIso = null;
    await new Promise((resolve, reject) => {
      playbackResolve.current = resolve;
      audio.onplaying = () => { if (playingAt === null) {
        playingAt = performance.now(); startedAtIso = new Date().toISOString();
        pausesBeforePlaying = Math.max(0, pausedTotalRef.current - (generationTiming?.pausedBaseline || 0));
      } };
      audio.onended = () => { endedAt = performance.now(); endedAtIso = new Date().toISOString(); resolve(); };
      audio.onerror = () => reject(new Error(`Audio for event ${index + 1} could not be loaded.`));
      audio.play().catch(reject);
    });
    playbackResolve.current = null;
    if (token !== runRef.current) return;
    if (playingAt === null || endedAt === null) { setError('Audio ended without a playback-start event; timing was not recorded.'); return; }
    const duration = endedAt - playingAt;
    const timing = { playbackDurationMs: duration };
    let operatorPauseMs = 0;
    if (generationTiming && playbackKind === 'live') {
      timing.dispatchToRequestMs = generationTiming.requestAt - generationTiming.dispatchAt;
      timing.requestToResponseMs = generationTiming.responseAt - generationTiming.requestAt;
      timing.responseToPlayingMs = playingAt - generationTiming.responseAt;
      timing.dispatchToPlayingMs = playingAt - generationTiming.dispatchAt;
      operatorPauseMs = pausesBeforePlaying;
    }
    const actualIndex = current.entries[index].variants.findIndex((item) => item === chosen);
    const playedId = variantId(chosen, actualIndex);
    post(`/api/sessions/${encodeURIComponent(current.id)}/playback`, { index, variantId: playedId, kind: playbackKind,
      startedAt: startedAtIso, endedAt: endedAtIso, timing, duration,
      clientTiming: { eventToRequestMs: timing.dispatchToRequestMs,
        responseReceivedMs: timing.dispatchToPlayingMs == null ? undefined : timing.dispatchToRequestMs + timing.requestToResponseMs,
        audioLoadMs: playingAt - loadAt, eventToPlaybackMs: timing.dispatchToPlayingMs == null ? undefined : timing.dispatchToPlayingMs - operatorPauseMs,
        operatorPauseMs, playbackWallMs: duration, audioMediaDurationMs: Number.isFinite(audio.duration) ? audio.duration * 1000 : undefined,
        bufferedPlayback: true } })
      .then(applyMetrics).catch((failure) => setNotice(`Playback timing not saved for event ${index + 1}: ${failure.message}`));
  };
  const run = async ({ restart = false, single = false, pregen = false, replay = false, textOnly = false } = {}) => {
    if (stateRef.current === 'running') return;
    if (stateRef.current === 'paused' && !restart) { resume(); return; }
    stop();
    const token = runRef.current;
    stateRef.current = 'running'; setRunState('running'); setError(''); setNotice('');
    try {
      let current = restart || !sessionRef.current ? await newSession() : sessionRef.current;
      if (token !== runRef.current) return;
      const start = restart || replay ? 0 : selectedIndex;
      if (replay && !current.entries.some((item) => canonical(item)?.audioUrl)) throw new Error('Generate audio before replaying this session.');
      for (let index = start; index < current.entries.length && token === runRef.current; index++) {
        await awaitResume(token);
        if (token !== runRef.current) break;
        if (current.entries[index]?.status === 'skipped') continue;
        let chosen = canonical(current.entries[index]);
        let generatedNow = false;
        let generationTiming = null;
        if (!replay && (textOnly ? !chosen?.dialogue : !chosen?.audioUrl)) {
          const dispatchAt = performance.now();
          const pausedBaseline = pausedTotalRef.current;
          const chosenIndex = current.entries[index].variants.indexOf(chosen);
          const generated = await generate(current, index, chosen?.dialogue ? 'tts' : textOnly ? 'llm' : 'all', dispatchAt,
            chosen?.dialogue ? variantId(chosen, chosenIndex) : null);
          if (token !== runRef.current) break;
          current = generated.session;
          chosen = latest(current.entries[index]);
          generationTiming = { ...generated.timing, pausedBaseline };
          generatedNow = true;
        }
        if (pregen || textOnly) {
          if (single) { setSelectedIndex(Math.min(index + 1, current.entries.length - 1)); break; }
          continue;
        }
        if (replay && !chosen?.audioUrl) continue;
        if (replay) {
          const delay = replayTiming === 'latency'
            ? validPlayback(chosen) ?? ((metric(chosen?.metrics, 'llmMs') || 0) + (metric(chosen?.metrics, 'ttsMs') || 0))
            : index > start ? Number(interEventGap) : 0;
          if (delay > 0) {
            await new Promise((resolve) => { const timer = setTimeout(resolve, delay); resumeRef.current = () => { clearTimeout(timer); resolve(); }; });
            resumeRef.current = null;
          }
        }
        await playEntry(current, index, chosen, token, generatedNow ? 'live' : 'replay', generationTiming);
        if (single) { setSelectedIndex(Math.min(index + 1, current.entries.length - 1)); break; }
      }
      if (token === runRef.current) setNotice(textOnly ? 'Text-only generation complete. Generate audio per event or for this session when ready.' : pregen ? 'Pregeneration complete. Replay is ready.' : single ? 'Step complete.' : 'Playback complete.');
    } catch (failure) {
      if (token === runRef.current && failure.name !== 'AbortError') setError(failure.message);
    } finally {
      if (token === runRef.current) { stateRef.current = 'idle'; setRunState('idle'); controllerRef.current = null; }
    }
  };
  const retry = (stage) => action(`Retrying ${stage}`, async () => {
    const selectedVariantId = variant ? variantId(variant, variants.indexOf(variant)) : null;
    await generate(session, selectedIndex, stage, performance.now(), stage === 'tts' ? selectedVariantId : null);
    setVariantIndex(-1);
    setNotice(`${stage === 'all' ? 'Full generation' : stage.toUpperCase()} finished. Earlier variants remain available; adopt one to change subsequent history.`);
  });
  const adopt = () => action('Adopting performance', async () => {
    const result = await post(`/api/sessions/${encodeURIComponent(session.id)}/events/${selectedIndex}/adopt`,
      { variantId: variantId(variant, variants.indexOf(variant)) });
    applyEntry(result);
    setNotice('Canonical performance changed. Later variants with different historical context are marked stale; they are not regenerated.');
  });
  const generateSessionAudio = () => action('Generating session audio', async () => {
    if (!session) throw new Error('Start or open a text-only session first.');
    let current = session;
    let count = 0;
    for (let index = 0; index < current.entries.length; index++) {
      const entry = current.entries[index];
      const selected = canonical(entry);
      if (entry.status === 'skipped' || !selected?.dialogue || selected?.audioUrl) continue;
      const generated = await generate(current, index, 'tts', performance.now(), variantId(selected, entry.variants.indexOf(selected)));
      current = generated.session;
      count++;
    }
    setNotice(count ? `Generated audio for ${count} text-only event${count === 1 ? '' : 's'} without rerunning dialogue.` : 'No text-only events need audio.');
  });
  const auditionAudio = () => action('Generating audition', async () => {
    if (!audition.text.trim()) throw new Error('Enter text to audition.');
    controllerRef.current = new AbortController();
    const result = await post('/api/auditions', { ...audition, modifierPolicy }, controllerRef.current.signal);
    controllerRef.current = null;
    setAuditionResult(result);
    setAuditionNotes(result.notes || '');
    setAuditionEffect(result.effectObservation || '');
    setAuditions((items) => [result, ...items.filter((item) => item.id !== result.id)]);
    setNotice(result.audioUrl ? 'Audition saved. Play the clip below.' : `Audition attempt saved: ${result.error?.message || 'Synthesis failed.'}`);
  });
  const auditionMatrix = () => action('Generating audition matrix', async () => {
    if (!audition.text.trim()) throw new Error('Enter the shared audition line first.');
    const voices = matrixVoices ?? [personaDraft?.voice || audition.voice, personaDraft?.alternateVoice].filter(Boolean);
    if (!voices.length) throw new Error('Select at least one voice for the matrix.');
    const tags = [...new Set([...matrixTags, customMatrixTag.trim()].filter(Boolean))];
    const groupId = crypto.randomUUID();
    const controller = new AbortController();
    controllerRef.current = controller;
    let completed = 0;
    let failed = 0;
    try {
      for (const voice of voices) for (const tag of [null, ...tags]) {
        const text = tag ? `${tag} ${audition.text.trim()}` : audition.text.trim();
        const clip = await post('/api/auditions', { ...audition, text, voice, modifierPolicy, groupId, modifierTag: tag || 'baseline' }, controller.signal);
        setAuditions((items) => [clip, ...items.filter((item) => item.id !== clip.id)]);
        setAuditionResult(clip);
        setAuditionNotes(clip.notes || '');
        setAuditionEffect(clip.effectObservation === 'fails synthesis' ? 'synthesis failed' : clip.effectObservation || '');
        if (clip.error || clip.status === 'error' || !clip.audioUrl) failed++;
        else completed++;
      }
      setNotice(`Matrix ${groupId.slice(0, 8)}: ${completed} clips saved, ${failed} synthesis failures recorded. Listen and classify each outcome.`);
    } finally { controllerRef.current = null; }
  });
  const saveAuditionNote = () => action('Saving audition note', async () => {
    const updated = await request(`/api/auditions/${encodeURIComponent(auditionResult.id)}`, { method: 'PATCH', body: JSON.stringify({ notes: auditionNotes, ...(auditionEffect ? { effectObservation: auditionEffect } : {}) }) });
    setAuditionResult(updated);
    setAuditions((items) => items.map((item) => item.id === updated.id ? updated : item));
    setNotice('Audition observation and notes saved with the attempt.');
  });
  const saveNote = (value) => {
    const next = { ...notes, [selectedIndex]: value };
    setNotes(next);
    localStorage.setItem(notesKey, JSON.stringify(next));
  };
  const summaries = entries.map(canonical).filter(Boolean);
  const audioCount = summaries.filter((item) => item.audioUrl).length;
  const activeMetrics = sessionMetrics(session);
  const otherMetrics = sessionMetrics(comparison);
  const timingValues = activeMetrics.playback;
  const generationValues = activeMetrics.combined;
  const mean = timingValues.length ? timingValues.reduce((a, b) => a + b, 0) / timingValues.length : null;
  const aligned = alignedEntries(session, comparison);
  const comparisonValues = sorted(aligned.map(([, entry]) => validPlayback(canonical(entry))));
  const comparedEvent = canonical(aligned.find(([entry]) => entry === selected)?.[1]);
  const activeSummary = summary(session, auditions);
  const otherSummary = summary(comparison, auditions);
  const totalAudioDuration = activeMetrics.audioTotal;
  const selectedStale = variant && session ? historyStale(session, selectedIndex, variant) : null;
  const variantModifiers = variant?.dialogue ? classifyModifiers(variant.dialogue, {
    catalog: session?.config?.modifierCatalog || [], selected: session?.config?.persona?.modifiers || [], observations: auditions,
    model: session?.config?.persona?.ttsModel, provider: variant.requestInspector?.tts?.responseMetadata?.provider,
    voice: variant.voice }) : [];

  return <div className="lab-shell">
    <header className="topbar">
      <div className="brand"><span className="brand-mark" aria-hidden="true"><svg viewBox="0 0 36 36" fill="none"><path d="M5 28V8l8 12 5-9 6 12 7-15v20" stroke="currentColor" strokeWidth="2.5" strokeLinejoin="round" /></svg></span><div><strong>Monikers</strong><span>Announcer Lab</span></div></div>
      <div className="header-center"><span className="status-dot" /> Local experiment workspace <span className="header-separator">/</span> Sequential generation</div>
      <div className="header-actions"><span className={`key-status ${bootstrap.hasKey ? 'ready' : ''}`}>{bootstrap.hasKey ? 'OpenRouter key set' : 'API key needed'}</span><label className="key-input"><span className="sr-only">OpenRouter API key, held in server memory only</span><input type="password" value={keyDraft} onChange={(event) => setKeyDraft(event.target.value)} placeholder="OpenRouter API key" autoComplete="off" /></label><button className="button button-quiet" disabled={!keyDraft || !!busy} onClick={() => action('Saving API key', async () => { await post('/api/key', { key: keyDraft }); setKeyDraft(''); setBootstrap((data) => ({ ...data, hasKey: true })); setNotice('API key available until the local server restarts.'); })}>Set key</button></div>
    </header>
    <div className="workspace">
      <aside className="config-panel" aria-label="Configuration">
        <div className="rail-heading"><h2>Configuration</h2><span>Setup</span></div>
        <section className="panel-section"><div className="section-heading"><h3>Persona</h3><div className="inline-actions"><button className="button button-small" onClick={() => createPersona()} disabled={!persona || !!busy}>New</button><button className="button button-small" onClick={() => createPersona(true)} disabled={!persona || !!busy}>Duplicate</button><button className="button button-small" onClick={savePersona} disabled={!personaDirty || !!busy}>Save persona</button></div></div>
          <label className="field"><span>Choose persona</span><select value={personaId} onChange={(event) => { if (!personaDirty || window.confirm('Discard unsaved persona edits?')) setPersonaId(event.target.value); }}>{list(bootstrap.personas).map((item) => <option key={item.id} value={item.id}>{item.name || item.id}</option>)}</select></label>
          {personaDirty && <p className="tag-warning" role="status">Unsaved persona changes. Save before starting a new session.</p>}
          {personaDraft && <div className="editor-fields">
            {field('Name', personaDraft.name, (value) => setPersonaDraft({ ...personaDraft, name: value }))}
            {area('Description', personaDraft.description, (value) => setPersonaDraft({ ...personaDraft, description: value }), 2)}
            {area('System instructions', personaDraft.systemInstructions, (value) => setPersonaDraft({ ...personaDraft, systemInstructions: value }), 5)}
            <div className="field-row">{field('Model', personaDraft.model, (value) => setPersonaDraft({ ...personaDraft, model: value }))}{field('Temperature', personaDraft.temperature, (value) => setPersonaDraft({ ...personaDraft, temperature: value === '' ? '' : Number(value) }), { type: 'number', step: '.1', min: 0, max: 2 })}</div>
            {field('Explicit model variant · suffix', personaDraft.modelVariant || '', (value) => setPersonaDraft({ ...personaDraft, modelVariant: value }), { placeholder: 'e.g. nitro; empty uses base model' })}
            <label className="field"><span>Reasoning effort</span><select value={personaDraft.reasoningEffort || ''} onChange={(event) => setPersonaDraft({ ...personaDraft, reasoningEffort: event.target.value })}><option value="">Provider default</option><option value="low">Low</option><option value="medium">Medium</option><option value="high">High</option></select></label>
            {area('Provider order · JSON', personaDraft.providerOrderText ?? pretty(personaDraft.providerOrder ?? []), (value) => setPersonaDraft({ ...personaDraft, providerOrderText: value }), 2)}
            <label className="field"><span>Provider sorting</span><select value={personaDraft.providerSort || ''} onChange={(event) => setPersonaDraft({ ...personaDraft, providerSort: event.target.value })}><option value="">OpenRouter default</option><option value="latency">Lowest latency</option><option value="throughput">Highest throughput</option><option value="price">Lowest price</option></select></label>
            <label className="field"><span>Requested service tier</span><select value={personaDraft.serviceTier || ''} onChange={(event) => setPersonaDraft({ ...personaDraft, serviceTier: event.target.value })}><option value="">Provider default</option><option value="default">Standard</option><option value="priority">Priority</option><option value="ultrafast">Ultrafast</option><option value="flex">Flex</option></select></label>
            <label className="check-field"><input type="checkbox" checked={!!personaDraft.fastMode} onChange={(event) => setPersonaDraft({ ...personaDraft, fastMode: event.target.checked })} /> Legacy Nitro routing (throughput sort; priority endpoints eligible, not guaranteed)</label>
            {personaDraft.fastMode && (personaDraft.providerSort || personaDraft.modelVariant || personaDraft.model !== 'openai/gpt-5.6-luna') && <p className="tag-warning">Disable Legacy Nitro routing before changing the model variant, base model, or provider sorting.</p>}
            <div className="field-row">{field('TTS model', personaDraft.ttsModel, (value) => setPersonaDraft({ ...personaDraft, ttsModel: value }))}{field('Voice', personaDraft.voice, (value) => setPersonaDraft({ ...personaDraft, voice: value }))}</div>
            {area('Delivery instructions · experimental', personaDraft.ttsInstructions, (value) => setPersonaDraft({ ...personaDraft, ttsInstructions: value }), 2, 'Seed TTS does not accept instructions; this field is inactive for Seed.')}
            <label className="field"><span>Modifier usage</span><select value={personaDraft.modifierUsage || 'natural'} onChange={(event) => setPersonaDraft({ ...personaDraft, modifierUsage: event.target.value })}><option value="natural">Natural · optional</option><option value="encouraged">Encouraged · use when suitable</option><option value="required">Required · include a selected tag</option></select></label>
            <div className="modifier-picker"><strong>Persona modifiers</strong><small>Select catalog tags by category. Experimental tags can be added below and remain available under Flag.</small>
              {Object.entries(modifierGroups).map(([category, items]) => <details key={category}>
                <summary>{category} · {items.filter((item) => selectedModifierNames.has(normalizeTag(item.tag))).length}/{items.length} selected</summary>
                <fieldset><legend className="sr-only">{category}</legend>
                  <label className="check-field"><input type="checkbox" checked={items.length > 0 && items.every((item) => selectedModifierNames.has(normalizeTag(item.tag)))} onChange={(event) => setSelectedModifiers(items, event.target.checked)} /> Select all in {category}</label>
                  {items.map((item) => <label className="check-field" key={item.tag} title={item.description}><input type="checkbox" checked={selectedModifierNames.has(normalizeTag(item.tag))} onChange={(event) => setSelectedModifiers([item], event.target.checked)} /><code>{item.tag}</code><span>{item.description}</span></label>)}
                </fieldset>
              </details>)}
            </div>
            {unknownPersonaTags.length > 0 && <p className="tag-warning">Experimental / unknown: {unknownPersonaTags.join(', ')}. Flag warns and passes these through to TTS.</p>}
            <label className="field"><span>Experimental modifier tags · JSON array</span><small>Include every selected tag; edit this to add custom tags not in the catalog.</small><textarea rows={3} value={personaDraft.modifiersText ?? pretty(selectedModifiers)} onChange={(event) => setPersonaDraft({ ...personaDraft, modifiersText: event.target.value })} /></label>
            {['examples', 'pronunciations'].map((key) => <label className="field" key={key}><span>{key[0].toUpperCase() + key.slice(1)} · JSON</span><textarea rows={3} value={personaDraft[`${key}Text`] ?? pretty(personaDraft[key] ?? [])} onChange={(event) => setPersonaDraft({ ...personaDraft, [`${key}Text`]: event.target.value })} /></label>)}
          </div>}
        </section>
        <section className="panel-section"><div className="section-heading"><h3>Scenario</h3><div className="inline-actions"><button className="button button-small" onClick={() => createScenario()} disabled={!!busy}>New</button><button className="button button-small" onClick={() => createScenario(true)} disabled={!scenarioId || !!busy}>Duplicate</button></div></div>
          <label className="field"><span>Choose script</span><select value={scenarioId} onChange={(event) => setScenarioId(event.target.value)}>{list(bootstrap.scenarios).map((item) => <option key={item.id} value={item.id}>{item.name || item.id}</option>)}</select></label>
          <label className="field"><span>Scenario JSON</span><small>Edit name, context, and the authoritative events array.</small><textarea className="json-editor" spellCheck="false" rows={11} value={scenarioDraft} onChange={(event) => setScenarioDraft(event.target.value)} /></label>
          <div className="section-footer"><button className="button button-small" onClick={saveScenario} disabled={!scenarioId || !!busy}>Save scenario</button><button className="button button-small" onClick={() => fileRef.current?.click()} disabled={!!busy}>Import JSON</button><input ref={fileRef} className="sr-only" type="file" accept=".json,application/json" onChange={(event) => { if (event.target.files?.[0]) importScenario(event.target.files[0]); event.target.value = ''; }} /></div>
        </section>
      </aside>
      <main className="run-panel"><div className="run-heading"><div><h1>Session workspace</h1><p>Scripted events in. Announcer dialogue and speech out.</p></div><span className={`run-indicator ${runState}`}>{runState === 'running' ? 'Running' : runState === 'paused' ? 'Paused' : 'Ready'}</span></div>
        {(error || notice) && <div className={`message ${error ? 'message-error' : 'message-success'}`} role={error ? 'alert' : 'status'}>{error || notice}<button type="button" onClick={() => { setError(''); setNotice(''); }} aria-label="Dismiss message">×</button></div>}
        <section className="transport" aria-label="Run controls">
          <div className="transport-config">
            <label className="compact-field">Mode<select value={mode} onChange={(event) => setMode(event.target.value)}><option value="live">Live sequence</option><option value="manual">Manual step</option><option value="pregen">Pregenerate</option><option value="replay">Replay</option></select></label>
            <label className="compact-field">Execution<select value={executionMode} onChange={(event) => setExecutionMode(event.target.value)}><option value="voice">Dialogue + audio</option><option value="text">Text only · LLM</option></select></label>
            <label className="compact-field">Context<select value={contextMode} onChange={(event) => setContextMode(event.target.value)}><option value="full">Full history</option><option value="recent">Recent events</option><option value="none">No history</option></select></label>
            <label className="compact-field">Examples<select value={promptStrategy} onChange={(event) => setPromptStrategy(event.target.value)}><option value="illustrative">Illustrative · baseline</option><option value="pairs">User / assistant pairs</option><option value="none">No examples</option></select></label>
            <label className="compact-field">Modifier use<select value={modifierUsage} onChange={(event) => setModifierUsage(event.target.value)}><option value="">Persona default</option><option value="natural">Natural</option><option value="encouraged">Encouraged</option><option value="required">Required</option></select></label>
            <label className="compact-field">History events<input type="number" min="0" max="100" value={historyCount} onChange={(event) => setHistoryCount(event.target.value)} /></label>
            <label className="compact-field">Unsupported tags<select value={modifierPolicy} onChange={(event) => setModifierPolicy(event.target.value)}><option value="flag">Flag</option><option value="strip">Strip</option><option value="regenerate">Regenerate</option></select></label>
            {mode === 'replay' && <label className="compact-field">Playback<select value={replayTiming} onChange={(event) => setReplayTiming(event.target.value)}><option value="continuous">Continuous</option><option value="latency">Simulate original latency</option></select></label>}
            {mode === 'replay' && replayTiming === 'continuous' && <label className="compact-field">Gap between clips · ms<input type="number" min="0" step="100" value={interEventGap} onChange={(event) => setInterEventGap(event.target.value)} /></label>}
          </div>
          <div className="transport-actions"><button className="button button-primary" onClick={() => run({ single: mode === 'manual', pregen: mode === 'pregen', replay: mode === 'replay', textOnly: executionMode === 'text' && mode !== 'replay' })} disabled={runState === 'running' || !!busy || (!session && mode === 'replay')}>{runState === 'paused' ? 'Resume' : mode === 'replay' ? 'Replay' : mode === 'manual' ? executionMode === 'text' ? 'Step dialogue' : 'Step event' : executionMode === 'text' ? 'Generate dialogue' : mode === 'pregen' ? 'Pregenerate' : 'Run sequence'}</button><button className="button" onClick={pause} disabled={runState !== 'running'}>Pause</button><button className="button" onClick={stop} disabled={runState === 'idle'}>Stop</button><button className="button" onClick={() => run({ restart: true, single: mode === 'manual', pregen: mode === 'pregen', textOnly: executionMode === 'text' })} disabled={runState !== 'idle' || !!busy}>New run</button><button className="button" onClick={generateSessionAudio} disabled={!session || runState !== 'idle' || !!busy || !entries.some((item) => canonical(item)?.dialogue && !canonical(item)?.audioUrl)}>Generate all missing audio</button></div>
          {busy === 'Generating session audio' && <button className="button button-small audition-cancel" onClick={() => controllerRef.current?.abort()}>Cancel batch audio</button>}
          <p className="transport-caption">New sessions snapshot the saved persona, script, history, examples and modifier policy. Replay uses stored clips; simulated latency is not measured latency. Text-only sessions can add audio later without another LLM call.</p>
        </section>
        <div className="run-content"><section className="event-queue" aria-label="Event queue">
          <div className="content-heading"><h2>Event queue</h2><span>{session ? `${audioCount} / ${entries.length} canonical clips` : 'No session'}</span></div>
          {session ? <div className="queue-list">{entries.map((entry, index) => {
            const current = canonical(entry) || latest(entry);
            const state = current?.error ? 'Generation failed' : current?.audioUrl ? 'Audio ready' : current?.dialogue ? 'Dialogue ready' : entry.status || 'Queued';
            return <button key={index} className={`queue-item ${selectedIndex === index ? 'selected' : ''}`} onClick={() => { setSelectedIndex(index); setVariantIndex(-1); }}>
              <span className="queue-index">{String(index + 1).padStart(2, '0')}</span>
              <span className="queue-detail"><strong>{eventText(entry.event)}</strong><small>{entry.event?.type && entry.event.type !== eventText(entry.event) ? `${entry.event.type} · ${state}` : state}</small></span>
              <span className={`queue-state ${current?.error ? 'failed' : current?.audioUrl ? 'complete' : ''}`} aria-label={state} />
            </button>;
          })}</div> : <div className="empty-state"><strong>Start with a script.</strong><p>Choose a persona and scenario, then run or pregenerate. Your event queue will appear here.</p></div>}</section>
        <section className="transcript" aria-label="Transcript">
          <div className="content-heading"><h2>Transcript</h2>{selected && <span>Event {selectedIndex + 1} of {entries.length}</span>}</div>
          {selected ? <>
            <div className="event-source"><span>Source event</span><p>{eventText(selected.event)}</p>{typeof selected.event === 'object' && <details><summary>Raw event JSON</summary><pre>{pretty(selected.event)}</pre></details>}</div>
            <div className="transcript-body">
              <div className="section-heading"><h3>Announcer response</h3><span className="variant-count">{variants.length ? `${variants.length} variant${variants.length === 1 ? '' : 's'}` : 'Awaiting generation'}</span></div>
              {variants.length > 1 && <label className="field variant-select"><span>Inspect variant</span><select value={variantIndex < 0 ? variants.length - 1 : variantIndex} onChange={(event) => setVariantIndex(Number(event.target.value))}>{variants.map((item, index) => <option key={variantId(item, index)} value={index}>Variant {index + 1}{index === variants.length - 1 ? ' · latest generated' : ''}{canonical(selected) === item ? ' · canonical' : ''}{item.error ? ' · error' : ''}</option>)}</select></label>}
              {variant ? <>
                <blockquote>{variant.dialogue || 'No dialogue produced yet.'}</blockquote>
                <p className="session-id">{canonical(selected) === variant ? 'Canonical performance' : 'Alternative performance'} · {variant.id || `Legacy variant ${variants.indexOf(variant) + 1}`}{variant.sourceVariantId ? ` · audio from ${variant.sourceVariantId.slice(0, 8)}` : ''}</p>
                {selectedStale === true && <p className="tag-warning">History changed since this dialogue was generated. Adopted earlier performances differ; this variant was not regenerated.</p>}
                {variant.error && <p className="inline-error">{typeof variant.error === 'string' ? variant.error : `${variant.error.stage ? `${variant.error.stage.toUpperCase()}: ` : ''}${variant.error.message || 'Generation failed.'}`}</p>}
                <div className="variant-meta"><span>Model: {llmInspector?.responseMetadata?.actual?.model || 'unverified'}</span><span>Provider: {llmInspector?.responseMetadata?.actual?.provider || variant.provider || 'unverified'}</span><span>Tier: {llmInspector?.responseMetadata?.actual?.serviceTier || 'unverified'}</span><span>Reasoning: {llmInspector?.responseMetadata?.actual?.reasoningEffort || 'unverified'}</span><span>Voice: {variant.voice || 'unverified'}</span></div>
                {variant.ttsInput && <details><summary>TTS input</summary><p className="detail-copy">{variant.ttsInput}</p></details>}
                {variantModifiers.length > 0 && <p className="detail-copy">Modifiers: {variantModifiers.map((item) => `${item.tag} (${item.state}; ${item.verifiedObservations.length ? `provider-verified observations: ${[...new Set(item.verifiedObservations.map((observation) => observation.effectObservation).filter(Boolean))].join('/')}` : item.observations.length ? 'audition observed; provider unverified' : 'effect unverified'})`).join(' · ')}</p>}
                {list(variant.modifierWarnings).filter((warning) => !String(warning).startsWith('Unrecognized cues')).length > 0 && <div className="tag-warning" role="status"><strong>Modifier warnings</strong><ul>{variant.modifierWarnings.filter((warning) => !String(warning).startsWith('Unrecognized cues')).map((warning, index) => <li key={index}>{typeof warning === 'string' ? warning : warning?.message || pretty(warning)}</li>)}</ul></div>}
                {list(variant.missingModifiers).length > 0 && !list(variant.modifierWarnings).some((warning) => String(warning).includes('Required:')) && <p className="tag-warning" role="status">Required modifier missing: {variant.missingModifiers.map(tagName).join(', ') || 'at least one selected tag must appear in this dialogue.'}</p>}
                {variant.audioUrl && <audio className="clip-player" controls preload="none" src={variant.audioUrl}>Your browser does not support audio playback.</audio>}
                {variant.requestInspector && <details className="request-inspector"><summary>Request inspector · this variant</summary><div className="inspector-grid"><div><h4>LLM request · source dialogue</h4><pre>{pretty(llmInspector?.request ?? null)}</pre><h4>LLM response</h4><pre>{pretty(llmInspector?.response ?? null)}</pre><h4>LLM response metadata · requested / actual / unverified</h4><pre>{pretty(llmInspector?.responseMetadata ?? null)}</pre></div><div><h4>TTS request</h4><pre>{pretty(variant.requestInspector.tts?.request ?? null)}</pre><h4>TTS response metadata</h4><pre>{pretty(variant.requestInspector.tts?.responseMetadata ?? null)}</pre><h4>Transformations</h4><pre>{pretty(variant.requestInspector.transformations ?? [])}</pre></div></div></details>}
                {measurementWarnings(variant.metrics).length > 0 && <p className="tag-warning" role="status">Timing validation: {measurementWarnings(variant.metrics).join(' · ')} Event → playback for this announcement is excluded from session aggregates.</p>}
              </> : <p className="muted">No generated response yet. Run this event or step through the sequence.</p>}
          <div className="retry-row"><span>Retry stage</span><button className="button button-small" onClick={() => retry('all')} disabled={!!busy || runState !== 'idle'}>Dialogue + audio</button><button className="button button-small" onClick={() => retry('llm')} disabled={!!busy || runState !== 'idle'}>Dialogue only</button><button className="button button-small" onClick={() => retry('tts')} disabled={!!busy || runState !== 'idle' || !variant?.dialogue}>Audio from selected dialogue</button><button className="button button-small" onClick={adopt} disabled={!!busy || runState !== 'idle' || !variant?.dialogue || canonical(selected) === variant}>Adopt as canonical</button><button className="button button-small" onClick={() => skip(selectedIndex)} disabled={!!busy || runState !== 'idle'}>Skip event</button></div></div><label className="field notes-field"><span>Listening notes · saved in this browser</span><textarea rows={3} placeholder="What changed? Which delivery worked?" value={notes[selectedIndex] || ''} onChange={(event) => saveNote(event.target.value)} /></label></> : <div className="empty-state"><strong>Nothing to inspect yet.</strong><p>Select an event after starting a session to compare dialogue, audio, timings, and variants.</p></div>}</section></div>
        {comparison && <section className="session-dialogues" aria-label="Session comparison">
          <div className="content-heading"><h2>Dialogue comparison</h2><span>{aligned.length} / {entries.length} matching event snapshots</span></div>
          {!comparedEvent && <p className="tag-warning">This event differs between the scenario snapshots. Dialogue is not aligned by position.</p>}
          <div className="comparison-columns"><div><h3>Current · {session?.config?.persona?.name || session?.id?.slice(0, 8)}</h3>
            <p className="comparison-context">{session?.config?.contextMode || 'full'} context · {session?.config?.promptStrategy || 'illustrative'} examples · {session?.config?.modifierUsage || session?.config?.persona?.modifierUsage || 'natural'} modifier use</p>
            <blockquote>{variant?.dialogue || 'No dialogue for this event.'}</blockquote>{variant?.audioUrl && <audio controls preload="none" src={variant.audioUrl} aria-label="Current session clip" />}</div>
            <div><h3>Compared · {comparison.config?.persona?.name || comparison.id?.slice(0, 8)}</h3>
              <p className="comparison-context">{comparison.config?.contextMode || 'full'} context · {comparison.config?.promptStrategy || 'illustrative'} examples · {comparison.config?.modifierUsage || comparison.config?.persona?.modifierUsage || 'natural'} modifier use</p>
              <blockquote>{comparedEvent?.dialogue || 'No matching dialogue at this event.'}</blockquote>
              {comparedEvent?.audioUrl && <audio controls preload="none" src={comparedEvent.audioUrl} aria-label="Compared session clip" />}</div></div></section>}
      </main>
      <aside className="analysis-panel" aria-label="Analysis and audition">
        <div className="rail-heading"><h2>Analysis</h2><span>Review</span></div>
        <section className="panel-section">
          <div className="section-heading"><h3>Sessions</h3>{session && <a className="text-link" href={`/api/sessions/${encodeURIComponent(session.id)}/export`} download>Export JSON</a>}</div>
          <label className="field"><span>Open a saved session</span><select value={session?.id || ''} onChange={(event) => event.target.value && selectSession(event.target.value)}><option value="">Select session</option>{list(bootstrap.sessions).map((item) => <option key={item.id} value={item.id}>{item.createdAt ? new Date(item.createdAt).toLocaleString() : item.id} · {item.id.slice(0, 8)}</option>)}</select></label>
          {session && <p className="session-id">Session {session.id}</p>}
          {session && <label className="field compare-field"><span>Compare with</span><select value={comparisonId} onChange={(event) => {
            const id = event.target.value;
            setComparisonId(id); setComparison(null);
            if (id) request(`/api/sessions/${encodeURIComponent(id)}`).then(setComparison).catch((failure) => setError(`Could not load comparison: ${failure.message}`));
          }}><option value="">No comparison</option>{list(bootstrap.sessions).filter((item) => item.id !== session.id).map((item) => <option key={item.id} value={item.id}>{item.config?.personaName || item.id.slice(0, 8)} · {item.createdAt ? new Date(item.createdAt).toLocaleString() : item.id}</option>)}</select></label>}
        </section>
        <section className="panel-section">
          <div className="section-heading"><h3>Timing and cost</h3><span className="subtle">{timingValues.length} validated playbacks</span></div>
          <div className="metric-list">
            <div><span>Canonical audio</span><strong>{audioCount} / {entries.length}</strong></div>
            <div><span>Mean event → playback</span><strong>{ms(mean)}</strong></div>
            <div><span>Selected operation · backend total</span><strong>{ms(metric(variant?.metrics, 'backendTotalMs'))}</strong></div>
            <div><span>Selected event · audio byte / audible playback</span><strong>{ms(metric(variant?.metrics, 'ttsFirstByteMs'))} / {ms(validPlayback(variant))}</strong></div>
            <div><span>Operator pauses · selected event</span><strong>{ms(metric(variant?.metrics?.clientTiming, 'operatorPauseMs'))}</strong></div>
            <div><span>Audio duration · total / average</span><strong>{(totalAudioDuration / 1000).toFixed(1)} s / {activeMetrics.audioAverage == null ? '—' : `${(activeMetrics.audioAverage / 1000).toFixed(1)} s`}</strong></div>
            <div><span>Words / canonical announcement</span><strong>{activeMetrics.words == null ? '—' : activeMetrics.words.toFixed(1)}</strong></div>
            <div><span>Input / output tokens (all experiments)</span><strong>{activeSummary.tokenObservations ? `${activeMetrics.inputTokens.toLocaleString()} / ${activeMetrics.outputTokens.toLocaleString()}` : 'unreported'}</strong></div>
            <div><span>Reasoning / cached tokens</span><strong>{activeMetrics.totalLlm.some((item) => metric(item.metrics, 'reasoningTokens', 'cachedTokens') != null) ? `${activeMetrics.reasoningTokens.toLocaleString()} / ${activeMetrics.cachedTokens.toLocaleString()}` : 'unreported'}</strong></div>
            <div><span>LLM reported cost · selected / all</span><strong>{activeMetrics.selectedLlmCost == null ? '—' : `$${activeMetrics.selectedLlmCost.toFixed(4)}`} / {activeMetrics.totalLlmCost == null ? '—' : `$${activeMetrics.totalLlmCost.toFixed(4)}`}</strong></div>
            <div><span>TTS reported cost · selected / all</span><strong>{activeMetrics.selectedTtsCost == null ? 'unreported' : `$${activeMetrics.selectedTtsCost.toFixed(4)}`} / {activeMetrics.totalTtsCost == null ? 'unreported' : `$${activeMetrics.totalTtsCost.toFixed(4)}`}</strong></div>
            <div><span>Requested model / routing</span><strong>{session?.config?.persona?.model || '—'}{session?.config?.persona?.modelVariant ? `:${session.config.persona.modelVariant}` : session?.config?.persona?.fastMode ? ':nitro' : ''} · {session?.config?.persona?.providerSort || 'default sort'}</strong></div>
            <div><span>Requested tier / reasoning</span><strong>{session?.config?.persona?.serviceTier || 'default'} / {session?.config?.persona?.reasoningEffort || 'default'}</strong></div>
            <div><span>Actual LLM model / providers</span><strong>{[...new Set(activeMetrics.actual.map((actual, index) => `${actual.model || 'unverified'} · ${actual.provider || activeMetrics.selected[index].provider || 'unverified'}`))].join(', ') || '—'}</strong></div>
            <div><span>Actual tier / reasoning</span><strong>{[...new Set(activeMetrics.actual.map((actual) => `${actual.serviceTier || 'tier unverified'} · ${actual.reasoningEffort || 'reasoning unverified'}`))].join(', ') || '—'}</strong></div>
            {comparison && <><div className="compare-divider">Compared session · {aligned.length} matching event snapshots</div>
              <div><span>Current validated playback · matched</span><strong>{ms(percentile(sorted(aligned.map(([entry]) => validPlayback(canonical(entry))), .5)))} median</strong></div>
              <div><span>Validated playback · matched</span><strong>{ms(percentile(comparisonValues, .5))} median / {ms(percentile(comparisonValues, .95))} p95</strong></div>
              <div><span>LLM cost · selected / all</span><strong>{otherMetrics.selectedLlmCost == null ? '—' : `$${otherMetrics.selectedLlmCost.toFixed(4)}`} / {otherMetrics.totalLlmCost == null ? '—' : `$${otherMetrics.totalLlmCost.toFixed(4)}`}</strong></div>
              <div><span>Requested model / tier / reasoning</span><strong>{comparison.config?.persona?.model || '—'} · {comparison.config?.persona?.serviceTier || 'default'} / {comparison.config?.persona?.reasoningEffort || 'default'}</strong></div>
              <div><span>Actual model / provider / tier / reasoning</span><strong>{[...new Set(otherMetrics.actual.map((actual, index) => `${actual.model || 'unverified'} · ${actual.provider || otherMetrics.selected[index].provider || 'unverified'} · ${actual.serviceTier || 'tier unverified'} · ${actual.reasoningEffort || 'reasoning unverified'}`))].join(', ') || '—'}</strong></div>
            </>}
          </div>
          <p className="metric-note">Browser monotonic timing validates event → audible playback; operator pauses are recorded separately. First network bytes are not audible playback. Session serialization / transport figures are estimates for this browser run, not persisted in the export. Provider costs and settings remain unverified when OpenRouter omits them.</p>
          {variant?.metrics && <details><summary>All recorded metrics</summary><pre>{pretty(variant.metrics)}</pre></details>}
          <div className="metric-distributions"><h4>Canonical latency · median / p95</h4>
            <MetricDistribution label="LLM" values={activeMetrics.llm} /><MetricDistribution label="TTS" values={activeMetrics.tts} />
            <MetricDistribution label="First audio byte" values={activeMetrics.firstAudio} /><MetricDistribution label="Combined inference" values={generationValues} />
            <MetricDistribution label="Validated event → playback" values={timingValues} />
            <MetricDistribution label="Backend orchestration" values={activeMetrics.overhead} />
            <MetricDistribution label="Serialization" values={activeMetrics.serialization} /><MetricDistribution label="Transport estimate" values={activeMetrics.transport} />
          </div>
          <div className="metric-list">
            <div><span>LLM min / max</span><strong>{ms(activeMetrics.llm[0])} / {ms(activeMetrics.llm.at(-1))}</strong></div>
            <div><span>TTS min / max</span><strong>{ms(activeMetrics.tts[0])} / {ms(activeMetrics.tts.at(-1))}</strong></div>
            <div><span>Playback min / max</span><strong>{ms(timingValues[0])} / {ms(timingValues.at(-1))}</strong></div>
          </div>
          <div className="coverage-report">
            <h4>Modifier coverage · canonical performances</h4>
            <p>{activeSummary.taggedCount} / {activeSummary.generated.length} tagged · {activeSummary.counts.size} unique tags · {activeSummary.missingCount} required missing · {activeSummary.unknownCount} unknown · {activeSummary.unauthorizedCount} documented but not selected · {activeSummary.verifiedCount} observed audible · {activeSummary.ineffectiveCount} observed no effect / literal</p>
            <p>{activeSummary.requested.filter((tag) => activeSummary.counts.has(normalizeTag(tag))).length} / {activeSummary.requested.length} selected tags used. Frequency: {[...activeSummary.counts].map(([tag, count]) => `${tag} ×${count}`).join(', ') || 'No tags yet.'}</p>
            {activeSummary.requested.length > 0 && <div className="coverage-tags">{activeSummary.requested.map((tag) => <span key={tag}><code>{tag}</code> {activeSummary.counts.get(normalizeTag(tag)) || 0}</span>)}</div>}
            {comparison && <p>Compared: {otherSummary.taggedCount} / {otherSummary.generated.length} tagged · {otherSummary.missingCount} missing · {otherSummary.unknownCount} unknown · {otherSummary.unauthorizedCount} not selected · {otherMetrics.words == null ? '—' : otherMetrics.words.toFixed(1)} words / announcement · {otherMetrics.audioAverage == null ? '—' : `${(otherMetrics.audioAverage / 1000).toFixed(1)} s`} mean audio</p>}
          </div>
        </section>
        <section className="panel-section audition-section">
          <div className="section-heading"><h3>Voice audition</h3><span className="subtle">Direct TTS</span></div>
          {auditions.length > 0 && <label className="field"><span>Saved auditions · clips on local disk</span><select value={auditionResult?.id || ''} onChange={(event) => {
            const selectedAudition = auditions.find((item) => item.id === event.target.value);
            setAuditionResult(selectedAudition || null);
            setAuditionNotes(selectedAudition?.notes || '');
            setAuditionEffect(selectedAudition?.effectObservation === 'fails synthesis' ? 'synthesis failed' : selectedAudition?.effectObservation || '');
          }}><option value="">Choose saved attempt</option>{auditions.map((item) => <option key={item.id} value={item.id}>{item.groupId ? `Matrix ${item.groupId.slice(0, 8)} · ${item.modifierTag || 'baseline'}` : item.text?.slice(0, 42) || item.id} · {item.voice || 'voice'}{!item.audioUrl ? ' · failed' : ''}</option>)}</select></label>}
          <p className="section-intro">Test a line without changing the session or its variants.</p>
          {area('Line to speak', audition.text, (value) => setAudition({ ...audition, text: value }), 4)}
          <div className="field-row">{field('Voice', audition.voice, (value) => setAudition({ ...audition, voice: value }))}{field('TTS model', audition.model, (value) => setAudition({ ...audition, model: value }))}</div>
          {area('Delivery instructions · experimental', audition.instructions, (value) => setAudition({ ...audition, instructions: value }), 3, 'Inactive for Seed TTS; audibility comes from text and bracketed tags.')}
          <div className="audition-matrix"><h4>Controlled matrix</h4><p className="section-intro">One shared line, baseline plus each selected modifier, crossed with shortlisted voices. Direct TTS only—no LLM. Each clip is saved with an observation field.</p>
            <div className="matrix-choice"><strong>Voices</strong>{[...new Set([personaDraft?.voice || audition.voice, personaDraft?.alternateVoice].filter(Boolean))].map((voice) => <label className="check-field" key={voice}><input type="checkbox" checked={(matrixVoices ?? [personaDraft?.voice || audition.voice, personaDraft?.alternateVoice].filter(Boolean)).includes(voice)} onChange={(event) => { const current = matrixVoices ?? [personaDraft?.voice || audition.voice, personaDraft?.alternateVoice].filter(Boolean); setMatrixVoices(event.target.checked ? [...new Set([...current, voice])] : current.filter((item) => item !== voice)); }} /><span>{voice}</span></label>)}</div>
            <div className="matrix-choice"><strong>Selected persona modifiers</strong>{selectedModifiers.length ? selectedModifiers.map((tag) => <label className="check-field" key={tag}><input type="checkbox" checked={matrixTags.includes(tag)} onChange={(event) => setMatrixTags(event.target.checked ? [...matrixTags, tag] : matrixTags.filter((item) => item !== tag))} /><code>{tag}</code></label>) : <p className="muted">Select persona modifiers above or enter an experimental tag below.</p>}</div>
            {field('Experimental tag for matrix', customMatrixTag, setCustomMatrixTag, { placeholder: '[sighs] or (sighs)' })}
            <button className="button button-primary audition-button" onClick={auditionMatrix} disabled={!!busy || !audition.text.trim() || !(matrixVoices ?? [personaDraft?.voice || audition.voice, personaDraft?.alternateVoice].filter(Boolean)).length}>{busy === 'Generating audition matrix' ? 'Generating matrix…' : `Generate matrix · ${(1 + new Set([...matrixTags, customMatrixTag.trim()].filter(Boolean)).size) * (matrixVoices ?? [personaDraft?.voice || audition.voice, personaDraft?.alternateVoice].filter(Boolean)).length} clips`}</button>
          </div>
          <button className="button button-primary audition-button" onClick={auditionAudio} disabled={!!busy}>{busy === 'Generating audition' ? 'Generating…' : 'Generate audition'}</button>
          {busy?.startsWith('Generating audition') && <button className="button audition-cancel" onClick={() => controllerRef.current?.abort()}>Cancel audition</button>}
          {auditionResult && <div className="audition-output">
            {auditionResult.audioUrl ? <audio controls preload="none" src={auditionResult.audioUrl}>Your browser does not support audio playback.</audio> : <p className="inline-error">Synthesis failed: {auditionResult.error?.message || 'No clip was produced. This attempt remains saved.'}</p>}
            {auditionResult.groupId && <p className="session-id">Matrix {auditionResult.groupId.slice(0, 8)} · {auditionResult.modifierTag || 'baseline'} · {auditionResult.voice}</p>}
            <label className="field"><span>Effect observed</span><select value={auditionEffect} onChange={(event) => setAuditionEffect(event.target.value)}><option value="">Not evaluated</option><option value="audible intended effect">Audible intended effect</option><option value="no effect">No effect</option><option value="spoken literally">Spoken literally</option><option value="unexpected vocal behavior">Unexpected vocal behavior</option><option value="synthesis failed">Synthesis failed</option></select></label>
            <label className="field"><span>Observation notes · saved with attempt</span><textarea rows={3} value={auditionNotes} onChange={(event) => setAuditionNotes(event.target.value)} placeholder="Describe what you heard, or why synthesis failed." /></label>
            <button className="button button-small" onClick={saveAuditionNote} disabled={!!busy || !auditionResult.id}>Save observation and notes</button>
            {auditionResult.metrics && <details><summary>Audition metrics</summary><pre>{pretty(auditionResult.metrics)}</pre></details>}
          </div>}
          {auditions.some((item) => item.groupId) && <div className="matrix-groups">{Object.entries(Object.groupBy(auditions.filter((item) => item.groupId), (item) => item.groupId)).map(([groupId, items]) => <details key={groupId}><summary>Matrix {groupId.slice(0, 8)} · {items.length} attempts</summary><div className="matrix-clips">{items.map((item) => <div key={item.id}><strong>{item.modifierTag || 'baseline'} · {item.voice}</strong>{item.audioUrl ? <audio controls preload="none" src={item.audioUrl} aria-label={`${item.modifierTag || 'baseline'} in ${item.voice}`} /> : <p className="inline-error">Synthesis failed: {item.error?.message || 'No audio returned.'}</p>}<p>Outcome: {item.effectObservation || 'Not evaluated'}{item.notes ? ` · ${item.notes}` : ''}</p><button className="button button-small" onClick={() => { setAuditionResult(item); setAuditionNotes(item.notes || ''); setAuditionEffect(item.effectObservation === 'fails synthesis' ? 'synthesis failed' : item.effectObservation || ''); }}>Edit observation</button></div>)}</div></details>)}</div>}
        </section>
        <section className="panel-section">
          <div className="section-heading"><h3>Modifier reference</h3><button className="button button-small" onClick={saveModifiers} disabled={!!busy}>Save catalog</button></div>
          <label className="field"><span>Modifier catalog · JSON</span><small>Edit tag, category, description, effect, scope, compatibility, source and status. Saved to the local server.</small><textarea className="json-editor" spellCheck="false" rows={9} value={modifierDraft} onChange={(event) => setModifierDraft(event.target.value)} /></label>
          {list(bootstrap.modifiers).length > 0 && <details><summary>Browse current modifiers ({bootstrap.modifiers.length})</summary><div className="modifier-list">{bootstrap.modifiers.map((item) => <div key={item.tag}><code>{item.tag}</code><span>{item.description || item.category}</span></div>)}</div></details>}
        </section>
      </aside>
    </div><audio ref={audioRef} preload="auto" className="sr-only" aria-label="Sequence audio" /><div className="activity" aria-live="polite">{busy && `${busy}…`}</div>
  </div>;
}
