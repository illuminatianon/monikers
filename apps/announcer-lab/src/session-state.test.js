import assert from 'node:assert/strict';
import test from 'node:test';
import { alignedEntries, canonical, mergeEntry, mergeMetrics, variantId } from './session-state.js';
import { sessionMetrics } from './metrics.js';

test('incremental generation and timing update only the addressed session, event and variant', () => {
  const original = { id: 'one', entries: [{ event: { id: 1 }, variants: [{ id: 'a', metrics: {} }] }, { event: { id: 2 }, variants: [] }] };
  const entry = { event: { id: 2 }, variants: [{ id: 'b', dialogue: 'Hello', metrics: {} }] };
  const updated = mergeEntry(original, { sessionId: 'one', index: 1, entry });
  const timed = mergeMetrics(updated, { sessionId: 'one', index: 1, variantId: 'b', metrics: { clientTiming: { eventToPlaybackMs: 900 } }, playback: { kind: 'live' } });
  assert.equal(timed.entries[0], original.entries[0]);
  assert.equal(timed.entries[1].variants[0].metrics.clientTiming.eventToPlaybackMs, 900);
  const later = mergeMetrics(timed, { sessionId: 'one', index: 1, variantId: 'b', metrics: { llmMs: 400 } });
  assert.equal(later.entries[1].variants[0].metrics.clientTiming.eventToPlaybackMs, 900);
  assert.deepEqual(timed.entries[1].variants[0].playbacks, [{ kind: 'live' }]);
  assert.equal(mergeMetrics(timed, { sessionId: 'other', index: 1, variantId: 'b', metrics: {} }), timed);
  assert.equal(mergeMetrics(timed, { sessionId: 'one', index: 1, variantId: 'a', metrics: {} }), timed);
  assert.deepEqual(original.entries[1].variants, []);
});

test('legacy variant addresses and canonical selection stay compatible', () => {
  const entry = { variants: [{ dialogue: 'First' }, { dialogue: 'Last' }] };
  assert.equal(variantId(entry.variants[0], 0), 'legacy-0');
  assert.equal(canonical(entry).dialogue, 'Last');
  entry.canonicalVariantId = 'legacy-0';
  assert.equal(canonical(entry).dialogue, 'First');
});

test('comparison rejects edited events even if scenario ids match', () => {
  const left = { entries: [{ event: { value: 1 } }, { event: { value: 2 } }] };
  const right = { entries: [{ event: { value: 1 } }, { event: { value: 3 } }] };
  assert.equal(alignedEntries(left, right).length, 1);
  const reordered = { entries: [{ event: { value: 2 } }, { event: { value: 1 } }] };
  assert.deepEqual(alignedEntries(left, reordered).map(([first, second]) => [first.event.value, second.event.value]),
    [[1, 1], [2, 2]]);
});

test('cost accounting counts one LLM generation across TTS retries and all experimental speech', () => {
  const original = { id: 'llm', dialogue: 'Seven points', metrics: { generationId: 'gen-a', cost: 0.04, promptTokens: 10, completionTokens: 2, llmMs: 800 } };
  const retry = { id: 'speech', sourceVariantId: 'llm', dialogue: original.dialogue, audioUrl: '/audio/speech.mp3', metrics: { ttsMs: 300, ttsCost: 0.03 } };
  const session = { entries: [{ canonicalVariantId: 'speech', variants: [original, retry] }] };
  const result = sessionMetrics(session);
  assert.equal(result.totalLlmCost, 0.04);
  assert.equal(result.selectedLlmCost, 0.04);
  assert.equal(result.totalTtsCost, 0.03);
  assert.equal(result.inputTokens, 10);
  assert.equal(result.outputTokens, 2);
  assert.deepEqual(result.combined, [1100]);
  const discarded = { id: 'discarded', sourceVariantId: 'llm', dialogue: original.dialogue, metrics: { ttsMs: 400, ttsCost: 0.02 } };
  session.entries[0].variants.push(discarded);
  const again = sessionMetrics(session);
  assert.equal(again.totalLlmCost, 0.04);
  assert.equal(again.selectedLlmCost, 0.04);
  assert.equal(again.totalTtsCost, 0.05);
  assert.equal(again.selectedTtsCost, 0.03);
});
