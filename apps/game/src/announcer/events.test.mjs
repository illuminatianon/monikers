import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  buildGameStartedEvent,
  buildRoundStartedEvent,
  buildTurnCompletedEvent,
  buildRoundCompletedEvent,
  buildGameCompletedEvent,
} from './events.ts';

const player = (id, name, spoken_name = null) => ({
  id, player_id: id, name, spoken_name, turn_order: 0,
});

function game() {
  return {
    id: 1,
    scoring_mode: 'one_per_card',
    status: 'active',
    current_round: 1,
    active_team_index: 1,
    tiebreaker_rule: null,
    created_at: '',
    completed_at: null,
    teams: [
      {
        id: 10, team_index: 0, name: 'RCJ', spoken_name: ' Red ', color: null,
        next_player_pos: 0, score: 12, round_scores: { 1: 12 },
        players: [player(1, 'Robin')],
      },
      {
        id: 20, team_index: 1, name: 'SEJ', spoken_name: 'Pink', color: null,
        next_player_pos: 0, score: 6, round_scores: { 1: 6 },
        players: [player(2, 'Jaime', ' Jamie ')],
      },
    ],
    turns: [],
  };
}

const turn = {
  id: 100, game_id: 1, round_number: 1, team_id: 20, player_id: 2,
  points_scored: 6, ended_round: false, created_at: '',
};

function assertResolved(event) {
  const payload = JSON.stringify(event);
  for (const displayName of ['Jaime', 'RCJ', 'SEJ', 'spoken_name', 'spokenPlayer', 'spokenNextPlayer', 'spokenTeams']) {
    assert.equal(payload.includes(displayName), false, `${displayName} must not reach the announcer`);
  }
}

test('all supported announcer events contain speech-ready names, descriptions and score keys', () => {
  const snapshot = game();
  const started = buildGameStartedEvent(snapshot);
  assert.match(started.context, /Red \(Robin\) and Pink \(Jamie\)/);
  assert.match(started.description, /Pink \(Jamie\)/);

  const roundStarted = buildRoundStartedEvent(snapshot);
  assert.equal(roundStarted.nextPlayer, 'Jamie');
  assert.match(roundStarted.description, /Jamie of Pink starts/);

  snapshot.active_team_index = 0;
  const completedTurn = buildTurnCompletedEvent(snapshot, turn);
  assert.equal(completedTurn.player, 'Jamie');
  assert.equal(completedTurn.team, 'Pink');
  assert.equal(completedTurn.nextPlayer, 'Robin');
  assert.match(completedTurn.description, /Jamie scores 6 points. Robin is next/);
  snapshot.active_team_index = 1;
  const precedingTurn = buildTurnCompletedEvent(snapshot, {
    ...turn, id: 99, team_id: 10, player_id: 1, points_scored: 12,
  });
  assert.equal(precedingTurn.nextPlayer, 'Jamie');

  const roundCompleted = buildRoundCompletedEvent(snapshot, 1);
  assert.match(roundCompleted.description, /Red leads/);
  snapshot.status = 'completed';
  const completedGame = buildGameCompletedEvent(snapshot);
  assert.equal(completedGame.winner, 'Red');
  assert.match(completedGame.description, /Red wins/);

  for (const event of [started, roundStarted, completedTurn, precedingTurn, roundCompleted, completedGame]) {
    assert.deepEqual(event.scores, { Red: 12, Pink: 6 });
    assertResolved(event);
  }
  assert.equal(snapshot.teams[1].players[0].name, 'Jaime');
});

test('round-ending turns do not announce a future player; tied games have no winner', () => {
  const snapshot = game();
  snapshot.current_round = 2;
  snapshot.teams[1].score = 12;
  const completedTurn = buildTurnCompletedEvent(snapshot, { ...turn, ended_round: true });
  assert.equal('nextPlayer' in completedTurn, false);
  assert.equal(completedTurn.description.includes(' is next.'), false);
  assert.match(buildRoundCompletedEvent(snapshot, 1).description, /tied/);
  const completedGame = buildGameCompletedEvent(snapshot);
  assert.equal('winner' in completedGame, false);
  assertResolved(completedGame);
});

test('legacy names without overrides remain speech-ready across events', () => {
  const snapshot = game();
  snapshot.teams[0].name = 'The Rooks';
  snapshot.teams[0].spoken_name = null;
  snapshot.teams[1].name = 'The Owls';
  snapshot.teams[1].spoken_name = '  ';
  snapshot.teams[1].players[0].name = 'Ellie';
  snapshot.teams[1].players[0].spoken_name = null;
  assert.deepEqual(buildGameStartedEvent(snapshot).scores, { 'The Rooks': 12, 'The Owls': 6 });
  assert.match(buildTurnCompletedEvent(snapshot, turn).description, /Ellie scores 6 points/);
  assert.equal(buildGameCompletedEvent(snapshot).winner, 'The Rooks');
});
