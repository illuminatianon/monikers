import assert from 'node:assert/strict';
import test from 'node:test';
import { clientTiming, generateDialogue, generateEntry, historyFor, measurementFlagsFor, missingModifiers, synthesize } from '@monikers/announcer';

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
