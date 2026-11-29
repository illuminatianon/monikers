export interface Env {
  DB: D1Database;
  ASSETS: Fetcher;
  APP_PASSCODE: string;
  COOKIE_SECRET: string;
}

export interface PlayerDto {
  id: number;
  name: string;
  spoken_name: string | null;
  is_regular: boolean;
  archived: boolean;
  created_at: string;
}

export interface GamePlayerDto {
  id: number;
  player_id: number;
  name: string;
  spoken_name: string | null;
  turn_order: number;
}

export type TeamColor = 'red' | 'orange' | 'yellow' | 'green' | 'teal' | 'blue' | 'purple' | 'pink';

export interface GameTeamDto {
  id: number;
  team_index: number;
  name: string;
  color: TeamColor | null;
  spoken_name: string | null;
  next_player_pos: number;
  score: number;
  round_scores: Record<number, number>;
  players: GamePlayerDto[];
}

export interface TurnDto {
  id: number;
  game_id: number;
  round_number: number;
  team_id: number;
  player_id: number;
  points_scored: number;
  ended_round: boolean;
  created_at: string;
}

export interface FullGameDto {
  id: number;
  scoring_mode: 'card_value' | 'one_per_card' | 'casual';
  status: 'active' | 'completed' | 'abandoned';
  current_round: number;
  active_team_index: number;
  tiebreaker_rule: string | null;
  created_at: string;
  completed_at: string | null;
  teams: GameTeamDto[];
  turns: TurnDto[];
}
