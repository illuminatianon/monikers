import type { FullGameDto, GamePlayerDto, GameTeamDto, PlayerDto, TeamColor, TurnDto } from './types';

interface RawPlayerRow {
  id: number;
  name: string;
  spoken_name: string | null;
  is_regular: number;
  archived: number;
  created_at: string;
}

interface RawGameRow {
  id: number;
  scoring_mode: 'card_value' | 'one_per_card' | 'casual';
  status: 'active' | 'completed' | 'abandoned';
  current_round: number;
  active_team_index: number;
  tiebreaker_rule: string | null;
  created_at: string;
  completed_at: string | null;
}

interface RawTeamRow {
  id: number;
  team_index: number;
  name: string;
  color: TeamColor | null;
  spoken_name: string | null;
  next_player_pos: number;
}

interface RawGamePlayerRow {
  id: number;
  team_id: number;
  player_id: number;
  turn_order: number;
  name: string;
  spoken_name: string | null;
}

interface RawTurnRow {
  id: number;
  game_id: number;
  round_number: number;
  team_id: number;
  player_id: number;
  points_scored: number;
  ended_round: number;
  created_at: string;
}

export function mapPlayerRow(row: RawPlayerRow): PlayerDto {
  return {
    id: Number(row.id),
    name: String(row.name),
    spoken_name: row.spoken_name,
    is_regular: Boolean(row.is_regular),
    archived: Boolean(row.archived),
    created_at: String(row.created_at),
  };
}

export async function fetchFullGame(db: D1Database, gameId: number): Promise<FullGameDto | null> {
  const game = await db
    .prepare(
      `SELECT id, scoring_mode, status, current_round, active_team_index, tiebreaker_rule, created_at, completed_at
       FROM games
       WHERE id = ?1
       LIMIT 1`,
    )
    .bind(gameId)
    .first<RawGameRow>();

  if (!game) return null;

  const [teamResult, playerResult, turnResult] = await Promise.all([
    db
      .prepare(
        `SELECT id, team_index, name, spoken_name, color, next_player_pos
         FROM game_teams
         WHERE game_id = ?1
         ORDER BY team_index ASC`,
      )
      .bind(gameId)
      .all<RawTeamRow>(),
    db
      .prepare(
        `SELECT gp.id, gp.team_id, gp.player_id, gp.turn_order, p.name, p.spoken_name
         FROM game_players gp
         JOIN players p ON p.id = gp.player_id
         WHERE gp.game_id = ?1
         ORDER BY gp.turn_order ASC, gp.id ASC`,
      )
      .bind(gameId)
      .all<RawGamePlayerRow>(),
    db
      .prepare(
        `SELECT id, game_id, round_number, team_id, player_id, points_scored, ended_round, created_at
         FROM turns
         WHERE game_id = ?1
         ORDER BY id ASC`,
      )
      .bind(gameId)
      .all<RawTurnRow>(),
  ]);

  const turns: TurnDto[] = (turnResult.results ?? []).map((row) => ({
    id: Number(row.id),
    game_id: Number(row.game_id),
    round_number: Number(row.round_number),
    team_id: Number(row.team_id),
    player_id: Number(row.player_id),
    points_scored: Number(row.points_scored),
    ended_round: Boolean(row.ended_round),
    created_at: String(row.created_at),
  }));

  const teams: GameTeamDto[] = (teamResult.results ?? []).map((team) => {
    const teamId = Number(team.id);
    const teamTurns = turns.filter((t) => t.team_id === teamId);
    let score = 0;
    const roundScores: Record<number, number> = {};
    for (const t of teamTurns) {
      score += t.points_scored;
      roundScores[t.round_number] = (roundScores[t.round_number] ?? 0) + t.points_scored;
    }

    const players: GamePlayerDto[] = (playerResult.results ?? [])
      .filter((p) => Number(p.team_id) === teamId)
      .map((p) => ({
        id: Number(p.id),
        player_id: Number(p.player_id),
        name: String(p.name),
        spoken_name: p.spoken_name,
        turn_order: Number(p.turn_order),
      }));

    return {
      id: teamId,
      team_index: Number(team.team_index),
      name: String(team.name),
      color: team.color,
      spoken_name: team.spoken_name,
      next_player_pos: Number(team.next_player_pos),
      score,
      round_scores: roundScores,
      players,
    };
  });

  return {
    id: Number(game.id),
    scoring_mode: game.scoring_mode,
    status: game.status,
    current_round: Number(game.current_round),
    active_team_index: Number(game.active_team_index),
    tiebreaker_rule: game.tiebreaker_rule ? String(game.tiebreaker_rule) : null,
    created_at: String(game.created_at),
    completed_at: game.completed_at ? String(game.completed_at) : null,
    teams,
    turns,
  };
}
