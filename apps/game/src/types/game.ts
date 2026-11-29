export type ScoringMode = 'card_value' | 'one_per_card' | 'casual';
export type GameStatus = 'active' | 'completed' | 'abandoned';

export interface Player {
  id: number;
  name: string;
  spoken_name: string | null;
  is_regular: boolean;
  archived: boolean;
  created_at: string;
}

export interface GamePlayer {
  id: number;
  player_id: number;
  name: string;
  spoken_name: string | null;
  turn_order: number;
}

export interface GameTeam {
  id: number;
  team_index: number;
  name: string;
  spoken_name: string | null;
  next_player_pos: number;
  score: number;
  round_scores: Record<number, number>;
  players: GamePlayer[];
}
type SpokenName = { name: string; spoken_name?: string | null };

export function resolveSpokenPlayerName(player: SpokenName): string {
  return player.spoken_name?.trim() || player.name;
}

export function resolveSpokenTeamName(team: SpokenName): string {
  return team.spoken_name?.trim() || team.name;
}

export interface Turn {
  id: number;
  game_id: number;
  round_number: number;
  team_id: number;
  player_id: number;
  points_scored: number;
  ended_round: boolean;
  created_at: string;
}

export interface FullGame {
  id: number;
  scoring_mode: ScoringMode;
  status: GameStatus;
  current_round: number;
  active_team_index: number;
  tiebreaker_rule: string | null;
  created_at: string;
  completed_at: string | null;
  teams: GameTeam[];
  turns: Turn[];
}

export interface RoundInfo {
  number: number;
  title: string;
  rule: string;
}

export const STANDARD_ROUNDS: Record<number, RoundInfo> = {
  1: {
    number: 1,
    title: 'Anything Goes',
    rule: 'Any words, sounds, or gestures (except the name itself).',
  },
  2: {
    number: 2,
    title: 'One Word',
    rule: 'One spoken word only. No sounds or gestures.',
  },
  3: {
    number: 3,
    title: 'Charades',
    rule: 'Acting and gestures only. No words or sounds.',
  },
};

export const TIEBREAKER_RULES: string[] = [
  'Charades under a bedsheet',
  'Hands only (no standing/body)',
  'Only sound effects (no words, no gestures)',
  'One pose / frozen statue',
  'Acting with eyes closed',
  "Puppeteer (move a teammate's body)",
];

export function getRoundInfo(roundNumber: number, tiebreakerRule: string | null): RoundInfo {
  if (STANDARD_ROUNDS[roundNumber]) {
    return STANDARD_ROUNDS[roundNumber];
  }
  return {
    number: roundNumber,
    title: 'Tiebreaker',
    rule: tiebreakerRule || 'Roll a sudden-death tiebreaker rule.',
  };
}

export interface CardCountAdvice {
  deal: number;
  keep: number;
  totalLabel: string;
}

export function getCardCountAdvice(playerCount: number): CardCountAdvice | null {
  if (playerCount < 4) return null;
  if (playerCount === 4) return { deal: 12, keep: 10, totalLabel: '40 cards' };
  if (playerCount === 5) return { deal: 10, keep: 8, totalLabel: '40 cards' };
  if (playerCount === 6) return { deal: 10, keep: 7, totalLabel: '42 cards' };
  if (playerCount === 7) return { deal: 9, keep: 6, totalLabel: '42 cards' };
  if (playerCount <= 9) return { deal: 8, keep: 5, totalLabel: `${playerCount * 5} cards` };
  return { deal: 7, keep: 4, totalLabel: `${playerCount * 4} cards` };
}

export function buildTeamInitials(players: Array<{ name: string }>, fallback: string): string {
  if (players.length === 0) return fallback;
  const initials = players
    .map((p) => p.name.trim().charAt(0).toUpperCase())
    .filter(Boolean)
    .join('');
  return initials || fallback;
}

export function getCurrentAndNextClueGivers(game: FullGame) {
  const activeTeam =
    game.teams.find((t) => t.team_index === game.active_team_index) ?? game.teams[0];
  const nextTeam =
    game.teams.find((t) => t.team_index !== activeTeam.team_index) ?? game.teams[1] ?? activeTeam;

  const currentPlayer =
    activeTeam.players.length > 0
      ? activeTeam.players[activeTeam.next_player_pos % activeTeam.players.length]
      : null;

  const onDeckPlayer =
    nextTeam.players.length > 0
      ? nextTeam.players[nextTeam.next_player_pos % nextTeam.players.length]
      : null;

  return {
    activeTeam,
    currentPlayer,
    onDeckTeam: nextTeam,
    onDeckPlayer,
  };
}

export interface RoundBreakdownRow {
  round: number;
  title: string;
  scores: [number, number];
}

export function computeRoundBreakdown(game: FullGame): RoundBreakdownRow[] {
  const maxTurnRound = game.turns.reduce((max, t) => Math.max(max, t.round_number), 1);
  const maxRound = Math.max(3, maxTurnRound, game.current_round);
  const team0 = game.teams.find((t) => t.team_index === 0);
  const team1 = game.teams.find((t) => t.team_index === 1);

  const rows: RoundBreakdownRow[] = [];
  for (let r = 1; r <= maxRound; r++) {
    // Only include Round 4+ if at least one turn was played in it or tiebreaker was active
    if (r >= 4 && !game.turns.some((t) => t.round_number === r)) continue;
    const info = getRoundInfo(r, game.tiebreaker_rule);
    rows.push({
      round: r,
      title: info.title,
      scores: [team0?.round_scores[r] ?? 0, team1?.round_scores[r] ?? 0],
    });
  }
  return rows;
}

