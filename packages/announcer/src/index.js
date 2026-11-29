export { generateDialogue, synthesize } from './providers.js';
export { generateEntry } from './generation.js';

const bracketPattern = /\[[^\[\]\r\n]{1,50}\]/g;
const parentheticalPattern = /\([^()\r\n]{1,50}\)/g;
const cuePattern = /^(?:\[[^\[\]\r\n]{1,50}\]|\([^()\r\n]{1,50}\))$/;

export const normalizeTag = tag => `${tag[0]}${tag.slice(1, -1).trim().replace(/\s+/g, ' ').toLowerCase()}${tag.at(-1)}`;

function fail(message, status = 400) { throw Object.assign(new Error(message), { status }); }
function object(value) { return value !== null && typeof value === 'object' && !Array.isArray(value); }
function text(value, label, max = 50000) {
  if (typeof value !== 'string' || !value.trim() || value.length > max) fail(`${label} must be a nonempty string (max ${max} characters)`);
  return value;
}
export function policy(value) {
  if (!['flag', 'strip', 'regenerate'].includes(value)) fail('modifierPolicy must be flag, strip, or regenerate');
  return value;
}
export function usage(value) {
  if (!['natural', 'encouraged', 'required'].includes(value)) fail('modifierUsage must be natural, encouraged, or required');
  return value;
}
export function clientTiming(value) {
  if (!object(value)) fail('clientTiming must be an object');
  const fields = ['eventToRequestMs', 'responseReceivedMs', 'audioLoadMs', 'eventToPlaybackMs',
    'playbackWallMs', 'audioMediaDurationMs', 'dispatchToRequestMs', 'requestToResponseMs',
    'responseToPlayingMs', 'dispatchToPlayingMs', 'playbackDurationMs', 'operatorPauseMs'];
  for (const [key, metric] of Object.entries(value)) {
    if (key === 'bufferedPlayback') { if (typeof metric !== 'boolean') fail('bufferedPlayback must be boolean'); }
    else if (!fields.includes(key) || typeof metric !== 'number' || !Number.isFinite(metric) || metric < 0)
      fail(`Invalid client timing: ${key}`);
  }
  return value;
}
export function validateModifiers(value) {
  if (!object(value) || !Array.isArray(value.modifiers) || value.modifiers.length > 100) fail('modifiers must be an array of at most 100 entries');
  const seen = new Set();
  for (const item of value.modifiers) {
    if (!object(item) || typeof item.tag !== 'string' || !cuePattern.test(item.tag)) fail('Modifier tag must be a bracketed or parenthetical cue');
    text(item.category, 'Modifier category', 80);
    text(item.description, 'Modifier description', 500);
    for (const field of ['effect', 'scope', 'source', 'status', 'openRouterStatus']) {
      if (item[field] !== undefined && (typeof item[field] !== 'string' || item[field].length > 2000))
        fail(`Modifier ${field} must be a string of at most 2000 characters`);
    }
    if (item.compatibility !== undefined && (!object(item.compatibility) ||
      Object.values(item.compatibility).some(value => typeof value !== 'boolean')))
      fail('Modifier compatibility must map protocol names to booleans');
    if (seen.has(normalizeTag(item.tag))) fail('Modifier tags must be unique');
    seen.add(normalizeTag(item.tag));
  }
  return { modifiers: value.modifiers.map(item => ({ ...item })) };
}
export function validatePersona(value, id) {
  if (!object(value)) fail('Persona must be an object');
  if (value.id !== undefined && value.id !== id) fail('Persona ID cannot change');
  for (const field of ['name', 'systemInstructions', 'model', 'ttsModel', 'voice']) text(value[field], field);
  if (value.ttsInstructions !== undefined && typeof value.ttsInstructions !== 'string') fail('ttsInstructions must be a string');
  if (value.providerOrder !== undefined && (!Array.isArray(value.providerOrder) || !value.providerOrder.every(v => typeof v === 'string'))) fail('providerOrder must be a string array');
  if (value.fastMode !== undefined && typeof value.fastMode !== 'boolean') fail('fastMode must be boolean');
  if (value.temperature !== undefined && (typeof value.temperature !== 'number' || !Number.isFinite(value.temperature) || value.temperature < 0 || value.temperature > 2)) fail('temperature must be between 0 and 2');
  if (value.reasoningEffort !== undefined && !['', 'low', 'medium', 'high'].includes(value.reasoningEffort)) fail('reasoningEffort must be low, medium, or high');
  if (value.promptStrategy !== undefined && !['illustrative', 'pairs', 'none'].includes(value.promptStrategy)) fail('promptStrategy must be illustrative, pairs, or none');
  if (value.providerSort !== undefined && !['', 'price', 'latency', 'throughput'].includes(value.providerSort)) fail('providerSort must be price, latency, or throughput');
  if (value.serviceTier !== undefined && !['', 'default', 'flex', 'priority', 'fast', 'ultrafast'].includes(value.serviceTier)) fail('serviceTier must be default, flex, priority, fast, or ultrafast');
  if (value.fastMode && (value.providerSort || value.modelVariant || value.model !== 'openai/gpt-5.6-luna'))
    fail('Legacy Nitro routing is available only for Luna without another model variant or provider sort; disable it to choose those independently');
  if (value.modelVariant !== undefined && (typeof value.modelVariant !== 'string' || value.modelVariant && !/^[a-z0-9-]+$/.test(value.modelVariant))) fail('modelVariant must be a routing suffix');
  if (value.modifierUsage !== undefined) usage(value.modifierUsage);
  for (const field of ['modifiers', 'examples', 'pronunciations']) if (value[field] !== undefined && !Array.isArray(value[field])) fail(`${field} must be an array`);
  if (value.modifiers?.some(item => typeof item !== 'string' || !cuePattern.test(item))) fail('modifiers must contain bracketed or parenthetical cue strings');
  return { ...value, id };
}
export function tagsIn(value, { catalog = [], selected = [] } = {}) {
  const known = new Set([...catalog.map(item => item.tag), ...selected.map(item => typeof item === 'string' ? item : item.tag)].map(normalizeTag));
  const bracketed = [...value.matchAll(bracketPattern)].map(match => ({ tag: match[0], index: match.index }));
  const parenthetical = [...value.matchAll(parentheticalPattern)].filter(match => known.has(normalizeTag(match[0])))
    .map(match => ({ tag: match[0], index: match.index }));
  return [...bracketed, ...parenthetical].sort((a, b) => a.index - b.index);
}
export function classifyModifiers(value, { catalog = [], selected = [], observations = [], model, provider, voice } = {}) {
  const selectedTags = new Set(selected.map(item => normalizeTag(typeof item === 'string' ? item : item.tag)));
  const known = new Map(catalog.map(item => [normalizeTag(item.tag), item]));
  return tagsIn(value, { catalog, selected }).map(({ tag, index }) => {
    const item = known.get(normalizeTag(tag));
    const isSelected = selectedTags.has(normalizeTag(tag));
    const documented = item && (item.status === 'byteplus-documented' || item.openRouterStatus === 'verified' || !item.status);
    const state = !item && !isSelected ? 'unknown' : isSelected && !documented ? 'selected-experimental'
      : isSelected ? 'selected-documented' : documented ? 'unselected-documented' : 'unselected-experimental';
    const matching = observations.filter(observation =>
      (observation.tag || observation.modifierTag) && normalizeTag(observation.tag || observation.modifierTag) === normalizeTag(tag) &&
      (!observation.model && !observation.ttsModel || (observation.model || observation.ttsModel) === model) &&
      (!observation.voice || observation.voice === voice));
    const verifiedObservations = matching.filter(observation =>
      provider && (observation.provider || observation.requestInspector?.tts?.responseMetadata?.actual?.provider) === provider &&
      (observation.model || observation.ttsModel) === model && observation.voice === voice);
    return { tag, index, state, catalogItem: item || null, observations: matching, verifiedObservations };
  });
}
export function unsupported(value, catalog, selected = []) {
  return [...new Set(classifyModifiers(value, { catalog, selected }).filter(item => item.state === 'unknown').map(item => item.tag))];
}
export function missingModifiers(dialogue, selectedModifiers, modifierUsage) {
  const selected = new Set(selectedModifiers.map(item => normalizeTag(typeof item === 'string' ? item : item.tag)));
  return modifierUsage === 'required' &&
    !tagsIn(dialogue, { selected: selectedModifiers }).some(item => selected.has(normalizeTag(item.tag)))
    ? ['at-least-one-selected-modifier'] : [];
}
export function measurementFlagsFor(timing = {}, metrics = {}) {
  const flags = [];
  const toleranceMs = 5;
  const { eventToRequestMs, responseReceivedMs, eventToPlaybackMs, operatorPauseMs = 0,
    dispatchToRequestMs, requestToResponseMs, dispatchToPlayingMs } = timing;
  if (responseReceivedMs !== undefined && eventToRequestMs !== undefined &&
      responseReceivedMs + toleranceMs < eventToRequestMs) flags.push('response-before-request');
  if (eventToPlaybackMs !== undefined && responseReceivedMs !== undefined &&
      eventToPlaybackMs + operatorPauseMs + toleranceMs < responseReceivedMs) flags.push('playback-before-response');
  if (dispatchToPlayingMs !== undefined && dispatchToRequestMs !== undefined &&
      requestToResponseMs !== undefined && dispatchToPlayingMs + toleranceMs < dispatchToRequestMs + requestToResponseMs)
    flags.push('playback-before-response');
  if (metrics.llmStartedAt && metrics.ttsStartedAt && Date.parse(metrics.ttsStartedAt) < Date.parse(metrics.llmStartedAt))
    flags.push('tts-before-llm');
  return [...new Set(flags)];
}
export function stripTags(value, tags) {
  const remove = new Set(tags.map(normalizeTag));
  return value.replace(bracketPattern, match => remove.has(normalizeTag(match)) ? '' : match)
    .replace(parentheticalPattern, match => remove.has(normalizeTag(match)) ? '' : match).replace(/\s{2,}/g, ' ').trim();
}
export function variantIdFor(variant, index) { return variant.id || `legacy-${index}`; }
export function variantFor(entry, variantId) {
  const index = entry.variants.findIndex((variant, at) => variantIdFor(variant, at) === variantId);
  return index < 0 ? null : entry.variants[index];
}
export function canonicalVariant(entry) {
  return entry.canonicalVariantId ? variantFor(entry, entry.canonicalVariantId) :
    [...entry.variants].reverse().find(variant => variant.dialogue) || null;
}
export function historySignature(session, index) {
  const value = JSON.stringify(historyFor(session, index));
  let hash = 0xcbf29ce484222325n;
  for (let i = 0; i < value.length; i++) {
    hash ^= BigInt(value.charCodeAt(i));
    hash = BigInt.asUintN(64, hash * 0x100000001b3n);
  }
  return `fnv1a64-${hash.toString(16).padStart(16, '0')}`;
}
export function historyStale(session, index, variant) {
  return variant.historySignature ? variant.historySignature !== historySignature(session, index) : null;
}
export function historyFor(session, index) {
  const mode = session.config.contextMode || (session.config.historyCount === 0 ? 'none' : 'recent');
  if (mode === 'none' || (mode === 'recent' && session.config.historyCount === 0)) return [];
  const previous = session.entries.slice(0, index);
  return (mode === 'recent' ? previous.slice(-session.config.historyCount) : previous)
    .map(entry => ({ event: entry.event, dialogue: canonicalVariant(entry)?.dialogue || null }));
}
