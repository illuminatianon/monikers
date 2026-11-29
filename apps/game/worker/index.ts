import {
  buildSessionCookie,
  createSessionToken,
  isAuthenticated,
  verifyPasscode,
} from './auth';
import { fetchFullGame, mapPlayerRow } from './db';
import type { Env, TeamColor } from './types';

const VALID_SCORING_MODES = new Set(['card_value', 'one_per_card', 'casual']);
const VALID_STATUSES = new Set(['active', 'completed', 'abandoned']);
const TEAM_COLORS: readonly string[] = ['red', 'orange', 'yellow', 'green', 'teal', 'blue', 'purple', 'pink'];

function isTeamColor(value: unknown): value is TeamColor {
  return typeof value === 'string' && TEAM_COLORS.includes(value);
}

function colorName(color: TeamColor): string {
  return color[0].toUpperCase() + color.slice(1);
}

function normalizeSpokenName(value: string | null | undefined): string | null {
  return value?.trim() || null;
}

function invalidSpokenName(value: unknown): boolean {
  return value !== undefined && value !== null && (typeof value !== 'string' || value.trim().length > 80);
}

function json(data: unknown, status = 200, headers?: HeadersInit): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      ...(headers ?? {}),
    },
  });
}

async function readJson<T>(request: Request): Promise<T> {
  try {
    return (await request.json()) as T;
  } catch {
    return {} as T;
  }
}

async function handleAuth(request: Request, env: Env): Promise<Response> {
  if (request.method === 'GET') {
    try {
      const authed = await isAuthenticated(request, env);
      return json({ authenticated: authed }, authed ? 200 : 401);
    } catch (err) {
      console.error('GET /api/auth error:', err);
      return json({ error: 'Server authentication configuration error' }, 500);
    }
  }

  if (request.method === 'POST') {
    try {
      const body = await readJson<{ passcode?: string }>(request);
      const passcode = typeof body.passcode === 'string' ? body.passcode.trim() : '';
      if (!passcode) {
        return json({ error: 'Passcode is required' }, 400);
      }

      const valid = await verifyPasscode(passcode, env.APP_PASSCODE);
      if (!valid) {
        return json({ error: 'Incorrect passcode' }, 401);
      }

      const token = await createSessionToken(env.COOKIE_SECRET);
      const cookie = buildSessionCookie(request, token);
      return json({ authenticated: true }, 200, { 'Set-Cookie': cookie });
    } catch (err) {
      console.error('POST /api/auth error:', err);
      return json({ error: 'Failed to verify passcode' }, 500);
    }
  }

  return json({ error: 'Method not allowed' }, 405, { Allow: 'GET, POST' });
}

async function handlePlayers(request: Request, env: Env): Promise<Response> {
  if (request.method === 'GET') {
    const result = await env.DB.prepare(
      `SELECT id, name, spoken_name, is_regular, archived, created_at
       FROM players
       WHERE archived = 0
       ORDER BY is_regular DESC, LOWER(name) ASC, name ASC`,
    ).all<{
      id: number;
      name: string;
      spoken_name: string | null;
      is_regular: number;
      archived: number;
      created_at: string;
    }>();

    const players = (result.results ?? []).map(mapPlayerRow);
    return json({ players });
  }

  if (request.method === 'POST') {
    const body = await readJson<{ name?: string; spoken_name?: string | null; is_regular?: boolean }>(request);
    const name = typeof body.name === 'string' ? body.name.trim() : '';
    const isRegular = body.is_regular ? 1 : 0;

    if (!name) return json({ error: 'Player name is required' }, 400);
    if (name.length > 40) return json({ error: 'Player name must be 40 characters or fewer' }, 400);
    if (invalidSpokenName(body.spoken_name)) {
      return json({ error: 'Spoken name must be 80 characters or fewer' }, 400);
    }
    const spokenName = normalizeSpokenName(body.spoken_name);

    const existing = await env.DB.prepare(
      `SELECT id, name, spoken_name, is_regular, archived, created_at
       FROM players
       WHERE LOWER(name) = LOWER(?1)
       LIMIT 1`,
    )
      .bind(name)
      .first<{
        id: number;
        name: string;
        spoken_name: string | null;
        is_regular: number;
        archived: number;
        created_at: string;
      }>();

    if (existing) {
      if (existing.archived) {
        const restored = await env.DB.prepare(
          `UPDATE players
           SET name = ?1, spoken_name = ?2, is_regular = ?3, archived = 0
           WHERE id = ?4
           RETURNING id, name, spoken_name, is_regular, archived, created_at`,
        )
          .bind(name, spokenName, isRegular, existing.id)
          .first<{
            id: number;
            name: string;
            is_regular: number;
            spoken_name: string | null;
            archived: number;
            created_at: string;
          }>();
        return json({ player: restored ? mapPlayerRow(restored) : mapPlayerRow(existing) }, 201);
      }
      return json({ error: `"${existing.name}" is already on the roster` }, 409);
    }

    const inserted = await env.DB.prepare(
      `INSERT INTO players (name, spoken_name, is_regular)
       VALUES (?1, ?2, ?3)
       RETURNING id, name, spoken_name, is_regular, archived, created_at`,
    )
      .bind(name, spokenName, isRegular)
      .first<{
        id: number;
        name: string;
        is_regular: number;
        spoken_name: string | null;
        archived: number;
        created_at: string;
      }>();

    if (!inserted) {
      return json({ error: 'Failed to create player' }, 500);
    }
    return json({ player: mapPlayerRow(inserted) }, 201);
  }

  return json({ error: 'Method not allowed' }, 405, { Allow: 'GET, POST' });
}

async function handlePlayerById(request: Request, env: Env, playerId: number): Promise<Response> {
  if (request.method !== 'PATCH') {
    return json({ error: 'Method not allowed' }, 405, { Allow: 'PATCH' });
  }

  const existing = await env.DB.prepare(
    `SELECT id, name, spoken_name, is_regular, archived, created_at
     FROM players
     WHERE id = ?1
     LIMIT 1`,
  )
    .bind(playerId)
    .first<{
      id: number;
      name: string;
      spoken_name: string | null;
      is_regular: number;
      archived: number;
      created_at: string;
    }>();

  if (!existing) {
    return json({ error: 'Player not found' }, 404);
  }

  const body = await readJson<{ name?: string; spoken_name?: string | null; is_regular?: boolean; archived?: boolean }>(request);
  const nextName = typeof body.name === 'string' ? body.name.trim() : existing.name;
  if (!nextName) return json({ error: 'Player name cannot be empty' }, 400);
  if (nextName.length > 40) return json({ error: 'Player name must be 40 characters or fewer' }, 400);
  if (invalidSpokenName(body.spoken_name)) {
    return json({ error: 'Spoken name must be 80 characters or fewer' }, 400);
  }
  const nextSpokenName = body.spoken_name === undefined
    ? existing.spoken_name
    : normalizeSpokenName(body.spoken_name);
  const nextIsRegular =
    typeof body.is_regular === 'boolean' ? (body.is_regular ? 1 : 0) : existing.is_regular;
  const nextArchived =
    typeof body.archived === 'boolean' ? (body.archived ? 1 : 0) : existing.archived;

  try {
    const updated = await env.DB.prepare(
      `UPDATE players
       SET name = ?1, spoken_name = ?2, is_regular = ?3, archived = ?4
       WHERE id = ?5
       RETURNING id, name, spoken_name, is_regular, archived, created_at`,
    )
      .bind(nextName, nextSpokenName, nextIsRegular, nextArchived, playerId)
      .first<{
        id: number;
        name: string;
        spoken_name: string | null;
        is_regular: number;
        archived: number;
        created_at: string;
      }>();

    return json({ player: updated ? mapPlayerRow(updated) : mapPlayerRow(existing) });
  } catch (err) {
    const msg = err instanceof Error ? err.message : '';
    if (msg.includes('UNIQUE')) {
      return json({ error: 'A player with that name already exists' }, 409);
    }
    throw err;
  }
}

async function handleActiveGame(request: Request, env: Env): Promise<Response> {
  if (request.method !== 'GET') {
    return json({ error: 'Method not allowed' }, 405, { Allow: 'GET' });
  }

  const row = await env.DB.prepare(
    `SELECT id
     FROM games
     WHERE status = 'active'
     ORDER BY created_at DESC, id DESC
     LIMIT 1`,
  ).first<{ id: number }>();

  if (!row) {
    return json({ game: null });
  }

  const game = await fetchFullGame(env.DB, Number(row.id));
  return json({ game });
}

async function handleCreateGame(request: Request, env: Env): Promise<Response> {
  if (request.method !== 'POST') {
    return json({ error: 'Method not allowed' }, 405, { Allow: 'POST' });
  }

  const body = await readJson<{
    scoring_mode?: string;
    teams?: Array<{ color?: TeamColor; name?: string; spoken_name?: string | null; player_ids: number[] }>;
  }>(request);

  const scoringMode =
    body.scoring_mode && VALID_SCORING_MODES.has(body.scoring_mode)
      ? body.scoring_mode
      : 'card_value';

  if (!Array.isArray(body.teams) || body.teams.length !== 2) {
    return json({ error: 'Exactly two teams are required' }, 400);
  }

  const colors = new Set<TeamColor>();
  const seenPlayers = new Set<number>();
  for (let i = 0; i < 2; i++) {
    const team = body.teams[i];
    if (!team || !Array.isArray(team.player_ids) || team.player_ids.length < 1) {
      return json({ error: `Team ${i + 1} must have at least 1 player` }, 400);
    }
    if (team.color !== undefined) {
      if (!isTeamColor(team.color)) return json({ error: 'Invalid team color' }, 400);
      if (colors.has(team.color)) return json({ error: 'Teams must have distinct colors' }, 400);
      colors.add(team.color);
      if ((team.name !== undefined && team.name !== colorName(team.color)) || team.spoken_name != null) {
        return json({ error: 'Color teams cannot override their names' }, 400);
      }
    }
    if (invalidSpokenName(team.spoken_name)) {
      return json({ error: 'Spoken name must be 80 characters or fewer' }, 400);
    }
    for (const pid of team.player_ids) {
      const id = Number(pid);
      if (!Number.isInteger(id) || id <= 0) {
        return json({ error: 'Invalid player ID in team roster' }, 400);
      }
      if (seenPlayers.has(id)) {
        return json({ error: 'A player cannot be on both teams' }, 400);
      }
      seenPlayers.add(id);
    }
  }

  // Mark any prior active games as abandoned
  await env.DB.prepare(`UPDATE games SET status = 'abandoned' WHERE status = 'active'`).run();

  const createdGame = await env.DB.prepare(
    `INSERT INTO games (scoring_mode, status, current_round, active_team_index)
     VALUES (?1, 'active', 1, 0)
     RETURNING id`,
  )
    .bind(scoringMode)
    .first<{ id: number }>();

  if (!createdGame) {
    return json({ error: 'Failed to create game' }, 500);
  }
  const gameId = Number(createdGame.id);

  const playerInsertStmts: D1PreparedStatement[] = [];
  for (let teamIndex = 0; teamIndex < 2; teamIndex++) {
    const team = body.teams[teamIndex];
    const teamName = team.color ? colorName(team.color) : (team.name || `Team ${teamIndex + 1}`).trim() || `Team ${teamIndex + 1}`;
    const insertedTeam = await env.DB.prepare(
      `INSERT INTO game_teams (game_id, team_index, name, spoken_name, color, next_player_pos)
       VALUES (?1, ?2, ?3, ?4, ?5, 0)
       RETURNING id`,
    )
      .bind(gameId, teamIndex, teamName, team.color ? null : normalizeSpokenName(team.spoken_name), team.color ?? null)
      .first<{ id: number }>();

    if (!insertedTeam) {
      return json({ error: 'Failed to create team' }, 500);
    }
    const teamId = Number(insertedTeam.id);

    for (let order = 0; order < team.player_ids.length; order++) {
      playerInsertStmts.push(
        env.DB.prepare(
          `INSERT INTO game_players (game_id, team_id, player_id, turn_order)
           VALUES (?1, ?2, ?3, ?4)`,
        ).bind(gameId, teamId, team.player_ids[order], order),
      );
    }
  }

  if (playerInsertStmts.length > 0) {
    await env.DB.batch(playerInsertStmts);
  }

  const fullGame = await fetchFullGame(env.DB, gameId);
  return json({ game: fullGame }, 201);
}

async function handlePatchGame(request: Request, env: Env, gameId: number): Promise<Response> {
  if (request.method !== 'PATCH') {
    return json({ error: 'Method not allowed' }, 405, { Allow: 'PATCH' });
  }

  const existing = await env.DB.prepare(
    `SELECT id, status, tiebreaker_rule, completed_at
     FROM games
     WHERE id = ?1
     LIMIT 1`,
  )
    .bind(gameId)
    .first<{
      id: number;
      status: string;
      tiebreaker_rule: string | null;
      completed_at: string | null;
    }>();

  if (!existing) {
    return json({ error: 'Game not found' }, 404);
  }

  const body = await readJson<{
    status?: string;
    tiebreaker_rule?: string | null;
    teams?: Array<{ id: number; color?: TeamColor; name?: string; spoken_name?: string | null }>;
  }>(request);

  let nextStatus = existing.status;
  let nextCompletedAt = existing.completed_at;

  if (typeof body.status === 'string') {
    if (!VALID_STATUSES.has(body.status)) {
      return json({ error: 'Invalid game status' }, 400);
    }
    nextStatus = body.status;
    if (nextStatus === 'completed' && !nextCompletedAt) {
      nextCompletedAt = new Date().toISOString();
    } else if (nextStatus === 'active') {
      nextCompletedAt = null;
    }
  }

  const nextTiebreaker =
    body.tiebreaker_rule !== undefined
      ? body.tiebreaker_rule
        ? body.tiebreaker_rule.trim()
        : null
      : existing.tiebreaker_rule;

  const stmts: D1PreparedStatement[] = [
    env.DB.prepare(
      `UPDATE games
       SET status = ?1, tiebreaker_rule = ?2, completed_at = ?3
       WHERE id = ?4`,
    ).bind(nextStatus, nextTiebreaker, nextCompletedAt, gameId),
  ];

  if (Array.isArray(body.teams)) {
    const teamRows = await env.DB.prepare(
      `SELECT id, color FROM game_teams WHERE game_id = ?1`,
    ).bind(gameId).all<{ id: number; color: TeamColor | null }>();
    const currentColors = new Map((teamRows.results ?? []).map((row) => [Number(row.id), row.color]));
    const nextColors = new Map(currentColors);
    const updates = new Set<number>();
    for (const teamUpdate of body.teams) {
      if (!teamUpdate || !Number.isInteger(teamUpdate.id) || !currentColors.has(teamUpdate.id) || updates.has(teamUpdate.id)) {
        return json({ error: 'Invalid team ID' }, 400);
      }
      updates.add(teamUpdate.id);
      if (teamUpdate.color !== undefined) {
        if (!isTeamColor(teamUpdate.color)) return json({ error: 'Invalid team color' }, 400);
        nextColors.set(teamUpdate.id, teamUpdate.color);
      }
      const color = nextColors.get(teamUpdate.id);
      if (color && ((teamUpdate.name !== undefined && teamUpdate.name !== colorName(color)) || teamUpdate.spoken_name != null)) {
        return json({ error: 'Color teams cannot override their names' }, 400);
      }
      if (invalidSpokenName(teamUpdate.spoken_name)) {
        return json({ error: 'Spoken name must be 80 characters or fewer' }, 400);
      }
    }
    const colors = [...nextColors.values()].filter((color) => color !== null);
    if (new Set(colors).size !== colors.length) {
      return json({ error: 'Teams must have distinct colors' }, 400);
    }
    for (const teamUpdate of body.teams) {
      if (teamUpdate.color !== undefined) {
        stmts.push(env.DB.prepare(
          `UPDATE game_teams SET color = ?1, name = ?2, spoken_name = NULL WHERE id = ?3 AND game_id = ?4`,
        ).bind(teamUpdate.color, colorName(teamUpdate.color), teamUpdate.id, gameId));
      } else if (nextColors.get(teamUpdate.id) === null) {
        const name = typeof teamUpdate.name === 'string' ? teamUpdate.name.trim() : '';
        if (name || teamUpdate.spoken_name !== undefined) {
          stmts.push(env.DB.prepare(
            `UPDATE game_teams
             SET name = COALESCE(?1, name),
                 spoken_name = CASE WHEN ?2 THEN ?3 ELSE spoken_name END
             WHERE id = ?4 AND game_id = ?5`,
          ).bind(name || null, teamUpdate.spoken_name !== undefined ? 1 : 0,
            normalizeSpokenName(teamUpdate.spoken_name), teamUpdate.id, gameId));
        }
      }
    }
  }

  await env.DB.batch(stmts);
  const fullGame = await fetchFullGame(env.DB, gameId);
  return json({ game: fullGame });
}

async function handleLogTurn(request: Request, env: Env, gameId: number): Promise<Response> {
  if (request.method !== 'POST') {
    return json({ error: 'Method not allowed' }, 405, { Allow: 'POST' });
  }

  const game = await fetchFullGame(env.DB, gameId);
  if (!game) return json({ error: 'Game not found' }, 404);
  if (game.status !== 'active') return json({ error: 'Game is no longer active' }, 409);

  const body = await readJson<{
    round_number?: number;
    team_id?: number;
    player_id?: number;
    points_scored?: number;
    ended_round?: boolean;
  }>(request);

  const roundNumber = Number(body.round_number ?? game.current_round);
  const teamId = Number(body.team_id);
  const playerId = Number(body.player_id);
  const pointsScored = Math.max(0, Math.floor(Number(body.points_scored ?? 0)));
  const endedRound = Boolean(body.ended_round);

  if (!Number.isInteger(roundNumber) || roundNumber < 1) {
    return json({ error: 'Invalid round_number' }, 400);
  }
  if (!Number.isInteger(pointsScored) || pointsScored < 0 || pointsScored > 500) {
    return json({ error: 'Invalid points_scored' }, 400);
  }

  const team = game.teams.find((t) => t.id === teamId);
  if (!team) return json({ error: 'Team does not belong to this game' }, 400);

  const playerInTeam = team.players.find((p) => p.player_id === playerId);
  if (!playerInTeam) return json({ error: 'Player does not belong to this team' }, 400);

  const teamCount = Math.max(1, team.players.length);
  const nextPos = (team.next_player_pos + 1) % teamCount;

  let nextRound = game.current_round;
  let nextActiveTeamIndex = team.team_index === 0 ? 1 : 0;
  let nextStatus: 'active' | 'completed' = 'active';
  let completedAt: string | null = null;

  if (endedRound) {
    const team0 = game.teams.find((t) => t.team_index === 0)!;
    const team1 = game.teams.find((t) => t.team_index === 1)!;
    const score0 = team0.score + (team.team_index === 0 ? pointsScored : 0);
    const score1 = team1.score + (team.team_index === 1 ? pointsScored : 0);

    if (roundNumber >= 3) {
      if (score0 !== score1) {
        nextStatus = 'completed';
        completedAt = new Date().toISOString();
      } else {
        nextRound = roundNumber + 1;
        nextActiveTeamIndex = team.team_index === 0 ? 1 : 0;
      }
    } else {
      nextRound = roundNumber + 1;
      if (score0 < score1) {
        nextActiveTeamIndex = 0;
      } else if (score1 < score0) {
        nextActiveTeamIndex = 1;
      } else {
        nextActiveTeamIndex = team.team_index === 0 ? 1 : 0;
      }
    }
  }

  await env.DB.batch([
    env.DB.prepare(
      `INSERT INTO turns (game_id, round_number, team_id, player_id, points_scored, ended_round)
       VALUES (?1, ?2, ?3, ?4, ?5, ?6)`,
    ).bind(gameId, roundNumber, teamId, playerId, pointsScored, endedRound ? 1 : 0),
    env.DB.prepare(
      `UPDATE game_teams
       SET next_player_pos = ?1
       WHERE id = ?2`,
    ).bind(nextPos, team.id),
    env.DB.prepare(
      `UPDATE games
       SET current_round = ?1, active_team_index = ?2, status = ?3, completed_at = ?4
       WHERE id = ?5`,
    ).bind(nextRound, nextActiveTeamIndex, nextStatus, completedAt, gameId),
  ]);

  const updatedGame = await fetchFullGame(env.DB, gameId);
  return json({ game: updatedGame }, 201);
}

async function handleUndoLastTurn(request: Request, env: Env, gameId: number): Promise<Response> {
  if (request.method !== 'DELETE') {
    return json({ error: 'Method not allowed' }, 405, { Allow: 'DELETE' });
  }

  const game = await fetchFullGame(env.DB, gameId);
  if (!game) return json({ error: 'Game not found' }, 404);
  if (game.turns.length === 0) return json({ error: 'No turns to undo' }, 400);

  const lastTurn = game.turns[game.turns.length - 1];
  const team = game.teams.find((t) => t.id === lastTurn.team_id);
  if (!team) return json({ error: 'Turn team reference missing' }, 500);

  const teamCount = Math.max(1, team.players.length);
  const restoredPos = (team.next_player_pos - 1 + teamCount) % teamCount;

  await env.DB.batch([
    env.DB.prepare(`DELETE FROM turns WHERE id = ?1 AND game_id = ?2`).bind(lastTurn.id, gameId),
    env.DB.prepare(`UPDATE game_teams SET next_player_pos = ?1 WHERE id = ?2`).bind(
      restoredPos,
      team.id,
    ),
    env.DB.prepare(
      `UPDATE games
       SET current_round = ?1, active_team_index = ?2, status = 'active', completed_at = NULL
       WHERE id = ?3`,
    ).bind(lastTurn.round_number, team.team_index, gameId),
  ]);

  const updatedGame = await fetchFullGame(env.DB, gameId);
  return json({ game: updatedGame });
}

async function routeApi(request: Request, env: Env, pathname: string): Promise<Response> {
  if (pathname === '/api/auth') {
    return handleAuth(request, env);
  }

  const authed = await isAuthenticated(request, env);
  if (!authed) {
    return json({ error: 'Unauthorized' }, 401);
  }

  if (pathname === '/api/players') {
    return handlePlayers(request, env);
  }

  const playerMatch = pathname.match(/^\/api\/players\/(\d+)$/);
  if (playerMatch) {
    return handlePlayerById(request, env, Number(playerMatch[1]));
  }

  if (pathname === '/api/games/active') {
    return handleActiveGame(request, env);
  }

  if (pathname === '/api/games') {
    return handleCreateGame(request, env);
  }

  const turnLastMatch = pathname.match(/^\/api\/games\/(\d+)\/turns\/last$/);
  if (turnLastMatch) {
    return handleUndoLastTurn(request, env, Number(turnLastMatch[1]));
  }

  const turnsMatch = pathname.match(/^\/api\/games\/(\d+)\/turns$/);
  if (turnsMatch) {
    return handleLogTurn(request, env, Number(turnsMatch[1]));
  }

  const gameMatch = pathname.match(/^\/api\/games\/(\d+)$/);
  if (gameMatch) {
    return handlePatchGame(request, env, Number(gameMatch[1]));
  }

  return json({ error: 'Not found' }, 404);
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);

    if (url.pathname.startsWith('/api/')) {
      try {
        return await routeApi(request, env, url.pathname);
      } catch (err) {
        console.error('Worker API error:', err);
        return json({ error: 'Internal server error' }, 500);
      }
    }

    return env.ASSETS.fetch(request);
  },
} satisfies ExportedHandler<Env>;
