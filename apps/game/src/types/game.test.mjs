import assert from 'node:assert/strict';
import { test } from 'node:test';
import { resolveSpokenPlayerName, resolveSpokenTeamName } from './game.ts';

test('player speech uses the pronunciation override without changing the display name', () => {
  const player = { name: 'Jaime', spoken_name: ' Jamie ' };
  assert.equal(resolveSpokenPlayerName(player), 'Jamie');
  assert.equal(player.name, 'Jaime');
  assert.equal(resolveSpokenPlayerName({ name: 'Jaime', spoken_name: null }), 'Jaime');
  assert.equal(resolveSpokenPlayerName({ name: 'Jaime', spoken_name: '   ' }), 'Jaime');
});

test('team speech respects generated defaults, explicit overrides and custom names', () => {
  assert.equal(resolveSpokenTeamName({ name: 'JM', spoken_name: 'Team One' }), 'Team One');
  assert.equal(resolveSpokenTeamName({ name: 'DP', spoken_name: 'Team Two' }), 'Team Two');
  assert.equal(resolveSpokenTeamName({ name: 'The Rooks', spoken_name: null }), 'The Rooks');
  assert.equal(resolveSpokenTeamName({ name: 'The Rooks', spoken_name: 'Rooks' }), 'Rooks');
});
