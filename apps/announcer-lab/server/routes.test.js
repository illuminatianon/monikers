import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const root = await mkdtemp(join(tmpdir(), 'announcer-routes-'));
process.env.ANNOUNCER_LAB_DATA_DIR = root;
const { server } = await import('./index.js');
const { dataPath, readJson } = await import('./storage.js');

async function request(path, method = 'GET', body) {
  const response = await fetch(`http://127.0.0.1:${server.address().port}${path}`, {
    method, ...(body === undefined ? {} : { headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }),
  });
  return { status: response.status, body: await response.json() };
}

test('isolated persona/session routes preserve full GET and export while returning small mutations', async () => {
  server.listen(0, '127.0.0.1');
  await new Promise(resolve => server.once('listening', resolve));
  try {
    const personaInput = { id: 'source-template', name: 'Official', systemInstructions: 'Be concise',
      model: 'openai/gpt-5.6-luna', ttsModel: 'bytedance-seed/seed-tts-3-0', voice: 'speaker' };
    const created = await request('/api/personas', 'POST', personaInput);
    assert.equal(created.status, 201);
    assert.notEqual(created.body.id, personaInput.id);
    const duplicate = await request('/api/personas', 'POST', { ...created.body, name: 'Official Copy' });
    assert.equal(duplicate.status, 201);
    assert.notEqual(duplicate.body.id, created.body.id);
    assert.equal((await readJson(dataPath('personas', duplicate.body.id))).name, 'Official Copy');
    assert.equal((await request(`/api/personas/${created.body.id}`, 'PUT', { ...created.body, id: 'invalid' })).status, 400);
    const scenario = await request('/api/scenarios', 'POST', { name: 'Round', events: [{ fact: 'one' }] });
    assert.equal(scenario.status, 201);
    const session = await request('/api/sessions', 'POST', { personaId: duplicate.body.id, scenarioId: scenario.body.id });
    assert.equal(session.status, 201);
    const id = session.body.id;
    assert.equal(session.body.config.contextMode, 'full');
    assert.equal(session.body.config.promptStrategy, 'illustrative');
    assert.equal((await request('/api/sessions', 'POST', { personaId: duplicate.body.id,
      scenarioId: scenario.body.id, contextMode: 'unknown' })).status, 400);
    assert.equal((await request('/api/sessions', 'POST', { personaId: duplicate.body.id,
      scenarioId: scenario.body.id, promptStrategy: 'unknown' })).status, 400);
    const custom = await request('/api/sessions', 'POST', { personaId: duplicate.body.id,
      scenarioId: scenario.body.id, contextMode: 'recent', promptStrategy: 'pairs' });
    assert.equal(custom.status, 201);
    assert.equal(custom.body.config.contextMode, 'recent');
    assert.equal(custom.body.config.promptStrategy, 'pairs');
    const bootstrap = await request('/api/bootstrap');
    assert.equal(bootstrap.status, 200);
    assert.deepEqual(bootstrap.body.sessions.find(item => item.id === id), {
      id, createdAt: session.body.createdAt, config: { personaId: duplicate.body.id, scenarioId: scenario.body.id,
        personaName: 'Official Copy', scenarioName: 'Round' }, eventCount: 1,
    });
    const summaryPath = dataPath('sessions', id, '.summary.json');
    assert.deepEqual((await readJson(summaryPath)).summary, bootstrap.body.sessions.find(item => item.id === id));
    const cached = await readFile(summaryPath, 'utf8');
    await request('/api/bootstrap');
    assert.equal(await readFile(summaryPath, 'utf8'), cached);
    const skipped = await request(`/api/sessions/${id}/events/0/skip`, 'POST');
    assert.equal(skipped.status, 200);
    assert.deepEqual(Object.keys(skipped.body).sort(), ['entry', 'index', 'saveMs', 'serializationMs', 'sessionId']);
    assert.equal(skipped.body.entry.status, 'skipped');
    assert.ok(skipped.body.saveMs >= 0 && skipped.body.serializationMs >= 0);
    assert.equal((await request(`/api/sessions/${id}`)).body.entries[0].status, 'skipped');
    await request('/api/key', 'POST', { key: 'test-key' });
    const originalFetch = globalThis.fetch;
    globalThis.fetch = (url, options) => String(url).startsWith('http://127.0.0.1:')
      ? originalFetch(url, options)
      : Promise.resolve(new Response(JSON.stringify({ choices: [{ message: { content: 'Hello competitors' } }] }),
        { headers: { 'content-type': 'application/json' } }));
    let generated;
    try { generated = await request(`/api/sessions/${id}/events/0/generate`, 'POST', { stage: 'llm' }); }
    finally { globalThis.fetch = originalFetch; }
    assert.equal(generated.status, 200);
    assert.deepEqual(Object.keys(generated.body).sort(), ['entry', 'index', 'saveMs', 'serializationMs', 'sessionId']);
    assert.equal(generated.body.entry.variants.at(-1).dialogue, 'Hello competitors');
    assert.equal(generated.body.entry.status, 'dialogue');
    const existing = await readJson(dataPath('sessions', id));
    existing.entries[0].variants = [
      { dialogue: 'Old', audioUrl: '/audio/old.mp3', metrics: { measurementFlags: [] }, playbacks: [] },
      { id: 'new-variant', dialogue: 'New', audioUrl: '/audio/new.mp3', metrics: { measurementFlags: [] }, playbacks: [] },
    ];
    await writeFile(dataPath('sessions', 'old', '.mp3'), Uint8Array.of(1, 2, 3));
    const audio = await fetch(`http://127.0.0.1:${server.address().port}/audio/old.mp3`);
    assert.equal(audio.status, 200);
    assert.equal(audio.headers.get('content-type'), 'audio/mpeg');
    assert.deepEqual([...new Uint8Array(await audio.arrayBuffer())], [1, 2, 3]);
    await writeFile(dataPath('sessions', id), JSON.stringify(existing));
    assert.equal((await request(`/api/sessions/${id}/events/0/adopt`, 'POST', { variantId: 'unknown' })).status, 404);
    const adopted = await request(`/api/sessions/${id}/events/0/adopt`, 'POST', { variantId: 'legacy-0' });
    assert.equal(adopted.status, 200);
    assert.equal(adopted.body.entry.canonicalVariantId, 'legacy-0');
    assert.equal(adopted.body.entry.status, 'complete');
    const timing = await request(`/api/sessions/${id}/events/0/timing`, 'POST', { variantId: 'legacy-0', clientTiming: { eventToRequestMs: 12 } });
    assert.equal(timing.status, 200);
    assert.deepEqual(Object.keys(timing.body).sort(), ['index', 'metrics', 'sessionId', 'variantId']);
    assert.equal(timing.body.variantId, 'legacy-0');
    assert.equal(timing.body.metrics.clientTiming.eventToRequestMs, 12);
    const startedAt = '2026-11-28T12:00:00.000Z', endedAt = '2026-11-28T12:00:01.000Z';
    const playback = await request(`/api/sessions/${id}/playback`, 'POST', { index: 0, variantId: 'new-variant', startedAt, endedAt, duration: 1000, clientTiming: { eventToPlaybackMs: 50 } });
    assert.equal(playback.status, 200);
    assert.deepEqual(Object.keys(playback.body).sort(), ['index', 'metrics', 'playback', 'sessionId', 'variantId']);
    assert.equal(playback.body.variantId, 'new-variant');
    const full = (await request(`/api/sessions/${id}`)).body;
    assert.equal(full.entries[0].variants[0].playbacks.length, 0);
    assert.equal(full.entries[0].variants[1].playbacks.length, 1);
    assert.equal(full.entries[0].canonicalVariantId, 'legacy-0');
    const exported = await fetch(`http://127.0.0.1:${server.address().port}/api/sessions/${id}/export`);
    assert.deepEqual(JSON.parse(await exported.text()), full);
    assert.equal((await readFile(dataPath('sessions', id), 'utf8')).includes('legacy-0'), true);
    const largeId = 'large-session-fixture';
    const largeSession = { id: largeId, createdAt: new Date().toISOString(),
      config: { personaId: duplicate.body.id, scenarioId: scenario.body.id,
        persona: duplicate.body, scenario: scenario.body },
      entries: Array.from({ length: 400 }, (_, index) => ({
        event: { index, payload: 'x'.repeat(5000) }, status: 'pending', variants: [],
      })) };
    const originalLarge = JSON.stringify(largeSession);
    await writeFile(dataPath('sessions', largeId), originalLarge);
    const largeBootstrap = await request('/api/bootstrap');
    assert.deepEqual(largeBootstrap.body.sessions.find(item => item.id === largeId), {
      id: largeId, createdAt: largeSession.createdAt,
      config: { personaId: duplicate.body.id, scenarioId: scenario.body.id,
        personaName: 'Official Copy', scenarioName: 'Round' }, eventCount: 400,
    });
    assert.equal(await readFile(dataPath('sessions', largeId), 'utf8'), originalLarge);
    assert.equal((await readJson(dataPath('sessions', largeId, '.summary.json'))).summary.eventCount, 400);
  } finally {
    await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
    await rm(root, { recursive: true, force: true });
  }
});
