import React, { useEffect, useRef, useState } from 'react';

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
const list = (value) => Array.isArray(value) ? value : [];
const eventText = (event) => {
  if (typeof event === 'string') return event;
  return event?.description || event?.text || event?.name || event?.type || 'Untitled event';
};
const latest = (entry) => list(entry?.variants).at(-1);
const ms = (value) => typeof value === 'number' && Number.isFinite(value) ? `${Math.round(value)} ms` : '—';
const metric = (metrics, ...keys) => keys.map((key) => metrics?.[key]).find((value) => typeof value === 'number');
const field = (label, value, onChange, props = {}) => <label className="field"><span>{label}</span><input value={value ?? ''} onChange={(event) => onChange(event.target.value)} {...props} /></label>;
const area = (label, value, onChange, rows = 4, hint) => <label className="field"><span>{label}</span>{hint && <small>{hint}</small>}<textarea rows={rows} value={value ?? ''} onChange={(event) => onChange(event.target.value)} /></label>;
const percentile = (values, fraction) => values.length ? values[Math.max(0, Math.ceil(values.length * fraction) - 1)] : null;
const distribution = (items, key) => list(items).map((item) => metric(latest(item)?.metrics, key)).filter((value) => value != null).sort((a, b) => a - b);
const tagName = (tag) => typeof tag === 'string' ? tag : tag?.tag || '';
const tagsIn = (text) => [...String(text || '').matchAll(/\[[^\]\r\n]+\]|\([^()\r\n]+\)/g)].map(([tag]) => tag);
const summary = (entries, catalog) => {
  const variants = list(entries).map(latest).filter(Boolean);
  const generated = variants.filter((item) => item.dialogue);
  const counts = new Map();
  for (const variant of generated) for (const tag of tagsIn(variant.dialogue)) counts.set(tag, (counts.get(tag) || 0) + 1);
  const requested = list(catalog).map(tagName).filter(Boolean);
  const values = (key) => variants.map((item) => metric(item.metrics, key) ?? metric(item.metrics?.usage, key)).filter((value) => value != null);
  const sum = (numbers) => numbers.reduce((total, value) => total + value, 0);
  const costs = values('cost');
  const prompt = values('promptTokens');
  const completion = values('completionTokens');
  const words = generated.map((item) => item.dialogue.replace(/\[[^\]\r\n]+\]|\([^()\r\n]+\)/g, ' ').trim().split(/\s+/).filter(Boolean).length);
  const durations = variants.map((item) => metric(item.metrics?.clientTiming, 'audioMediaDurationMs')).filter((value) => value != null);
  return { variants, generated, counts, requested, promptTokens: sum(prompt), completionTokens: sum(completion),
    tokenObservations: variants.filter((item) => metric(item.metrics, 'promptTokens', 'completionTokens') != null || metric(item.metrics?.usage, 'promptTokens', 'completionTokens') != null).length, cost: costs.length ? sum(costs) : null,
    taggedCount: generated.filter((item) => tagsIn(item.dialogue).length > 0).length,
    unsupportedCount: variants.reduce((total, item) => total + list(item.unsupportedTags).length, 0),
    averageWords: words.length ? sum(words) / words.length : null,
    averageMediaMs: durations.length ? sum(durations) / durations.length : null, mediaCount: durations.length };
};
const MetricDistribution = ({ label, values }) => <div className="metric-distribution"><span>{label} <small>n={values.length}</small></span><strong>{ms(percentile(values, .5))} / {ms(percentile(values, .95))}</strong></div>;
const measurementWarnings = (metrics) => {
  const flags = list(metrics?.measurementFlags).map(String);
  const playback = Date.parse(metrics?.playbackStartedAt);
  const tts = Date.parse(metrics?.ttsStartedAt);
  if (Number.isFinite(playback) && Number.isFinite(tts) && playback < tts) flags.push('Legacy playback-start timestamp predates TTS start; wall-clock data is inconsistent.');
  return flags;
};
const validPlayback = (variant) => measurementWarnings(variant?.metrics).length ? null : metric(variant?.metrics?.clientTiming, 'eventToPlaybackMs', 'dispatchToPlayingMs');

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
  const notesKey = session ? `monikers-notes:${session.id}` : '';
  const entries = list(session?.entries);
  const selected = entries[selectedIndex];
  const variants = list(selected?.variants);
  const variant = variants[variantIndex < 0 ? variants.length - 1 : variantIndex];
  const persona = list(bootstrap.personas).find((item) => item.id === personaId);
  const scenario = list(bootstrap.scenarios).find((item) => item.id === scenarioId);
  const selectedModifiers = (() => { try { return list(personaDraft?.modifiersText === undefined ? personaDraft?.modifiers : JSON.parse(personaDraft.modifiersText)); } catch { return list(personaDraft?.modifiers); } })();
  const catalog = list(bootstrap.modifiers);
  const modifierGroups = Object.groupBy(catalog, (item) => item.category || 'Other');
  const knownTags = new Set(catalog.map((item) => item.tag));
  const unknownPersonaTags = selectedModifiers.filter((tag) => !knownTags.has(tag));

  const updateSession = (value) => { sessionRef.current = value; setSession(value); };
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
  const savePersona = () => action('Saving persona', async () => {
    const payload = { ...personaDraft };
    for (const key of ['providerOrder', 'modifiers', 'examples', 'pronunciations']) {
      if (payload[`${key}Text`] !== undefined) {
        try { payload[key] = JSON.parse(payload[`${key}Text`]); }
        catch { throw new Error(`${key} must be valid JSON before saving.`); }
      }
      delete payload[`${key}Text`];
    }
    const updated = await put(`/api/personas/${encodeURIComponent(personaId)}`, payload);
    setBootstrap((data) => ({ ...data, personas: data.personas.map((item) => item.id === personaId ? updated || payload : item) }));
    setNotice('Persona saved. New sessions will use this configuration.');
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
    const created = await post('/api/sessions', { personaId, scenarioId, historyCount: Number(historyCount), contextMode, modifierUsage: modifierUsage || personaDraft?.modifierUsage || 'natural', modifierPolicy });
    updateSession(created); setSelectedIndex(0); setVariantIndex(-1); setComparisonId(''); setComparison(null);
    setBootstrap((data) => ({ ...data, sessions: [created, ...data.sessions.filter((item) => item.id !== created.id)] }));
    return created;
  };
  const generate = async (activeSession, index, stage = 'all', dispatchAt = performance.now()) => {
    controllerRef.current = new AbortController();
    const requestAt = performance.now();
    const result = await post(`/api/sessions/${encodeURIComponent(activeSession.id)}/events/${index}/generate`, { stage, modifierPolicy, clientDispatchAt: new Date().toISOString(), clientTiming: { eventToRequestMs: requestAt - dispatchAt } }, controllerRef.current.signal);
    const responseAt = performance.now();
    const variantIndex = list(result.entries[index]?.variants).length - 1;
    const timed = variantIndex >= 0 ? await post(`/api/sessions/${encodeURIComponent(activeSession.id)}/events/${index}/timing`, { variantIndex, clientTiming: { eventToRequestMs: requestAt - dispatchAt, responseReceivedMs: responseAt - dispatchAt } }, controllerRef.current.signal) : result;
    updateSession(timed);
    controllerRef.current = null;
    return { session: timed, timing: { dispatchAt, requestAt, responseAt } };
  };
  const skip = (index) => action('Skipping event', async () => {
    const result = await post(`/api/sessions/${encodeURIComponent(session.id)}/events/${index}/skip`, {});
    updateSession(result);
    setSelectedIndex(Math.min(index + 1, result.entries.length - 1));
  });
  const stop = () => {
    runRef.current++; controllerRef.current?.abort(); controllerRef.current = null;
    pausedRef.current = false; resumeRef.current?.(); resumeRef.current = null;
    audioRef.current?.pause(); if (audioRef.current) audioRef.current.currentTime = 0;
    playbackResolve.current?.(); playbackResolve.current = null;
    stateRef.current = 'idle'; setRunState('idle');
  };
  const pause = () => {
    if (stateRef.current !== 'running') return;
    pausedRef.current = true; stateRef.current = 'paused'; setRunState('paused');
    audioRef.current?.pause();
  };
  const resume = () => {
    if (stateRef.current !== 'paused') return;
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
    let endedAtIso = null;
    await new Promise((resolve, reject) => {
      playbackResolve.current = resolve;
      audio.onplaying = () => { if (playingAt === null) { playingAt = performance.now(); startedAtIso = new Date().toISOString(); } };
      audio.onended = () => { endedAt = performance.now(); endedAtIso = new Date().toISOString(); resolve(); };
      audio.onerror = () => reject(new Error(`Audio for event ${index + 1} could not be loaded.`));
      audio.play().catch(reject);
    });
    playbackResolve.current = null;
    if (token !== runRef.current) return;
    if (playingAt === null || endedAt === null) { setError('Audio ended without a playback-start event; timing was not recorded.'); return; }
    const duration = endedAt - playingAt;
    const timing = { playbackDurationMs: duration };
    if (generationTiming && playbackKind === 'live') {
      timing.dispatchToRequestMs = generationTiming.requestAt - generationTiming.dispatchAt;
      timing.requestToResponseMs = generationTiming.responseAt - generationTiming.requestAt;
      timing.responseToPlayingMs = playingAt - generationTiming.responseAt;
      timing.dispatchToPlayingMs = playingAt - generationTiming.dispatchAt;
    }
    try {
      const result = await post(`/api/sessions/${encodeURIComponent(current.id)}/playback`, { index, kind: playbackKind, startedAt: startedAtIso, endedAt: endedAtIso, timing, duration, clientTiming: { eventToRequestMs: timing.dispatchToRequestMs, responseReceivedMs: timing.dispatchToPlayingMs == null ? undefined : timing.dispatchToRequestMs + timing.requestToResponseMs, audioLoadMs: playingAt - loadAt, eventToPlaybackMs: timing.dispatchToPlayingMs, playbackWallMs: duration, audioMediaDurationMs: Number.isFinite(audio.duration) ? audio.duration * 1000 : undefined, bufferedPlayback: true } });
      updateSession(result);
    } catch (failure) { setError(`Playback finished, but its timing was not saved: ${failure.message}`); }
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
      if (replay && !current.entries.some((item) => latest(item)?.audioUrl)) throw new Error('Generate audio before replaying this session.');
      for (let index = start; index < current.entries.length && token === runRef.current; index++) {
        await awaitResume(token);
        if (token !== runRef.current) break;
        if (current.entries[index]?.status === 'skipped') continue;
        let chosen = latest(current.entries[index]);
        let generatedNow = false;
        let generationTiming = null;
        if (!replay && (textOnly ? !chosen?.dialogue : !chosen?.audioUrl)) {
          const dispatchAt = performance.now();
          const generated = await generate(current, index, chosen?.dialogue ? 'tts' : textOnly ? 'llm' : 'all', dispatchAt);
          if (token !== runRef.current) break;
          current = generated.session;
          chosen = latest(current.entries[index]);
          generationTiming = generated.timing;
          generatedNow = true;
        }
        if (pregen || textOnly) {
          if (single) { setSelectedIndex(Math.min(index + 1, current.entries.length - 1)); break; }
          continue;
        }
        if (replay && !chosen?.audioUrl) continue;
        if (replay) {
          const delay = replayTiming === 'latency'
            ? metric(chosen?.metrics, 'eventToPlaybackMs') ?? ((metric(chosen?.metrics, 'llmMs') || 0) + (metric(chosen?.metrics, 'ttsMs') || 0))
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
    const { session: updated } = await generate(session, selectedIndex, stage);
    setVariantIndex(-1);
    setNotice(`${stage === 'all' ? 'Full generation' : stage.toUpperCase()} finished. Earlier variants remain available.`);
    return updated;
  });
  const generateSessionAudio = () => action('Generating session audio', async () => {
    if (!session) throw new Error('Start or open a text-only session first.');
    let current = session;
    let count = 0;
    for (let index = 0; index < current.entries.length; index++) {
      const entry = current.entries[index];
      if (entry.status === 'skipped' || !latest(entry)?.dialogue || latest(entry)?.audioUrl) continue;
      const generated = await generate(current, index, 'tts');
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
  const summaries = entries.map((item) => latest(item)).filter(Boolean);
  const audioCount = summaries.filter((item) => item.audioUrl).length;
  const generationTime = (item) => {
    const llm = metric(item?.metrics, 'llmMs');
    const tts = metric(item?.metrics, 'ttsMs');
    return llm == null || tts == null ? null : llm + tts;
  };
  const timingValues = summaries.map(validPlayback).filter((value) => value != null).sort((a, b) => a - b);
  const generationValues = summaries.map(generationTime).filter((value) => typeof value === 'number').sort((a, b) => a - b);
  const mean = timingValues.length ? timingValues.reduce((a, b) => a + b, 0) / timingValues.length : null;
  const comparisonValues = list(comparison?.entries).map((item) => validPlayback(latest(item))).filter((value) => value != null).sort((a, b) => a - b);
  const activeSummary = summary(entries, session?.config?.persona?.modifiers);
  const otherSummary = summary(comparison?.entries, comparison?.config?.persona?.modifiers);
  const tokens = activeSummary.promptTokens + activeSummary.completionTokens;
  const costs = activeSummary.cost == null ? [] : [activeSummary.cost];
  const totalAudioDuration = summaries.reduce((sum, item) => sum + (metric(item.metrics?.clientTiming, 'audioMediaDurationMs') ?? metric(item.metrics, 'playbackDurationMs') ?? 0), 0);

  return <div className="lab-shell">
    <header className="topbar">
      <div className="brand"><span className="brand-mark" aria-hidden="true"><svg viewBox="0 0 36 36" fill="none"><path d="M5 28V8l8 12 5-9 6 12 7-15v20" stroke="currentColor" strokeWidth="2.5" strokeLinejoin="round" /></svg></span><div><strong>Monikers</strong><span>Announcer Lab</span></div></div>
      <div className="header-center"><span className="status-dot" /> Local experiment workspace <span className="header-separator">/</span> Sequential generation</div>
      <div className="header-actions"><span className={`key-status ${bootstrap.hasKey ? 'ready' : ''}`}>{bootstrap.hasKey ? 'OpenRouter key set' : 'API key needed'}</span><label className="key-input"><span className="sr-only">OpenRouter API key, held in server memory only</span><input type="password" value={keyDraft} onChange={(event) => setKeyDraft(event.target.value)} placeholder="OpenRouter API key" autoComplete="off" /></label><button className="button button-quiet" disabled={!keyDraft || !!busy} onClick={() => action('Saving API key', async () => { await post('/api/key', { key: keyDraft }); setKeyDraft(''); setBootstrap((data) => ({ ...data, hasKey: true })); setNotice('API key available until the local server restarts.'); })}>Set key</button></div>
    </header>
    <div className="workspace">
      <aside className="config-panel" aria-label="Configuration">
        <div className="rail-heading"><h2>Configuration</h2><span>Setup</span></div>
        <section className="panel-section"><div className="section-heading"><h3>Persona</h3><button className="button button-small" onClick={savePersona} disabled={!personaDraft || !!busy}>Save persona</button></div>
          <label className="field"><span>Choose persona</span><select value={personaId} onChange={(event) => setPersonaId(event.target.value)}>{list(bootstrap.personas).map((item) => <option key={item.id} value={item.id}>{item.name || item.id}</option>)}</select></label>
          {personaDraft && <div className="editor-fields">
            {field('Name', personaDraft.name, (value) => setPersonaDraft({ ...personaDraft, name: value }))}
            {area('Description', personaDraft.description, (value) => setPersonaDraft({ ...personaDraft, description: value }), 2)}
            {area('System instructions', personaDraft.systemInstructions, (value) => setPersonaDraft({ ...personaDraft, systemInstructions: value }), 5)}
            <div className="field-row">{field('Model', personaDraft.model, (value) => setPersonaDraft({ ...personaDraft, model: value }))}{field('Temperature', personaDraft.temperature, (value) => setPersonaDraft({ ...personaDraft, temperature: value === '' ? '' : Number(value) }), { type: 'number', step: '.1', min: 0, max: 2 })}</div>
            <label className="field"><span>Reasoning effort</span><select value={personaDraft.reasoningEffort || ''} onChange={(event) => setPersonaDraft({ ...personaDraft, reasoningEffort: event.target.value })}><option value="">Provider default</option><option value="low">Low</option><option value="medium">Medium</option><option value="high">High</option></select></label>
            {area('Provider order · JSON', personaDraft.providerOrderText ?? pretty(personaDraft.providerOrder ?? []), (value) => setPersonaDraft({ ...personaDraft, providerOrderText: value }), 2)}
            <label className="check-field"><input type="checkbox" checked={!!personaDraft.fastMode} onChange={(event) => setPersonaDraft({ ...personaDraft, fastMode: event.target.checked })} /> Fast mode</label>
            <div className="field-row">{field('TTS model', personaDraft.ttsModel, (value) => setPersonaDraft({ ...personaDraft, ttsModel: value }))}{field('Voice', personaDraft.voice, (value) => setPersonaDraft({ ...personaDraft, voice: value }))}</div>
            {area('Delivery instructions · experimental', personaDraft.ttsInstructions, (value) => setPersonaDraft({ ...personaDraft, ttsInstructions: value }), 2, 'Seed TTS does not accept instructions; this field is inactive for Seed.')}
            <label className="field"><span>Modifier usage</span><select value={personaDraft.modifierUsage || 'natural'} onChange={(event) => setPersonaDraft({ ...personaDraft, modifierUsage: event.target.value })}><option value="natural">Natural · optional</option><option value="encouraged">Encouraged · use when suitable</option><option value="required">Required · include a selected tag</option></select></label>
            <div className="modifier-picker"><strong>Persona modifiers</strong><small>Select catalog tags by category. Experimental tags can be added below and remain available under Flag.</small>{Object.entries(modifierGroups).map(([category, items]) => <details key={category}><summary>{category} · {items.filter((item) => selectedModifiers.includes(item.tag)).length}/{items.length} selected</summary><fieldset><legend className="sr-only">{category}</legend><label className="check-field"><input type="checkbox" checked={items.length > 0 && items.every((item) => selectedModifiers.includes(item.tag))} onChange={(event) => { const tags = new Set(selectedModifiers); items.forEach((item) => event.target.checked ? tags.add(item.tag) : tags.delete(item.tag)); setPersonaDraft({ ...personaDraft, modifiers: [...tags], modifiersText: undefined }); }} /> Select all in {category}</label>{items.map((item) => <label className="check-field" key={item.tag} title={item.description}><input type="checkbox" checked={selectedModifiers.includes(item.tag)} onChange={(event) => { const tags = new Set(selectedModifiers); event.target.checked ? tags.add(item.tag) : tags.delete(item.tag); setPersonaDraft({ ...personaDraft, modifiers: [...tags], modifiersText: undefined }); }} /><code>{item.tag}</code><span>{item.description}</span></label>)}</fieldset></details>)}</div>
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
            <label className="compact-field">Modifier use<select value={modifierUsage} onChange={(event) => setModifierUsage(event.target.value)}><option value="">Persona default</option><option value="natural">Natural</option><option value="encouraged">Encouraged</option><option value="required">Required</option></select></label>
            <label className="compact-field">History events<input type="number" min="0" max="100" value={historyCount} onChange={(event) => setHistoryCount(event.target.value)} /></label>
            <label className="compact-field">Unsupported tags<select value={modifierPolicy} onChange={(event) => setModifierPolicy(event.target.value)}><option value="flag">Flag</option><option value="strip">Strip</option><option value="regenerate">Regenerate</option></select></label>
            {mode === 'replay' && <label className="compact-field">Playback<select value={replayTiming} onChange={(event) => setReplayTiming(event.target.value)}><option value="continuous">Continuous</option><option value="latency">Simulate original latency</option></select></label>}
            {mode === 'replay' && replayTiming === 'continuous' && <label className="compact-field">Gap between clips · ms<input type="number" min="0" step="100" value={interEventGap} onChange={(event) => setInterEventGap(event.target.value)} /></label>}
          </div>
          <div className="transport-actions"><button className="button button-primary" onClick={() => run({ single: mode === 'manual', pregen: mode === 'pregen', replay: mode === 'replay', textOnly: executionMode === 'text' && mode !== 'replay' })} disabled={runState === 'running' || !!busy || (!session && mode === 'replay')}>{runState === 'paused' ? 'Resume' : mode === 'replay' ? 'Replay' : mode === 'manual' ? executionMode === 'text' ? 'Step dialogue' : 'Step event' : executionMode === 'text' ? 'Generate dialogue' : mode === 'pregen' ? 'Pregenerate' : 'Run sequence'}</button><button className="button" onClick={pause} disabled={runState !== 'running'}>Pause</button><button className="button" onClick={stop} disabled={runState === 'idle'}>Stop</button><button className="button" onClick={() => run({ restart: true, single: mode === 'manual', pregen: mode === 'pregen', textOnly: executionMode === 'text' })} disabled={runState !== 'idle' || !!busy}>New run</button><button className="button" onClick={generateSessionAudio} disabled={!session || runState !== 'idle' || !!busy || !entries.some((item) => latest(item)?.dialogue && !latest(item)?.audioUrl)}>Generate all missing audio</button></div>
          {busy === 'Generating session audio' && <button className="button button-small audition-cancel" onClick={() => controllerRef.current?.abort()}>Cancel batch audio</button>}
          <p className="transport-caption">Text-only execution generates dialogue without TTS. Add audio later for one event or every text-only event without another LLM call. New sessions snapshot the context and modifier policy. Replay uses stored clips; simulated latency is not a measured replay delay.</p>
        </section>
        <div className="run-content"><section className="event-queue" aria-label="Event queue"><div className="content-heading"><h2>Event queue</h2><span>{session ? `${audioCount} / ${entries.length} voiced` : 'No session'}</span></div>{session ? <div className="queue-list">{entries.map((entry, index) => { const current = latest(entry); return <button key={index} className={`queue-item ${selectedIndex === index ? 'selected' : ''}`} onClick={() => { setSelectedIndex(index); setVariantIndex(-1); }}><span className="queue-index">{String(index + 1).padStart(2, '0')}</span><span className="queue-detail"><strong>{eventText(entry.event)}</strong><small>{entry.event?.type && entry.event.type !== eventText(entry.event) ? entry.event.type : current?.error ? 'Generation failed' : current?.audioUrl ? 'Audio ready' : current?.dialogue ? 'Dialogue ready' : entry.status || 'Queued'}</small></span><span className={`queue-state ${current?.error ? 'failed' : current?.audioUrl ? 'complete' : ''}`} aria-label={current?.error ? 'Error' : current?.audioUrl ? 'Audio ready' : 'Pending'} /></button>; })}</div> : <div className="empty-state"><strong>Start with a script.</strong><p>Choose a persona and scenario, then run or pregenerate. Your event queue will appear here.</p></div>}</section>
        <section className="transcript" aria-label="Transcript">
          <div className="content-heading"><h2>Transcript</h2>{selected && <span>Event {selectedIndex + 1} of {entries.length}</span>}</div>
          {selected ? <>
            <div className="event-source"><span>Source event</span><p>{eventText(selected.event)}</p>{typeof selected.event === 'object' && <details><summary>Raw event JSON</summary><pre>{pretty(selected.event)}</pre></details>}</div>
            <div className="transcript-body">
              <div className="section-heading"><h3>Announcer response</h3><span className="variant-count">{variants.length ? `${variants.length} variant${variants.length === 1 ? '' : 's'}` : 'Awaiting generation'}</span></div>
              {variants.length > 1 && <label className="field variant-select"><span>Inspect variant</span><select value={variantIndex < 0 ? variants.length - 1 : variantIndex} onChange={(event) => setVariantIndex(Number(event.target.value))}>{variants.map((item, index) => <option key={index} value={index}>Variant {index + 1}{index === variants.length - 1 ? ' · latest' : ''}{item.error ? ' · error' : ''}</option>)}</select></label>}
              {variant ? <>
                <blockquote>{variant.dialogue || 'No dialogue produced yet.'}</blockquote>
                {variant.error && <p className="inline-error">{typeof variant.error === 'string' ? variant.error : `${variant.error.stage ? `${variant.error.stage.toUpperCase()}: ` : ''}${variant.error.message || 'Generation failed.'}`}</p>}
                <div className="variant-meta"><span>{variant.model || 'Model not recorded'}</span><span>{variant.provider || 'Provider not recorded'}</span><span>{variant.voice || 'Voice not recorded'}</span></div>
                {variant.ttsInput && <details><summary>TTS input</summary><p className="detail-copy">{variant.ttsInput}</p></details>}
                {list(variant.unsupportedTags).length > 0 && <p className="tag-warning">Unknown / experimental tags: {variant.unsupportedTags.map(tagName).join(', ')}. {session?.config?.modifierPolicy === 'flag' ? 'Flag preserves these tags in the TTS input; audible behavior is unverified.' : 'Check the TTS input to see how the selected policy handled them.'}</p>}
                {list(variant.modifierWarnings).length > 0 && <div className="tag-warning" role="status"><strong>Modifier warnings</strong><ul>{variant.modifierWarnings.map((warning, index) => <li key={index}>{typeof warning === 'string' ? warning : warning?.message || pretty(warning)}</li>)}</ul></div>}
                {list(variant.missingModifiers).length > 0 && !list(variant.modifierWarnings).some((warning) => String(warning).includes('Required:')) && <p className="tag-warning" role="status">Required modifier missing: {variant.missingModifiers.map(tagName).join(', ') || 'at least one selected tag must appear in this dialogue.'}</p>}
                {variant.audioUrl && <audio className="clip-player" controls preload="none" src={variant.audioUrl}>Your browser does not support audio playback.</audio>}
                {variant.requestInspector && <details className="request-inspector"><summary>Request inspector · this variant</summary><div className="inspector-grid"><div><h4>LLM request</h4><pre>{pretty(variant.requestInspector.llm?.request ?? null)}</pre><h4>LLM response</h4><pre>{pretty(variant.requestInspector.llm?.response ?? null)}</pre><h4>LLM response metadata</h4><pre>{pretty(variant.requestInspector.llm?.responseMetadata ?? null)}</pre></div><div><h4>TTS request</h4><pre>{pretty(variant.requestInspector.tts?.request ?? null)}</pre><h4>TTS response metadata</h4><pre>{pretty(variant.requestInspector.tts?.responseMetadata ?? null)}</pre><h4>Transformations</h4><pre>{pretty(variant.requestInspector.transformations ?? [])}</pre></div></div></details>}
                {measurementWarnings(variant.metrics).length > 0 && <p className="tag-warning" role="status">Timing validation: {measurementWarnings(variant.metrics).join(' · ')} Event → playback for this announcement is excluded from session aggregates.</p>}
              </> : <p className="muted">No generated response yet. Run this event or step through the sequence.</p>}
          <div className="retry-row"><span>Retry stage</span><button className="button button-small" onClick={() => retry('all')} disabled={!!busy || runState !== 'idle'}>Dialogue + audio</button><button className="button button-small" onClick={() => retry('llm')} disabled={!!busy || runState !== 'idle'}>Dialogue only</button><button className="button button-small" onClick={() => retry('tts')} disabled={!!busy || runState !== 'idle' || !variant?.dialogue}>Audio only</button><button className="button button-small" onClick={() => skip(selectedIndex)} disabled={!!busy || runState !== 'idle'}>Skip event</button></div></div><label className="field notes-field"><span>Listening notes · saved in this browser</span><textarea rows={3} placeholder="What changed? Which delivery worked?" value={notes[selectedIndex] || ''} onChange={(event) => saveNote(event.target.value)} /></label></> : <div className="empty-state"><strong>Nothing to inspect yet.</strong><p>Select an event after starting a session to compare dialogue, audio, timings, and variants.</p></div>}</section></div>
        {comparison && <section className="session-dialogues" aria-label="Session comparison"><div className="content-heading"><h2>Dialogue comparison</h2><span>Same event position · independent snapshots</span></div><div className="comparison-columns"><div><h3>Current · {session?.config?.persona?.name || session?.id?.slice(0, 8)}</h3><p className="comparison-context">{session?.config?.contextMode || 'full'} context · {session?.config?.modifierUsage || session?.config?.persona?.modifierUsage || 'natural'} modifier use</p><blockquote>{variant?.dialogue || 'No dialogue for this event.'}</blockquote>{variant?.audioUrl && <audio controls preload="none" src={variant.audioUrl} aria-label="Current session clip" />}</div><div><h3>Compared · {comparison.config?.persona?.name || comparison.id?.slice(0, 8)}</h3><p className="comparison-context">{comparison.config?.contextMode || 'full'} context · {comparison.config?.modifierUsage || comparison.config?.persona?.modifierUsage || 'natural'} modifier use</p><blockquote>{latest(comparison.entries?.[selectedIndex])?.dialogue || 'No dialogue at this event position.'}</blockquote>{latest(comparison.entries?.[selectedIndex])?.audioUrl && <audio controls preload="none" src={latest(comparison.entries[selectedIndex]).audioUrl} aria-label="Compared session clip" />}</div></div></section>}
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
          }}><option value="">No comparison</option>{list(bootstrap.sessions).filter((item) => item.id !== session.id && item.config?.scenarioId === session.config?.scenarioId).map((item) => <option key={item.id} value={item.id}>{item.createdAt ? new Date(item.createdAt).toLocaleString() : item.id} · {item.id.slice(0, 8)}</option>)}</select></label>}
        </section>
        <section className="panel-section">
          <div className="section-heading"><h3>Timing summary</h3><span className="subtle">{timingValues.length} measured</span></div>
          <div className="metric-list">
            <div><span>Generated audio</span><strong>{audioCount} / {entries.length}</strong></div>
            <div><span>Mean event → playback</span><strong>{ms(mean)}</strong></div>
            <div><span>Median / p95 event → playback</span><strong>{ms(percentile(timingValues, .5))} / {ms(percentile(timingValues, .95))}</strong></div>
            <div><span>Min / max event → playback</span><strong>{ms(timingValues[0])} / {ms(timingValues.at(-1))}</strong></div>
            <div><span>Median / p95 generation</span><strong>{ms(percentile(generationValues, .5))} / {ms(percentile(generationValues, .95))}</strong></div>
            <div><span>Total audio duration</span><strong>{totalAudioDuration ? `${(totalAudioDuration / 1000).toFixed(1)} s` : '—'}</strong></div>
            <div><span>Selected event · LLM</span><strong>{ms(metric(variant?.metrics, 'llmMs', 'llmDurationMs', 'inferenceMs'))}</strong></div>
            <div><span>LLM first token</span><strong>{metric(variant?.metrics, 'llmFirstTokenMs') == null ? 'Unavailable · nonstreaming' : ms(metric(variant?.metrics, 'llmFirstTokenMs'))}</strong></div>
            <div><span>LLM response byte</span><strong>{ms(metric(variant?.metrics, 'llmFirstResponseByteMs'))}</strong></div>
            <div><span>Selected event · TTS</span><strong>{ms(metric(variant?.metrics, 'ttsMs', 'ttsDurationMs', 'speechMs'))}</strong></div>
            <div><span>Selected media duration</span><strong>{metric(variant?.metrics?.clientTiming, 'audioMediaDurationMs') != null ? `${(variant.metrics.clientTiming.audioMediaDurationMs / 1000).toFixed(1)} s` : '—'}</strong></div>
            <div><span>TTS real-time factor</span><strong>{metric(variant?.metrics, 'ttsMs') != null && metric(variant?.metrics?.clientTiming, 'audioMediaDurationMs') > 0 ? `${(variant.metrics.ttsMs / variant.metrics.clientTiming.audioMediaDurationMs).toFixed(2)}×` : '—'}</strong></div>
            <div><span>First audio byte</span><strong>{ms(metric(variant?.metrics, 'ttsFirstByteMs', 'firstByteMs'))}</strong></div>
            <div><span>Event to playback · client</span><strong>{ms(validPlayback(variant))}</strong></div>
            <div><span>Dispatch → request · client</span><strong>{ms(metric(variant?.metrics?.clientTiming, 'eventToRequestMs'))}</strong></div>
            <div><span>Dispatch → response · client</span><strong>{ms(metric(variant?.metrics?.clientTiming, 'responseReceivedMs'))}</strong></div>
            <div><span>Audio loading / buffering</span><strong>{ms(metric(variant?.metrics?.clientTiming, 'audioLoadMs'))}</strong></div>
            <div><span>Playback wall duration</span><strong>{ms(metric(variant?.metrics?.clientTiming, 'playbackWallMs'))}</strong></div>
            {activeSummary.tokenObservations > 0 && <><div><span>Prompt tokens</span><strong>{activeSummary.promptTokens.toLocaleString()}</strong></div><div><span>Completion tokens</span><strong>{activeSummary.completionTokens.toLocaleString()}</strong></div><div><span>Total tokens</span><strong>{tokens.toLocaleString()}</strong></div></>}
            {costs.length > 0 && <div><span>Reported LLM cost</span><strong>${costs.reduce((a, b) => a + b, 0).toFixed(4)}</strong></div>}
            {comparison && <><div className="compare-divider">Compared session</div><div><span>Generated audio</span><strong>{list(comparison.entries).filter((item) => latest(item)?.audioUrl).length} / {list(comparison.entries).length}</strong></div><div><span>Median / p95 · client</span><strong>{ms(percentile(comparisonValues, .5))} / {ms(percentile(comparisonValues, .95))}</strong></div></>}
          </div>
          <p className="metric-note">Only browser monotonic measurements count toward event → playback. First bytes reflect network delivery; replay is not measured as live latency. Distributions count available observations only.</p>
          {variant?.metrics && <details><summary>All recorded metrics</summary><pre>{pretty(variant.metrics)}</pre></details>}
          <div className="metric-distributions"><h4>Latency distributions · median / p95</h4>{['llmMs', 'ttsMs', 'llmFirstResponseByteMs', 'ttsFirstByteMs'].map((key) => <MetricDistribution key={key} label={key} values={distribution(entries, key)} />)}<MetricDistribution label="Client event → playback" values={timingValues} />{comparison && <><h4>Compared session</h4>{['llmMs', 'ttsMs'].map((key) => <MetricDistribution key={key} label={key} values={distribution(comparison.entries, key)} />)}<MetricDistribution label="Client event → playback" values={comparisonValues} /></>}</div>
          <div className="metric-distributions"><h4>Browser measurements · median / p95</h4>{['responseReceivedMs', 'audioLoadMs', 'playbackWallMs'].map((key) => <MetricDistribution key={key} label={key} values={summaries.map((item) => metric(item.metrics?.clientTiming, key)).filter((value) => value != null).sort((a, b) => a - b)} />)}</div>
          <div className="coverage-report">
            <h4>Modifier coverage · latest variants</h4>
            <p>{activeSummary.taggedCount} / {activeSummary.generated.length} generated events tagged ({activeSummary.generated.length ? `${(100 * activeSummary.taggedCount / activeSummary.generated.length).toFixed(1)}%` : '—'}) · {activeSummary.counts.size} unique tags · {activeSummary.unsupportedCount} unsupported occurrences</p>
            <p>{activeSummary.requested.filter((tag) => activeSummary.counts.has(tag)).length} / {activeSummary.requested.length} selected tags observed. Frequency: {[...activeSummary.counts].map(([tag, count]) => `${tag} ×${count}`).join(', ') || 'No tags yet.'}</p>
            {activeSummary.requested.length > 0 && <div className="coverage-tags">{activeSummary.requested.map((tag) => <span key={tag}><code>{tag}</code> {activeSummary.counts.get(tag) || 0}</span>)}</div>}
            <p>Average words per announcement: {activeSummary.averageWords == null ? '—' : activeSummary.averageWords.toFixed(1)} · Average media duration: {activeSummary.averageMediaMs == null ? '—' : `${(activeSummary.averageMediaMs / 1000).toFixed(1)} s`} (n={activeSummary.mediaCount}) · Valid client playback timings: {timingValues.length} / {activeSummary.variants.length}</p>
            {comparison && <p>Compared: {otherSummary.taggedCount} / {otherSummary.generated.length} tagged ({otherSummary.generated.length ? `${(100 * otherSummary.taggedCount / otherSummary.generated.length).toFixed(1)}%` : '—'}) · {otherSummary.counts.size} unique tags · {otherSummary.unsupportedCount} unsupported · {otherSummary.promptTokens.toLocaleString()} prompt + {otherSummary.completionTokens.toLocaleString()} completion tokens · {otherSummary.cost == null ? 'cost unavailable' : `$${otherSummary.cost.toFixed(4)}`}</p>}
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
