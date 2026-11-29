import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { test } from 'node:test';
import { mockApiPlugin } from './mock-api-plugin.ts';
import { devMockApiPlugin } from './dev-mock-api.ts';

test('player edits preserve game associations and speech fields survive game mutations', async (context) => {
  let middleware;
  mockApiPlugin().configureServer({ middlewares: { use(handler) { middleware = handler; } } });
  const server = createServer((request, response) => middleware(request, response, () => {
    response.writeHead(404).end();
  }));
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  context.after(() => new Promise((resolve) => server.close(resolve)));
  const base = `http://127.0.0.1:${server.address().port}`;
  const send = async (path, method = 'GET', body) => {
    const response = await fetch(`${base}${path}`, {
      method,
      headers: { 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    return { status: response.status, ...await response.json() };
  };

  assert.equal((await send('/api/auth', 'POST', { passcode: 'monikers' })).status, 200);
  const { player } = await send('/api/players', 'POST', {
    name: 'Jaime', spoken_name: 'Jamie', is_regular: false,
  });
  assert.equal(player.spoken_name, 'Jamie');
  const { game } = await send('/api/games', 'POST', {
    scoring_mode: 'card_value',
    teams: [
      { name: 'JJ', spoken_name: 'Team One', player_ids: [player.id, 1] },
      { name: 'The Rooks', spoken_name: null, player_ids: [2, 3] },
    ],
  });
  const gamePlayerId = game.teams[0].players[0].id;
  assert.equal(game.teams[0].spoken_name, 'Team One');
  assert.equal(game.teams[1].spoken_name, null);

  const edited = await send(`/api/players/${player.id}`, 'PATCH', {
    name: 'Jaime R', spoken_name: 'Jamie', is_regular: true,
  });
  assert.equal(edited.player.id, player.id);
  assert.equal(edited.player.is_regular, true);
  const current = (await send('/api/games/active')).game;
  assert.equal(current.teams[0].players[0].id, gamePlayerId);
  assert.equal(current.teams[0].players[0].player_id, player.id);
  assert.equal(current.teams[0].players[0].name, 'Jaime R');
  assert.equal(current.teams[0].players[0].spoken_name, 'Jamie');

  const renamed = await send(`/api/games/${game.id}`, 'PATCH', {
    teams: [{ id: game.teams[0].id, name: 'The Jays', spoken_name: null }],
  });
  assert.equal(renamed.game.teams[0].name, 'The Jays');
  assert.equal(renamed.game.teams[0].spoken_name, null);
  assert.equal(renamed.game.teams[0].players[0].player_id, player.id);
});

for (const [label, plugin, passcode] of [
  ['default mock', mockApiPlugin, 'monikers'],
  ['dev mock', devMockApiPlugin, '1234'],
]) {
  test(`${label} persists distinct colors, rejects conflicts atomically and retains legacy names`, async (context) => {
    let middleware;
    plugin().configureServer({ middlewares: { use(handler) { middleware = handler; } } });
    const server = createServer((request, response) => middleware(request, response, () => {
      response.writeHead(404).end();
    }));
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    context.after(() => new Promise((resolve) => server.close(resolve)));
    const base = `http://127.0.0.1:${server.address().port}`;
    const send = async (path, method = 'GET', body) => {
      const response = await fetch(`${base}${path}`, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
      return { status: response.status, ...await response.json() };
    };

    assert.equal((await send('/api/auth', 'POST', { passcode })).status, 200);
    const legacy = (await send('/api/games', 'POST', {
      teams: [
        { name: 'The Rooks', spoken_name: 'Rookies', player_ids: [1] },
        { name: 'The Jays', spoken_name: null, player_ids: [2] },
      ],
    })).game;
    assert.equal(legacy.teams[0].color, null);
    assert.equal(legacy.teams[0].spoken_name, 'Rookies');

    const create = {
      teams: [
        { color: 'red', player_ids: [1, 3] },
        { color: 'blue', player_ids: [2, 4] },
      ],
    };
    for (const invalid of [
      { ...create, teams: [{ ...create.teams[0] }, { color: 'red', player_ids: [2, 4] }] },
      { ...create, teams: [{ color: 'indigo', player_ids: [1, 3] }, create.teams[1]] },
      { ...create, teams: [{ ...create.teams[0], name: 'Custom' }, create.teams[1]] },
    ]) {
      assert.equal((await send('/api/games', 'POST', invalid)).status, 400);
    }
    assert.equal((await send('/api/games/active')).game.id, legacy.id);

    const { status, game } = await send('/api/games', 'POST', create);
    assert.equal(status, 201);
    assert.deepEqual(game.teams.map(({ color, name, spoken_name }) => [color, name, spoken_name]), [
      ['red', 'Red', null], ['blue', 'Blue', null],
    ]);
    const ids = game.teams.map((team) => team.id);
    const playerIds = game.teams.map((team) => team.players.map((player) => [player.id, player.player_id]));
    assert.deepEqual((await send('/api/games/active')).game.teams.map((team) => team.color), ['red', 'blue']);

    for (const updates of [
      [{ id: ids[0], color: 'blue' }],
      [{ id: ids[0], color: 'indigo' }],
      [{ id: ids[0], name: 'Not Red' }],
      [{ id: ids[0], spoken_name: 'Override' }],
      [{ id: ids[0], color: 'green' }, { id: ids[1], color: 'green' }],
    ]) {
      assert.equal((await send(`/api/games/${game.id}`, 'PATCH', { teams: updates, status: 'completed' })).status, 400);
      const unchanged = (await send('/api/games/active')).game;
      assert.equal(unchanged.id, game.id);
      assert.deepEqual(unchanged.teams.map((team) => team.color), ['red', 'blue']);
    }

    const switched = (await send(`/api/games/${game.id}`, 'PATCH', {
      teams: [{ id: ids[0], color: 'green' }],
    })).game;
    assert.equal(switched.teams[0].name, 'Green');
    assert.equal(switched.teams[0].spoken_name, null);
    assert.deepEqual(switched.teams.map((team) => team.id), ids);
    assert.deepEqual(switched.teams.map((team) => team.players.map((player) => [player.id, player.player_id])), playerIds);
    assert.deepEqual((await send('/api/games/active')).game.teams.map((team) => team.color), ['green', 'blue']);
    const legacyRenamed = (await send(`/api/games/${legacy.id}`, 'PATCH', {
      teams: [{ id: legacy.teams[0].id, name: 'Old Friends', spoken_name: 'Friends' }],
    })).game;
    assert.equal(legacyRenamed.teams[0].name, 'Old Friends');
    assert.equal(legacyRenamed.teams[0].spoken_name, 'Friends');
    assert.equal(legacyRenamed.teams[0].color, null);
    assert.deepEqual(legacyRenamed.teams[0].players.map((player) => player.player_id), [1]);
  });
}
