import {
  getCurrentAndNextClueGivers,
  getRoundInfo,
  resolveSpokenPlayerName,
  resolveSpokenTeamName,
  type FullGame,
  type GameTeam,
  type Turn,
} from '../types/game.ts';

export type Scores = Record<string, number>;

type EventBase = { description: string; scores: Scores };

export type AnnouncerEvent =
  | (EventBase & { type: 'game_started'; context: string })
  | (EventBase & { type: 'round_started'; round: number; roundName: string; nextPlayer?: string })
  | (EventBase & {
      type: 'turn_completed';
      round: number;
      team: string;
      player: string;
      points: number;
      nextPlayer?: string;
    })
  | (EventBase & { type: 'round_completed'; round: number; roundName: string })
  | (EventBase & { type: 'game_completed'; winner?: string });

function scoresFor(game: FullGame): Scores {
  return Object.fromEntries(game.teams.map((team) => [resolveSpokenTeamName(team), team.score]));
}

function leadingTeam(game: FullGame): GameTeam | null {
  const highest = Math.max(...game.teams.map((team) => team.score));
  const leaders = game.teams.filter((team) => team.score === highest);
  return leaders.length === 1 ? leaders[0] : null;
}

export function buildGameStartedEvent(game: FullGame): Extract<AnnouncerEvent, { type: 'game_started' }> {
  const teams = game.teams.map((team) =>
    `${resolveSpokenTeamName(team)} (${team.players.map(resolveSpokenPlayerName).join(', ')})`,
  );
  const roster = teams.join(' and ');
  return {
    type: 'game_started',
    context: `Teams: ${roster}. Event data supplies authoritative game facts; do not invent rules, cards, scores, or turn order.`,
    description: `Introduce the two teams: ${roster}.`,
    scores: scoresFor(game),
  };
}

export function buildRoundStartedEvent(game: FullGame): Extract<AnnouncerEvent, { type: 'round_started' }> {
  const round = game.current_round;
  const roundName = getRoundInfo(round, game.tiebreaker_rule).title;
  const { currentPlayer, activeTeam } = getCurrentAndNextClueGivers(game);
  const nextPlayer = currentPlayer ? resolveSpokenPlayerName(currentPlayer) : undefined;
  return {
    type: 'round_started',
    round,
    roundName,
    description: `Round ${round} begins: ${roundName}.${nextPlayer ? ` ${nextPlayer} of ${resolveSpokenTeamName(activeTeam)} starts.` : ''}`,
    ...(nextPlayer ? { nextPlayer } : {}),
    scores: scoresFor(game),
  };
}

export function buildTurnCompletedEvent(game: FullGame, turn: Turn): Extract<AnnouncerEvent, { type: 'turn_completed' }> {
  const team = game.teams.find((entry) => entry.id === turn.team_id);
  const player = team?.players.find((entry) => entry.player_id === turn.player_id);
  if (!team || !player) throw new Error(`Turn ${turn.id} has no matching team and player`);

  const teamName = resolveSpokenTeamName(team);
  const playerName = resolveSpokenPlayerName(player);
  const currentPlayer = !turn.ended_round && game.status === 'active' && game.current_round === turn.round_number
    ? getCurrentAndNextClueGivers(game).currentPlayer
    : null;
  const nextPlayer = currentPlayer ? resolveSpokenPlayerName(currentPlayer) : undefined;
  return {
    type: 'turn_completed',
    round: turn.round_number,
    team: teamName,
    player: playerName,
    points: turn.points_scored,
    description: `${playerName} scores ${turn.points_scored} points.${nextPlayer ? ` ${nextPlayer} is next.` : ''}`,
    ...(nextPlayer ? { nextPlayer } : {}),
    scores: scoresFor(game),
  };
}

export function buildRoundCompletedEvent(game: FullGame, round: number): Extract<AnnouncerEvent, { type: 'round_completed' }> {
  const roundName = getRoundInfo(round, game.tiebreaker_rule).title;
  const leader = leadingTeam(game);
  return {
    type: 'round_completed',
    round,
    roundName,
    description: `Round ${round} is complete. ${leader ? `${resolveSpokenTeamName(leader)} leads with ${leader.score} points.` : 'The game is tied.'}`,
    scores: scoresFor(game),
  };
}

export function buildGameCompletedEvent(game: FullGame): Extract<AnnouncerEvent, { type: 'game_completed' }> {
  const leader = leadingTeam(game);
  return {
    type: 'game_completed',
    description: leader
      ? `The game is complete. ${resolveSpokenTeamName(leader)} wins with ${leader.score} points.`
      : 'The game is complete in a tie.',
    ...(leader ? { winner: resolveSpokenTeamName(leader) } : {}),
    scores: scoresFor(game),
  };
}
