import { createServer } from 'node:http';
import { readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { dataPath, getKey, listJson, listSessionSummaries, newId, readJson, safeId, saveJson, saveKey } from './storage.js';
import { clientTiming, generateEntry, measurementFlagsFor, policy, stripTags, synthesize,
  unsupported, usage, validateModifiers, validatePersona } from '@monikers/announcer';

const modifiersPath = fileURLToPath(new URL('../data/modifiers.json', import.meta.url));
const queues = new Map();
const effectObservations = new Set(['audible intended effect', 'no effect', 'spoken literally',
  'unexpected vocal behavior', 'synthesis failed', 'fails synthesis']);

function fail(message, status = 400) { throw Object.assign(new Error(message), { status }); }
function object(value) { return value !== null && typeof value === 'object' && !Array.isArray(value); }
function text(value, label, max = 50000) {
  if (typeof value !== 'string' || !value.trim() || value.length > max) fail(`${label} must be a nonempty string (max ${max} characters)`);
  return value;
}
function sessionSummary(session) {
  return { id: session.id, createdAt: session.createdAt,
    config: { personaId: session.config.personaId, scenarioId: session.config.scenarioId,
      personaName: session.config.personaName ?? session.config.persona?.name,
      scenarioName: session.config.scenarioName ?? session.config.scenario?.name },
    eventCount: session.entries.length };
}
function variantFor(entry, input) {
  const variants = entry?.variants;
  if (!variants) fail('Variant not found', 404);
  if (input.variantId !== undefined) {
    if (typeof input.variantId !== 'string' || !input.variantId) fail('Invalid variantId');
    const variant = variants.find((candidate, index) => (candidate.id ?? `legacy-${index}`) === input.variantId);
    if (!variant) fail('Variant not found', 404);
    return variant;
  }
  if (input.variantIndex !== undefined && (!Number.isSafeInteger(input.variantIndex) || input.variantIndex < 0))
    fail('Invalid variantIndex');
  const variant = input.variantIndex === undefined ? variants.at(-1) : variants[input.variantIndex];
  if (!variant) fail('Variant not found', 404);
  return variant;
}
function variantIdFor(entry, variant) {
  const index = entry.variants.indexOf(variant);
  return variant.id ?? `legacy-${index}`;
}
function entryResult(session, index, timings = {}) {
  return { sessionId: session.id, index, entry: session.entries[index], ...timings };
}
function eventIndex(part) {
  const index = Number(part);
  if (!Number.isSafeInteger(index) || index < 0 || String(index) !== part) fail('Invalid event index');
  return index;
}
async function modifierCatalog() { return validateModifiers(await readJson(modifiersPath)).modifiers; }
function validateScenario(value, id) {
  if (!object(value)) fail('Scenario must be an object');
  if (value.id !== undefined && value.id !== id) fail('Scenario ID cannot change');
  text(value.name, 'Scenario name', 200);
  if (value.context !== undefined && (typeof value.context !== 'string' || value.context.length > 20000)) fail('Scenario context must be a string');
  if (!Array.isArray(value.events) || !value.events.length || value.events.length > 500) fail('Scenario requires 1–500 events');
  for (const event of value.events) {
    if (!object(event) || !Object.keys(event).length || JSON.stringify(event).length > 20000) fail('Each event must be a nonempty object under 20 KB');
  }
  return { ...value, context: value.context ?? '', id };
}
function json(res, status, value) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(value));
}
async function bodyJson(req) {
  if (!req.headers['content-type']?.toLowerCase().startsWith('application/json')) fail('Content-Type must be application/json', 415);
  let size = 0;
  const chunks = [];
  for await (const chunk of req) {
    size += chunk.length;
    if (size > 2_000_000) fail('Request body is too large', 413);
    chunks.push(chunk);
  }
  try { const value = JSON.parse(Buffer.concat(chunks).toString('utf8')); if (!object(value)) fail('Request body must be an object'); return value; }
  catch (error) { if (error.status) throw error; fail('Malformed JSON body'); }
}
async function load(group, id) {
  try { return await readJson(dataPath(group, id)); }
  catch (error) { if (error.code === 'ENOENT') fail(`${group.slice(0, -1)} not found`, 404); throw error; }
}
async function locked(id, work) {
  const previous = queues.get(id) || Promise.resolve();
  const next = previous.catch(() => {}).then(work);
  queues.set(id, next);
  try { return await next; } finally { if (queues.get(id) === next) queues.delete(id); }
}
async function saveSpeech({ bytes, sessionId, index }) {
  const audioId = `${sessionId}-${index}-${newId()}`;
  await writeFile(dataPath('sessions', audioId, '.mp3'), bytes, { flag: 'wx' });
  return `/audio/${audioId}.mp3`;
}
const generationRuntime = { getKey, modifierCatalog, saveSpeech };

async function route(req, res, signal) {
  const path = new URL(req.url, 'http://localhost').pathname;
  const parts = path.split('/').filter(Boolean);
  const method = req.method;
  if (method === 'GET' && path === '/api/bootstrap') {
    const [personas, scenarios, sessions, key, modifiers] = await Promise.all([listJson('personas'), listJson('scenarios'), listSessionSummaries(sessionSummary), getKey(), modifierCatalog()]);
    return json(res, 200, { personas, scenarios, sessions, modifiers, hasKey: Boolean(key) });
  }
  if (method === 'PUT' && path === '/api/modifiers') {
    const input = validateModifiers(await bodyJson(req));
    await locked('catalog-modifiers', () => saveJson(modifiersPath, input));
    return json(res, 200, input);
  }
  if (method === 'POST' && path === '/api/key') {
    const { key } = await bodyJson(req);
    text(key, 'API key', 1000);
    await saveKey(key.trim());
    return json(res, 200, { hasKey: true });
  }
  if (method === 'POST' && path === '/api/personas') {
    const value = await bodyJson(req);
    const id = newId();
    const persona = validatePersona({ ...value, id }, id);
    await saveJson(dataPath('personas', id), persona);
    return json(res, 201, persona);
  }
  if (parts[0] === 'api' && parts[1] === 'personas' && parts.length === 3 && method === 'PUT') {
    const id = safeId(parts[2]);
    await load('personas', id);
    const persona = validatePersona(await bodyJson(req), id);
    await saveJson(dataPath('personas', id), persona);
    return json(res, 200, persona);
  }
  if (parts[0] === 'api' && parts[1] === 'scenarios' && parts.length === 3 && method === 'PUT') {
    const id = safeId(parts[2]);
    await load('scenarios', id);
    const scenario = validateScenario(await bodyJson(req), id);
    await saveJson(dataPath('scenarios', id), scenario);
    return json(res, 200, scenario);
  }
  if (method === 'POST' && (path === '/api/scenarios' || path === '/api/scenarios/import')) {
    const value = await bodyJson(req);
    const id = newId();
    const scenario = validateScenario({ ...value, id }, id);
    await saveJson(dataPath('scenarios', id), scenario);
    return json(res, 201, scenario);
  }
  if (method === 'POST' && path === '/api/sessions') {
    const input = await bodyJson(req);
    const [persona, scenario] = await Promise.all([load('personas', safeId(input.personaId)), load('scenarios', safeId(input.scenarioId))]);
    const historyCount = input.historyCount ?? 4;
    if (!Number.isInteger(historyCount) || historyCount < 0 || historyCount > 100) fail('historyCount must be an integer from 0 to 100');
    const contextMode = input.contextMode ?? 'full';
    if (!['full', 'recent', 'none'].includes(contextMode)) fail('contextMode must be full, recent, or none');
    const promptStrategy = input.promptStrategy ?? persona.promptStrategy ?? 'illustrative';
    if (!['illustrative', 'pairs', 'none'].includes(promptStrategy)) fail('promptStrategy must be illustrative, pairs, or none');
    const session = { id: newId(), createdAt: new Date().toISOString(), config: { personaId: persona.id, scenarioId: scenario.id,
      personaName: persona.name, scenarioName: scenario.name, persona: structuredClone(persona), scenario: structuredClone(scenario), modifierCatalog: await modifierCatalog(),
      contextMode, historyCount, promptStrategy, modifierUsage: usage(input.modifierUsage || persona.modifierUsage || 'natural'),
      modifierPolicy: policy(input.modifierPolicy || 'flag') },
      entries: scenario.events.map(event => ({ event: structuredClone(event), variants: [], status: 'pending' })) };
    await saveJson(dataPath('sessions', session.id), session, { compact: true });
    return json(res, 201, session);
  }
  if (parts[0] === 'api' && parts[1] === 'sessions' && parts.length >= 3) {
    const id = safeId(parts[2]);
    if (parts.length === 3 && method === 'GET') return json(res, 200, await load('sessions', id));
    if (parts.length === 4 && parts[3] === 'export' && method === 'GET') {
      const session = await load('sessions', id);
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Content-Disposition': `attachment; filename="session-${id}.json"`, 'Cache-Control': 'no-store' });
      return res.end(JSON.stringify(session, null, 2));
    }
    if (parts.length === 6 && parts[3] === 'events' && method === 'POST' && ['generate', 'skip', 'adopt'].includes(parts[5])) {
      const index = eventIndex(parts[4]);
      const action = parts[5];
      const options = action === 'skip' ? {} : await bodyJson(req);
      const result = await locked(id, async () => {
        const current = await load('sessions', id);
        const entry = current.entries[index];
        if (!entry) fail('Event index not found', 404);
        if (action === 'generate') {
          let timings;
          await generateEntry(current, index, options, signal, {
            ...generationRuntime, saveSession: async session => {
              timings = await saveJson(dataPath('sessions', session.id), session, { compact: true });
            },
          });
          return entryResult(current, index, timings);
        }
        if (action === 'adopt') {
          if (options.variantId === undefined) fail('variantId is required');
          const variant = variantFor(entry, options);
          if (!variant.dialogue) fail('Only dialogue variants can be adopted');
          entry.canonicalVariantId = variantIdFor(entry, variant);
          entry.status = variant.audioUrl ? 'complete' : 'dialogue';
        } else entry.status = 'skipped';
        const timings = await saveJson(dataPath('sessions', id), current, { compact: true });
        return entryResult(current, index, timings);
      });
      return json(res, 200, result);
    }
    if (parts.length === 6 && parts[3] === 'events' && parts[5] === 'timing' && method === 'POST') {
      const index = eventIndex(parts[4]);
      const input = await bodyJson(req);
      const timing = clientTiming(input.clientTiming);
      const result = await locked(id, async () => {
        const current = await load('sessions', id);
        const entry = current.entries[index];
        const variant = variantFor(entry, input);
        if (!Array.isArray(variant.metrics?.measurementFlags)) fail('Legacy variant timing is read-only', 409);
        const mergedTiming = { ...variant.metrics.clientTiming, ...timing };
        const measurementFlags = measurementFlagsFor(mergedTiming, variant.metrics);
        const { eventToPlaybackMs: previousLatency, ...metrics } = variant.metrics;
        variant.metrics = { ...metrics, clientTiming: mergedTiming, measurementFlags,
          ...(measurementFlags.length || previousLatency === undefined ? {} : { eventToPlaybackMs: previousLatency }) };
        await saveJson(dataPath('sessions', id), current, { compact: true });
        return { sessionId: id, index, variantId: variantIdFor(entry, variant), metrics: variant.metrics };
      });
      return json(res, 200, result);
    }
    if (parts.length === 4 && parts[3] === 'playback' && method === 'POST') {
      const input = await bodyJson(req);
      const result = await locked(id, async () => {
        const current = await load('sessions', id);
        if (!Number.isSafeInteger(input.index) || !current.entries[input.index]) fail('Invalid playback event index');
        const entry = current.entries[input.index];
        const variant = variantFor(entry, input);
        if (!variant.audioUrl) fail('Playback requires a generated audio variant');
        if (![input.startedAt, input.endedAt].every(value => typeof value === 'string' && Number.isFinite(Date.parse(value)))) fail('Playback timestamps must be ISO date strings');
        const started = Date.parse(input.startedAt), ended = Date.parse(input.endedAt);
        if (ended < started || !Number.isFinite(input.duration) || input.duration < 0) fail('Invalid playback duration');
        const kind = input.kind ?? 'live';
        if (!['live', 'replay'].includes(kind)) fail('Playback kind must be live or replay');
        const timing = input.clientTiming === undefined && input.timing === undefined
          ? undefined : clientTiming(input.clientTiming ?? input.timing);
        const playback = { kind, startedAt: input.startedAt, endedAt: input.endedAt, duration: input.duration,
          ...(timing ? { clientTiming: timing } : {}) };
        variant.playbacks = [...(variant.playbacks || []), playback];
        if (kind === 'live' && Array.isArray(variant.metrics?.measurementFlags)) {
          const mergedTiming = { ...variant.metrics.clientTiming, ...timing };
          const measurementFlags = measurementFlagsFor(mergedTiming, variant.metrics);
          const { eventToPlaybackMs: previousLatency, ...metrics } = variant.metrics;
          variant.metrics = { ...metrics, playbackStartedAt: input.startedAt, playbackEndedAt: input.endedAt,
            playbackDurationMs: input.duration, clientTiming: mergedTiming, measurementFlags,
            ...(measurementFlags.length ? {} : timing?.eventToPlaybackMs !== undefined
              ? { eventToPlaybackMs: timing.eventToPlaybackMs }
              : previousLatency === undefined ? {} : { eventToPlaybackMs: previousLatency }) };
        }
        await saveJson(dataPath('sessions', id), current, { compact: true });
        return { sessionId: id, index: input.index, variantId: variantIdFor(entry, variant), metrics: variant.metrics, playback };
      });
      return json(res, 200, result);
    }
  }
  if (method === 'GET' && path === '/api/auditions') {
    const auditions = await listJson('auditions');
    return json(res, 200, auditions.sort((a, b) => b.createdAt.localeCompare(a.createdAt)).map(a => ({ ...a, notes: a.notes ?? '' })));
  }
  if (method === 'PATCH' && parts[0] === 'api' && parts[1] === 'auditions' && parts.length === 3) {
    const id = safeId(parts[2]);
    const input = await bodyJson(req);
    if (input.notes !== undefined && (typeof input.notes !== 'string' || input.notes.length > 5000)) fail('notes must be a string of at most 5000 characters');
    if (input.effectObservation !== undefined && !effectObservations.has(input.effectObservation))
      fail('Invalid effectObservation');
    if (input.groupId !== undefined && (typeof input.groupId !== 'string' || input.groupId.length > 100))
      fail('groupId must be a string of at most 100 characters');
    const audition = await locked(`audition-${id}`, async () => {
      const current = await load('auditions', id);
      if (input.notes !== undefined) current.notes = input.notes;
      if (input.effectObservation !== undefined) current.effectObservation = input.effectObservation;
      if (input.groupId !== undefined) current.groupId = input.groupId;
      await saveJson(dataPath('auditions', id), current);
      return current;
    });
    return json(res, 200, audition);
  }
  if (method === 'POST' && path === '/api/auditions') {
    const input = await bodyJson(req);
    const key = await getKey();
    if (!key) fail('Set an OpenRouter API key first');
    const textValue = text(input.text, 'text', 10000);
    const policyValue = policy(input.modifierPolicy || 'flag');
    const catalog = await modifierCatalog();
    const unsupportedTags = unsupported(textValue, catalog);
    if (unsupportedTags.length && policyValue === 'regenerate') fail('Audition cannot regenerate text; choose flag or strip');
    const ttsInput = policyValue === 'strip' ? stripTags(textValue, unsupportedTags) : textValue;
    if (!ttsInput) fail('No spoken text after removing unsupported cues');
    const model = text(input.model, 'model', 200);
    const voice = text(input.voice, 'voice', 200);
    if (input.instructions !== undefined && typeof input.instructions !== 'string') fail('instructions must be a string');
    if (input.groupId !== undefined) text(input.groupId, 'groupId', 100);
    if (input.modifierTag !== undefined && (typeof input.modifierTag !== 'string' || input.modifierTag.length > 100))
      fail('modifierTag must be a string of at most 100 characters');
    if (input.effectObservation !== undefined && !effectObservations.has(input.effectObservation)) fail('Invalid effectObservation');
    const id = newId();
    const audition = { id, text: textValue, ttsInput, unsupportedTags, voice, model, instructions: input.instructions || '',
      audioUrl: null, status: 'error', error: null, notes: '', modifierCatalog: catalog, createdAt: new Date().toISOString(),
      metrics: {}, requestInspector: { transformations: policyValue === 'strip' && unsupportedTags.length
        ? [{ type: 'strip-unsupported-tags', tags: unsupportedTags,
          before: textValue.replaceAll(key, '[REDACTED]'), after: ttsInput.replaceAll(key, '[REDACTED]') }] : [] },
      modifierWarnings: unsupportedTags.length && policyValue === 'flag' ? [`Unrecognized cues passed through: ${unsupportedTags.join(', ')}`] : [],
      ...(input.groupId !== undefined ? { groupId: input.groupId } : {}),
      ...(input.modifierTag !== undefined ? { modifierTag: input.modifierTag } : {}),
      ...(input.effectObservation !== undefined ? { effectObservation: input.effectObservation } : {}) };
    try {
      const generated = await synthesize({ key, text: ttsInput, model, voice, instructions: input.instructions || '', signal });
      await writeFile(dataPath('auditions', id, '.mp3'), generated.bytes, { flag: 'wx' });
      audition.audioUrl = `/audio/${id}.mp3`;
      audition.status = 'complete';
      audition.metrics = generated.metrics;
      audition.requestInspector.tts = generated.inspector;
      audition.provider = generated.inspector.responseMetadata.actual.provider;
    } catch (error) {
      if (error.name === 'AbortError' || !error.inspector) throw error;
      audition.error = { stage: 'tts', message: error.message };
      audition.effectObservation = 'fails synthesis';
      audition.requestInspector.tts = error.inspector;
    }
    await saveJson(dataPath('auditions', id), audition);
    return json(res, 201, audition);
  }
  if (parts[0] === 'audio' && parts.length === 2 && method === 'GET') {
    if (!parts[1].endsWith('.mp3')) fail('Audio not found', 404);
    const id = safeId(parts[1].slice(0, -4));
    // IDs are generated by this server; check both stores without exposing filesystem paths.
    let bytes;
    try { bytes = await readFile(dataPath('sessions', id, '.mp3')); }
    catch (error) {
      if (error.code !== 'ENOENT') throw error;
      try { bytes = await readFile(dataPath('auditions', id, '.mp3')); }
      catch (other) { if (other.code === 'ENOENT') fail('Audio not found', 404); throw other; }
    }
    res.writeHead(200, { 'Content-Type': 'audio/mpeg', 'Content-Length': bytes.length, 'Cache-Control': 'no-store' });
    return res.end(bytes);
  }
  fail('Not found', 404);
}

export const server = createServer(async (req, res) => {
  const controller = new AbortController();
  res.on('close', () => { if (!res.writableEnded) controller.abort(); });
  try { await route(req, res, controller.signal); }
  catch (error) {
    if (res.destroyed) return;
    const status = error.status || (error.name === 'AbortError' ? 499 : 500);
    if (status >= 500) console.error(error);
    json(res, status, { error: error.message });
  }
});

if (process.argv[1] && new URL(`file://${process.argv[1]}`).pathname === new URL(import.meta.url).pathname) {
  const port = Number(process.env.PORT || 3001);
  server.listen(port, '127.0.0.1', () => console.log(`Monikers API listening on http://127.0.0.1:${port}`));
}
