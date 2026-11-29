export { generateDialogue, synthesize } from './providers.js';
export { generateEntry } from './generation.js';

const tagPattern = /\[[^\]\r\n]{1,50}\]|\([^()\r\n]{1,50}\)/g;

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
    'responseToPlayingMs', 'dispatchToPlayingMs', 'playbackDurationMs'];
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
    if (!object(item) || typeof item.tag !== 'string' || !/^(?:\[[^\[\]\r\n]{1,50}\]|\([^()\r\n]{1,50}\))$/.test(item.tag)) fail('Modifier tag must be a bracketed or parenthetical cue');
    text(item.category, 'Modifier category', 80);
    text(item.description, 'Modifier description', 500);
    for (const field of ['effect', 'scope', 'source', 'status', 'openRouterStatus']) {
      if (item[field] !== undefined && (typeof item[field] !== 'string' || item[field].length > 2000))
        fail(`Modifier ${field} must be a string of at most 2000 characters`);
    }
    if (item.compatibility !== undefined && (!object(item.compatibility) ||
      Object.values(item.compatibility).some(value => typeof value !== 'boolean')))
      fail('Modifier compatibility must map protocol names to booleans');
    if (seen.has(item.tag.toLowerCase())) fail('Modifier tags must be unique');
    seen.add(item.tag.toLowerCase());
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
  if (value.modifierUsage !== undefined) usage(value.modifierUsage);
  for (const field of ['modifiers', 'examples', 'pronunciations']) if (value[field] !== undefined && !Array.isArray(value[field])) fail(`${field} must be an array`);
  if (value.modifiers?.some(item => typeof item !== 'string')) fail('modifiers must contain tag strings');
  return { ...value, id };
}
export function unsupported(textValue, catalog) {
  const supported = new Set(catalog.map(item => item.tag.toLowerCase()));
  return [...new Set((textValue.match(tagPattern) || []).filter(tag => !supported.has(tag.toLowerCase())))];
}
export function missingModifiers(dialogue, selectedModifiers, modifierUsage) {
  return modifierUsage === 'required' &&
    !selectedModifiers.some(item => dialogue.toLowerCase().includes(item.tag.toLowerCase()))
    ? ['at-least-one-selected-modifier'] : [];
}
export function measurementFlagsFor(timing = {}, metrics = {}) {
  const flags = [];
  const toleranceMs = 5;
  const { eventToRequestMs, responseReceivedMs, eventToPlaybackMs,
    dispatchToRequestMs, requestToResponseMs, dispatchToPlayingMs } = timing;
  if (responseReceivedMs !== undefined && eventToRequestMs !== undefined &&
      responseReceivedMs + toleranceMs < eventToRequestMs) flags.push('response-before-request');
  if (eventToPlaybackMs !== undefined && responseReceivedMs !== undefined &&
      eventToPlaybackMs + toleranceMs < responseReceivedMs) flags.push('playback-before-response');
  if (dispatchToPlayingMs !== undefined && dispatchToRequestMs !== undefined &&
      requestToResponseMs !== undefined && dispatchToPlayingMs + toleranceMs < dispatchToRequestMs + requestToResponseMs)
    flags.push('playback-before-response');
  if (metrics.llmStartedAt && metrics.ttsStartedAt && Date.parse(metrics.ttsStartedAt) < Date.parse(metrics.llmStartedAt))
    flags.push('tts-before-llm');
  return [...new Set(flags)];
}
export function stripTags(value, tags) { return tags.reduce((out, tag) => out.replaceAll(tag, ''), value).replace(/\s{2,}/g, ' ').trim(); }
export function historyFor(session, index) {
  const mode = session.config.contextMode || (session.config.historyCount === 0 ? 'none' : 'recent');
  if (mode === 'none' || (mode === 'recent' && session.config.historyCount === 0)) return [];
  const previous = session.entries.slice(0, index);
  return (mode === 'recent' ? previous.slice(-session.config.historyCount) : previous)
    .map(entry => ({ event: entry.event, dialogue: [...entry.variants].reverse().find(v => v.dialogue)?.dialogue || null }));
}
