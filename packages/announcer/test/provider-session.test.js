import assert from 'node:assert/strict';
import test from 'node:test';
import { canonicalVariant, classifyModifiers, clientTiming, generateDialogue, generateEntry, historyFor, historySignature, historyStale, measurementFlagsFor, missingModifiers, stripTags, synthesize, tagsIn, unsupported, validatePersona, variantFor, variantIdFor } from '@monikers/announcer';

const persona = { systemInstructions: 'Speak plainly.', model: 'openai/gpt-5.6-luna', ttsModel: 'bytedance-seed/seed-tts-3-0',
  voice: 'voice-a', examples: [{ event: { example: true }, dialogue: 'Example response' }],
  temperature: 0.8, reasoningEffort: 'low' };

function session(contextMode) {
  return { config: { contextMode, historyCount: 1 }, entries: [
    { event: { fact: 'first' }, variants: [{ dialogue: 'First response' }] },
    { event: { fact: 'skipped' }, variants: [] },
    { event: { fact: 'current' }, variants: [] },
    { event: { fact: 'future' }, variants: [] },
  ] };
}

test('history includes all previous facts, including skipped events, without future facts', () => {
  assert.deepEqual(historyFor(session('full'), 2), [
    { event: { fact: 'first' }, dialogue: 'First response' }, { event: { fact: 'skipped' }, dialogue: null },
  ]);
  assert.deepEqual(historyFor(session('recent'), 2), [{ event: { fact: 'skipped' }, dialogue: null }]);
  assert.deepEqual(historyFor(session('none'), 2), []);
});

test('prompt is inspectable with exact outgoing fields, redacted key, contextual history and non-mandatory examples', async () => {
  const original = globalThis.fetch;
  let sent;
  globalThis.fetch = async (_url, options) => {
    sent = JSON.parse(options.body);
    return new Response(JSON.stringify({ model: 'openai/gpt-5.6-luna', provider: 'provider-a',
      choices: [{ message: { content: 'Spoken response' } }], echo: 'secret-key' }),
    { headers: { 'content-type': 'application/json' } });
  };
  try {
    const result = await generateDialogue({ key: 'secret-key', persona: { ...persona, systemInstructions: 'Keep secret-key private' },
      scenario: { context: 'Context' }, event: { fact: 'current' }, history: historyFor(session('full'), 2),
      selectedModifiers: [{ tag: '[sighs]', description: 'A sigh', scope: 'insertion point' }],
      experimentalModifiers: ['[untested]'], modifierUsage: 'required' });
    assert.equal(sent.reasoning_effort, 'low');
    assert.equal('temperature' in sent, false);
    assert.equal(result.inspector.request.messages[0].content.includes('secret-key'), false);
    assert.match(result.inspector.request.messages[0].content, /insertion point/);
    assert.match(sent.messages[0].content, /\[untested\]: experimental, unverified/);
    assert.match(sent.messages.at(-2).content, /skipped/);
    assert.doesNotMatch(JSON.stringify(sent.messages), /future/);
    assert.match(sent.messages[1].content, /Illustrative example only/);
    assert.equal(result.inspector.response.echo, '[REDACTED]');
    assert.equal(result.inspector.responseMetadata.omittedParameters.temperature, 'Unsupported by configured Luna model');
    assert.equal(result.provider, 'provider-a');
  } finally { globalThis.fetch = original; }
});

test('required usage identifies missing selected tags independently of unsupported-tag policy', () => {
  assert.deepEqual(missingModifiers('Hello [laughs]', [{ tag: '[laughs]' }, { tag: '[sighs]' }], 'required'), []);
  assert.deepEqual(missingModifiers('Hello', [{ tag: '[sighs]' }], 'required'), ['at-least-one-selected-modifier']);
  assert.deepEqual(missingModifiers('Hello', [{ tag: '[sighs]' }], 'natural'), []);
  assert.deepEqual(missingModifiers('Hello [untested]', [], 'required'), ['at-least-one-selected-modifier']);
});

test('Seed request omits inactive instructions but records what was sent', async () => {
  const original = globalThis.fetch;
  let sent;
  globalThis.fetch = async (_url, options) => {
    sent = JSON.parse(options.body);
    return new Response(Uint8Array.of(1, 2, 3), { headers: { 'content-type': 'audio/mpeg' } });
  };
  try {
    const result = await synthesize({ key: 'secret-key', text: 'Hello', model: 'bytedance-seed/seed-tts-3-0',
      voice: 'voice-a', instructions: 'Cheerful' });
    assert.equal('instructions' in sent, false);
    assert.deepEqual(result.inspector.request, sent);
    assert.equal(result.metrics.ttsInstructionsStatus, 'inactive');
  } finally { globalThis.fetch = original; }
});
test('failed provider response retains redacted outgoing request and upstream response metadata', async () => {
  const original = globalThis.fetch;
  globalThis.fetch = async () => new Response(JSON.stringify({ error: { message: 'secret-key rejected' } }),
    { status: 429, headers: { 'content-type': 'application/json', 'x-generation-id': 'failed-id' } });
  try {
    await assert.rejects(
      generateDialogue({ key: 'secret-key', persona, scenario: { context: '' }, event: { fact: 'current' }, history: [] }),
      error => {
        assert.equal(error.inspector.responseMetadata.status, 429);
        assert.equal(error.inspector.responseMetadata.generationId, 'failed-id');
        assert.equal(error.inspector.response.error.message, '[REDACTED] rejected');
        assert.equal(error.inspector.request.model, persona.model);
        assert.doesNotMatch(error.message, /secret-key/);
        return true;
      });
    await assert.rejects(synthesize({ key: 'secret-key', text: 'Hello', model: persona.ttsModel, voice: persona.voice }),
      error => {
        assert.equal(error.inspector.responseMetadata.status, 429);
        assert.equal(error.inspector.response.error.message, '[REDACTED] rejected');
        assert.equal(error.inspector.request.input, 'Hello');
        return true;
      });
  } finally { globalThis.fetch = original; }
});

test('generation uses injected key, catalog, speech storage and session saving', async () => {
  const original = globalThis.fetch;
  const current = { id: 'session-a', config: { persona, scenario: { context: '' }, contextMode: 'none' },
    entries: [{ event: { fact: 'current' }, variants: [], status: 'pending' }] };
  const calls = [];
  globalThis.fetch = async url => url.endsWith('/chat/completions')
    ? new Response(JSON.stringify({ choices: [{ message: { content: 'Hello' } }] }), { headers: { 'content-type': 'application/json' } })
    : new Response(Uint8Array.of(1, 2, 3), { headers: { 'content-type': 'audio/mpeg' } });
  try {
    const result = await generateEntry(current, 0, {}, new AbortController().signal, {
      getKey: async () => { calls.push('key'); return 'secret-key'; },
      modifierCatalog: async () => { calls.push('catalog'); return []; },
      saveSpeech: async ({ bytes, sessionId, index }) => {
        assert.ok(bytes instanceof Uint8Array);
        assert.deepEqual([...bytes], [1, 2, 3]);
        assert.equal(sessionId, 'session-a');
        assert.equal(index, 0);
        calls.push('speech');
        return '/audio/session-a-0.mp3';
      },
      saveSession: async session => { assert.equal(session, current); calls.push('session'); },
    });
    assert.equal(result, current);
    assert.equal(current.entries[0].status, 'complete');
    assert.match(current.entries[0].variants[0].id, /^[0-9a-f-]{36}$/);
    assert.equal(current.entries[0].canonicalVariantId, current.entries[0].variants[0].id);
    assert.equal(current.entries[0].variants[0].historySignature, historySignature(current, 0));
    assert.equal(current.entries[0].variants[0].audioUrl, '/audio/session-a-0.mp3');
    assert.deepEqual(calls, ['key', 'catalog', 'speech', 'session']);
  } finally { globalThis.fetch = original; }
});


test('client monotonic timing validation rejects negative, nonfinite and unknown values', () => {
  assert.deepEqual(clientTiming({ eventToRequestMs: 0, bufferedPlayback: true }), { eventToRequestMs: 0, bufferedPlayback: true });
  for (const value of [{ eventToRequestMs: -1 }, { responseReceivedMs: Infinity }, { arbitrary: 12 },
    { bufferedPlayback: 1 }]) assert.throws(() => clientTiming(value), /Invalid client timing|bufferedPlayback/);
});

test('inconsistent client timing is retained but flagged rather than counted as valid latency', () => {
  const sample = clientTiming({ dispatchToRequestMs: 50, requestToResponseMs: 100,
    dispatchToPlayingMs: 120, eventToRequestMs: 50, responseReceivedMs: 145, eventToPlaybackMs: 120 });
  assert.deepEqual(measurementFlagsFor(sample), ['playback-before-response']);
  assert.deepEqual(measurementFlagsFor({ eventToRequestMs: 80, responseReceivedMs: 20 }), ['response-before-request']);
  assert.deepEqual(measurementFlagsFor({ eventToRequestMs: 50, responseReceivedMs: 150, eventToPlaybackMs: 170 }), []);
  assert.deepEqual(measurementFlagsFor({}, { llmStartedAt: '2026-01-01T00:00:02Z', ttsStartedAt: '2026-01-01T00:00:01Z' }),
    ['tts-before-llm']);
});

test('canonical dialogue is stable across later variants and historical signatures detect changes', () => {
  const current = session('full');
  const original = current.entries[0].variants[0];
  const signature = historySignature(current, 2);
  current.entries[0].canonicalVariantId = variantIdFor(original, 0);
  current.entries[0].variants.push({ id: 'retry', dialogue: 'Different response' });
  assert.equal(canonicalVariant(current.entries[0]), original);
  assert.equal(historySignature(current, 2), signature);
  assert.equal(historyStale(current, 2, { historySignature: signature }), false);
  assert.equal(historyStale(current, 2, {}), null);
  current.entries[0].canonicalVariantId = 'retry';
  assert.equal(historyStale(current, 2, { historySignature: signature }), true);
  assert.equal(variantFor(current.entries[0], 'legacy-0'), original);
  assert.equal(variantFor(current.entries[0], 'missing'), null);
});

test('modifier classification distinguishes selected, unselected, experimental and unknown cues without treating speech as tags', () => {
  const catalog = [{ tag: '[laughs]', status: 'byteplus-documented' }, { tag: '(whispers)', status: 'byteplus-documented' },
    { tag: '[sad]', status: 'byteplus-documented' }];
  const text = '[laughs] Hello (this is commentary) (whispers) [sad] [new] [new] [experiment]';
  const options = { catalog, selected: ['[laughs]', '[experiment]'], model: 'tts-a', provider: 'vendor-a', voice: 'voice-a',
    observations: [{ modifierTag: '[laughs]', model: 'tts-a', provider: 'vendor-a', voice: 'voice-a', effectObservation: 'audible intended effect' },
      { modifierTag: '[laughs]', model: 'tts-b', effectObservation: 'spoken literally' }] };
  assert.deepEqual(classifyModifiers(text, options).map(item => item.state),
    ['selected-documented', 'unselected-documented', 'unselected-documented', 'unknown', 'unknown', 'selected-experimental']);
  assert.equal(classifyModifiers(text, options)[0].observations.length, 1);
  assert.equal(classifyModifiers(text, options)[0].verifiedObservations.length, 1);
  assert.deepEqual(missingModifiers('Hello [ EXPERIMENT ]', ['[experiment]'], 'required'), []);
  assert.deepEqual(missingModifiers('Hello [experimentally]', ['[experiment]'], 'required'), ['at-least-one-selected-modifier']);
  assert.equal(classifyModifiers('[laughs]', { ...options, observations: [
    { modifierTag: '[laughs]', model: 'tts-a', voice: 'voice-a', effectObservation: 'audible intended effect' },
  ] })[0].verifiedObservations.length, 0);
  assert.deepEqual(unsupported(text, catalog, options.selected), ['[new]']);
  assert.equal(tagsIn(text, options).some(item => item.tag === '(this is commentary)'), false);
  assert.match(stripTags(text, ['[new]']), /\(this is commentary\)/);
});

test('prompt strategies preserve absent-strategy baseline while pair and none modes differ', async () => {
  const original = globalThis.fetch;
  const requests = [];
  globalThis.fetch = async (_url, options) => {
    requests.push(JSON.parse(options.body));
    return new Response(JSON.stringify({ choices: [{ message: { content: 'Okay' } }] }),
      { headers: { 'content-type': 'application/json' } });
  };
  try {
    for (const promptStrategy of [undefined, 'illustrative', 'pairs', 'none']) await generateDialogue({
      key: 'key', persona: { ...persona, promptStrategy }, scenario: {}, event: { current: true }, history: [] });
    assert.deepEqual(requests[0].messages, requests[1].messages);
    assert.deepEqual(requests[2].messages.slice(1, 3).map(message => message.role), ['user', 'assistant']);
    assert.equal(requests[3].messages.length, 2);
  } finally { globalThis.fetch = original; }
});

test('routing options and inspector distinguish requested from reported and strip encrypted reasoning', async () => {
  const original = globalThis.fetch;
  let request;
  globalThis.fetch = async (_url, options) => {
    request = JSON.parse(options.body);
    return new Response(JSON.stringify({ model: 'model-actual', service_tier: 'priority', provider: 'vendor',
      choices: [{ message: { content: 'Okay', reasoning_details: [{ type: 'reasoning.encrypted', encrypted_content: 'opaque', text: 'visible' }] } }],
      usage: { prompt_tokens: 5, completion_tokens: 3, cost: 0.02 } }), { headers: { 'content-type': 'application/json' } });
  };
  try {
    const result = await generateDialogue({ key: 'key', persona: { ...persona, modelVariant: 'nitro',
      providerSort: 'latency', serviceTier: 'priority' }, scenario: {}, event: {}, history: [] });
    assert.equal(request.model, `${persona.model}:nitro`);
    assert.equal(request.provider.sort, 'latency');
    assert.equal(request.service_tier, 'priority');
    assert.equal(result.inspector.responseMetadata.actual.provider, 'vendor');
    assert.equal(result.inspector.responseMetadata.actual.serviceTier, 'priority');
    assert.deepEqual(result.inspector.responseMetadata.unverified, ['reasoningEffort']);
    assert.doesNotMatch(JSON.stringify(result.inspector), /opaque/);
    assert.throws(() => validatePersona({ ...persona, name: 'Test', fastMode: true, providerSort: 'throughput' }, 'persona'),
      /Legacy Nitro routing/);
    assert.equal(result.metrics.promptTokens, 5);
    assert.equal(result.metrics.cost, 0.02);
  } finally { globalThis.fetch = original; }
});

test('explicit TTS retry keeps source dialogue and canonical history without duplicating LLM token costs', async () => {
  const original = globalThis.fetch;
  const current = { id: 'session-a', config: { persona, scenario: {}, contextMode: 'none', modifierCatalog: [] },
    entries: [{ event: {}, status: 'dialogue', variants: [
      { id: 'first', dialogue: 'First', metrics: { promptTokens: 10, completionTokens: 2, cost: 0.01 } },
      { id: 'second', dialogue: 'Second', metrics: { promptTokens: 20, completionTokens: 3, cost: 0.02 } },
    ], canonicalVariantId: 'first' }] };
  let sent;
  globalThis.fetch = async (url, options) => {
    assert.match(url, /audio\/speech$/);
    sent = JSON.parse(options.body);
    return new Response(Uint8Array.of(1, 2), { headers: { 'content-type': 'audio/mpeg' } });
  };
  try {
    await generateEntry(current, 0, { stage: 'tts', variantId: 'first' }, new AbortController().signal, {
      getKey: async () => 'key', saveSpeech: async () => '/audio.mp3', saveSession: async () => {} });
    const retry = current.entries[0].variants.at(-1);
    assert.equal(sent.input, 'First');
    assert.equal(retry.sourceVariantId, 'first');
    assert.equal(retry.dialogue, 'First');
    assert.equal(retry.metrics.promptTokens, undefined);
    assert.equal(retry.metrics.cost, undefined);
    assert.equal(current.entries[0].canonicalVariantId, retry.id);
    await assert.rejects(generateEntry(current, 0, { stage: 'tts', variantId: 'missing' }, new AbortController().signal, {
      getKey: async () => 'key', saveSpeech: async () => '/audio.mp3', saveSession: async () => {} }), /Dialogue variant not found/);
  } finally { globalThis.fetch = original; }
});

test('operator pause is accepted and cannot make valid monotonic playback appear before response', () => {
  const timing = clientTiming({ eventToPlaybackMs: 100, operatorPauseMs: 200, responseReceivedMs: 250 });
  assert.deepEqual(measurementFlagsFor(timing), []);
});
