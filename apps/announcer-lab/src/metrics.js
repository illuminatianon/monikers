import { tagsIn } from '@monikers/announcer';
import { canonical, list } from './session-state.js';

export const metric = (metrics, ...keys) => keys.map((key) => metrics?.[key]).find((value) => typeof value === 'number' && Number.isFinite(value));
export const percentile = (values, fraction) => values.length ? values[Math.max(0, Math.ceil(values.length * fraction) - 1)] : null;
export const distribution = (values) => values.filter((value) => typeof value === 'number' && Number.isFinite(value)).sort((a, b) => a - b);
export const validPlayback = (variant) => list(variant?.metrics?.measurementFlags).length ? null : metric(variant?.metrics?.clientTiming, 'eventToPlaybackMs', 'dispatchToPlayingMs');
const sum = (values) => values.reduce((total, value) => total + value, 0);
const llmIdentity = (variant, index) => variant.metrics?.generationId || variant.metrics?.llmStartedAt || variant.id || `legacy-${index}`;
const llmCost = (variant) => metric(variant?.metrics, 'llmCost', 'cost');
const ttsCost = (variant) => metric(variant?.metrics, 'ttsCost');

export function sessionMetrics(session) {
  const entries = list(session?.entries);
  const selected = entries.map(canonical).filter(Boolean);
  const all = entries.flatMap((entry) => list(entry.variants));
  const byId = new Map(all.filter((variant) => variant.id).map((variant) => [variant.id, variant]));
  const source = (variant) => {
    let current = variant;
    const visited = new Set();
    while (current?.sourceVariantId && byId.has(current.sourceVariantId) && !visited.has(current.sourceVariantId)) {
      visited.add(current.sourceVariantId);
      current = byId.get(current.sourceVariantId);
    }
    return current;
  };
  const uniqueLlm = (variants) => {
    const distinct = new Map();
    for (const [index, variant] of variants.entries()) {
      const origin = source(variant);
      if (origin.dialogue && (metric(origin.metrics, 'llmMs') != null || llmCost(origin) != null))
        distinct.set(llmIdentity(origin, index), origin);
    }
    return [...distinct.values()];
  };
  const totalLlm = uniqueLlm(all);
  const selectedLlm = uniqueLlm(selected);
  const actual = selected.map((variant) => source(variant).requestInspector?.llm?.responseMetadata?.actual ||
    variant.requestInspector?.llm?.responseMetadata?.actual || {});
  const totals = (variants) => {
    const costs = variants.map(llmCost).filter((value) => value != null);
    return costs.length ? sum(costs) : null;
  };
  const ttsTotals = (variants) => {
    const costs = variants.map(ttsCost).filter((value) => value != null);
    return costs.length ? sum(costs) : null;
  };
  const tokens = (key) => sum(totalLlm.map((variant) => metric(variant.metrics, key) ?? 0));
  const durations = selected.map((variant) => metric(variant.metrics?.clientTiming, 'audioMediaDurationMs')).filter((value) => value != null);
  const catalog = session?.config?.modifierCatalog || [];
  const modifiers = session?.config?.persona?.modifiers || [];
  const words = selected.filter((variant) => variant.dialogue).map((variant) => {
    const cues = tagsIn(variant.dialogue, { catalog, selected: modifiers });
    let spoken = variant.dialogue;
    for (const cue of [...cues].reverse()) spoken = spoken.slice(0, cue.index) + ' ' + spoken.slice(cue.index + cue.tag.length);
    return spoken.trim().split(/\s+/).filter(Boolean).length;
  });
  const latency = (key, variants = selected) => distribution(variants.map((variant) => metric(variant.metrics, key)));
  return {
    selected, all, totalLlm, actual, llm: distribution(selectedLlm.map((variant) => metric(variant.metrics, 'llmMs'))),
    tts: latency('ttsMs'), firstAudio: latency('ttsFirstByteMs'),
    combined: distribution(selected.map((variant) => {
      const llm = metric(source(variant).metrics, 'llmMs');
      const tts = metric(variant.metrics, 'ttsMs');
      return llm != null && tts != null ? llm + tts : null;
    })),
    playback: distribution(selected.map(validPlayback)), overhead: latency('orchestrationOverheadMs'),
    serialization: latency('serializationMs'), transport: latency('transportMs'),
    words: words.length ? sum(words) / words.length : null,
    audioTotal: sum(durations), audioAverage: durations.length ? sum(durations) / durations.length : null,
    inputTokens: tokens('promptTokens'), outputTokens: tokens('completionTokens'), reasoningTokens: tokens('reasoningTokens'), cachedTokens: tokens('cachedTokens'),
    selectedLlmCost: totals(selectedLlm), totalLlmCost: totals(totalLlm), selectedTtsCost: ttsTotals(selected), totalTtsCost: ttsTotals(all),
  };
}
