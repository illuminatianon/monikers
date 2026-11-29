import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { test } from 'node:test';
import { mockApiPlugin } from './mock-api-plugin.ts';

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
