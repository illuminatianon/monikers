import type { IncomingMessage, ServerResponse } from 'node:http';
import type { Plugin } from 'vite';
import type { TeamColor } from '../src/types/game';

const TEAM_COLORS: readonly string[] = ['red', 'orange', 'yellow', 'green', 'teal', 'blue', 'purple', 'pink'];
function isTeamColor(value: unknown): value is TeamColor {
  return typeof value === 'string' && TEAM_COLORS.includes(value);
}
function colorName(color: TeamColor): string {
  return color[0].toUpperCase() + color.slice(1);
}

interface MockPlayer {
  id: number;
  name: string;
  spoken_name: string | null;
  is_regular: boolean;
  archived: boolean;
  created_at: string;
}

interface MockTurn {
  id: number;
  game_id: number;
  round_number: number;
  team_id: number;
  player_id: number;
  points_scored: number;
  ended_round: boolean;
  created_at: string;
}

interface MockGame {
  id: number;
  scoring_mode: 'card_value' | 'one_per_card' | 'casual';
  status: 'active' | 'completed' | 'abandoned';
  current_round: number;
  active_team_index: number;
  tiebreaker_rule: string | null;
  created_at: string;
  completed_at: string | null;
  teams: Array<{
    id: number;
    team_index: number;
    name: string;
    color: TeamColor | null;
    spoken_name: string | null;
    next_player_pos: number;
    players: Array<{ id: number; player_id: number; name: string; spoken_name: string | null; turn_order: number }>;
  }>;
  turns: MockTurn[];
}

function readBody(req: IncomingMessage): Promise<Record<string, unknown>> {
  return new Promise((resolve) => {
    let raw = '';
    req.on('data', (chunk) => {
      raw += chunk;
    });
    req.on('end', () => {
      try {
        resolve(raw ? (JSON.parse(raw) as Record<string, unknown>) : {});
      } catch {
        resolve({});
      }
    });
  });
}

function sendJson(res: ServerResponse, status: number, payload: unknown) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json');
  res.end(JSON.stringify(payload));
}

function hydrateGame(game: MockGame) {
  return {
    ...game,
    teams: game.teams.map((team) => {
      let score = 0;
      const round_scores: Record<number, number> = {};
      for (const t of game.turns) {
        if (t.team_id === team.id) {
          score += t.points_scored;
          round_scores[t.round_number] = (round_scores[t.round_number] ?? 0) + t.points_scored;
        }
      }
      return { ...team, score, round_scores };
    }),
  };
}

export function devMockApiPlugin(): Plugin {
  let authed = false;
  let nextPlayerId = 7;
  let nextGameId = 1;
  let nextTurnId = 1;

  const players: MockPlayer[] = [
    { id: 1, name: 'Jordan', spoken_name: null, is_regular: true, archived: false, created_at: new Date().toISOString() },
    { id: 2, name: 'Maya', spoken_name: null, is_regular: true, archived: false, created_at: new Date().toISOString() },
    { id: 3, name: 'Sam', spoken_name: null, is_regular: true, archived: false, created_at: new Date().toISOString() },
    { id: 4, name: 'Priya', spoken_name: null, is_regular: true, archived: false, created_at: new Date().toISOString() },
    { id: 5, name: 'Devon', spoken_name: null, is_regular: false, archived: false, created_at: new Date().toISOString() },
    { id: 6, name: 'Elena', spoken_name: null, is_regular: false, archived: false, created_at: new Date().toISOString() },
  ];

  const games: MockGame[] = [];

  function syncGamePlayers(player: MockPlayer) {
    for (const game of games) {
      for (const team of game.teams) {
        for (const gamePlayer of team.players) {
          if (gamePlayer.player_id === player.id) {
            gamePlayer.name = player.name;
            gamePlayer.spoken_name = player.spoken_name;
          }
        }
      }
    }
  }

  return {
    name: 'monikers-dev-mock-api',
    configureServer(server) {
      server.middlewares.use(async (req, res, next) => {
        const url = req.url?.split('?')[0] ?? '';
        if (!url.startsWith('/api/')) return next();

        const method = req.method ?? 'GET';

        if (url === '/api/auth') {
          if (method === 'GET') {
            return sendJson(res, authed ? 200 : 401, { authenticated: authed });
          }
          if (method === 'POST') {
            const body = await readBody(req);
            if (String(body.passcode ?? '').trim() === '1234' || String(body.passcode ?? '').trim() === 'monikers2026') {
              authed = true;
              return sendJson(res, 200, { authenticated: true });
            }
            return sendJson(res, 401, { error: 'Incorrect passcode (dev mock: use 1234)' });
          }
        }

        if (!authed) {
          return sendJson(res, 401, { error: 'Unauthorized' });
        }

        if (url === '/api/players') {
          if (method === 'GET') {
            return sendJson(res, 200, {
              players: players.filter((p) => !p.archived),
            });
          }
          if (method === 'POST') {
            const body = await readBody(req);
            const name = typeof body.name === 'string' ? body.name.trim() : '';
            if (!name) return sendJson(res, 400, { error: 'Player name is required' });
            if (name.length > 40) return sendJson(res, 400, { error: 'Player name must be 40 characters or fewer' });
            if (body.spoken_name != null && (typeof body.spoken_name !== 'string' || body.spoken_name.trim().length > 80)) {
              return sendJson(res, 400, { error: 'Spoken name must be 80 characters or fewer' });
            }
            const spokenName = typeof body.spoken_name === 'string' ? body.spoken_name.trim() || null : null;
            const existing = players.find((p) => p.name.toLowerCase() === name.toLowerCase());
            if (existing) {
              if (!existing.archived) return sendJson(res, 409, { error: `"${existing.name}" is already on the roster` });
              existing.name = name;
              existing.spoken_name = spokenName;
              existing.is_regular = Boolean(body.is_regular);
              existing.archived = false;
              syncGamePlayers(existing);
              return sendJson(res, 201, { player: existing });
            }
            const player: MockPlayer = {
              id: nextPlayerId++,
              name,
              spoken_name: spokenName,
              is_regular: Boolean(body.is_regular),
              archived: false,
              created_at: new Date().toISOString(),
            };
            players.push(player);
            return sendJson(res, 201, { player });
          }
        }

        const playerMatch = url.match(/^\/api\/players\/(\d+)$/);
        if (playerMatch && method === 'PATCH') {
          const player = players.find((p) => p.id === Number(playerMatch[1]));
          if (!player) return sendJson(res, 404, { error: 'Player not found' });
          const body = await readBody(req);
          const name = typeof body.name === 'string' ? body.name.trim() : player.name;
          if (!name) return sendJson(res, 400, { error: 'Player name cannot be empty' });
          if (name.length > 40) return sendJson(res, 400, { error: 'Player name must be 40 characters or fewer' });
          if (body.spoken_name != null && (typeof body.spoken_name !== 'string' || body.spoken_name.trim().length > 80)) {
            return sendJson(res, 400, { error: 'Spoken name must be 80 characters or fewer' });
          }
          if (players.some((p) => p.id !== player.id && p.name.toLowerCase() === name.toLowerCase())) {
            return sendJson(res, 409, { error: 'A player with that name already exists' });
          }
          player.name = name;
          if (body.spoken_name !== undefined) {
            player.spoken_name = typeof body.spoken_name === 'string' ? body.spoken_name.trim() || null : null;
          }
          if (typeof body.is_regular === 'boolean') player.is_regular = body.is_regular;
          if (typeof body.archived === 'boolean') player.archived = body.archived;
          syncGamePlayers(player);
          return sendJson(res, 200, { player });
        }

        if (url === '/api/games/active' && method === 'GET') {
          const active = [...games].reverse().find((g) => g.status === 'active');
          return sendJson(res, 200, { game: active ? hydrateGame(active) : null });
        }

        if (url === '/api/games' && method === 'POST') {
          const body = await readBody(req);
          const rawTeams = body.teams as Array<{ color?: TeamColor; name?: string; spoken_name?: string | null; player_ids: number[] }>;
          if (!Array.isArray(rawTeams) || rawTeams.length !== 2) {
            return sendJson(res, 400, { error: 'Exactly two teams are required' });
          }
          const colors = new Set<TeamColor>();
          const seen = new Set<number>();
          for (const [idx, team] of rawTeams.entries()) {
            if (!team || !Array.isArray(team.player_ids) || team.player_ids.length < 1) {
              return sendJson(res, 400, { error: `Team ${idx + 1} must have at least 1 player` });
            }
            if (team.color !== undefined) {
              if (!isTeamColor(team.color)) return sendJson(res, 400, { error: 'Invalid team color' });
              if (colors.has(team.color)) return sendJson(res, 400, { error: 'Teams must have distinct colors' });
              colors.add(team.color);
              if ((team.name !== undefined && team.name !== colorName(team.color)) || team.spoken_name != null) {
                return sendJson(res, 400, { error: 'Color teams cannot override their names' });
              }
            }
            if (team.spoken_name != null && (typeof team.spoken_name !== 'string' || team.spoken_name.trim().length > 80)) {
              return sendJson(res, 400, { error: 'Spoken name must be 80 characters or fewer' });
            }
            for (const pid of team.player_ids) {
              const id = Number(pid);
              if (!Number.isInteger(id) || id <= 0) return sendJson(res, 400, { error: 'Invalid player ID in team roster' });
              if (seen.has(id)) return sendJson(res, 400, { error: 'A player cannot be on both teams' });
              seen.add(id);
            }
          }
          for (const g of games) {
            if (g.status === 'active') g.status = 'abandoned';
          }
          const gameId = nextGameId++;
          const game: MockGame = {
            id: gameId,
            scoring_mode: (body.scoring_mode as MockGame['scoring_mode']) ?? 'card_value',
            status: 'active',
            current_round: 1,
            active_team_index: 0,
            tiebreaker_rule: null,
            created_at: new Date().toISOString(),
            completed_at: null,
            teams: rawTeams.map((t, idx) => ({
              id: gameId * 10 + idx,
              team_index: idx,
              name: t.color ? colorName(t.color) : (t.name || `Team ${idx + 1}`).trim() || `Team ${idx + 1}`,
              spoken_name: t.color ? null : typeof t.spoken_name === 'string' ? t.spoken_name.trim() || null : null,
              color: t.color ?? null,
              next_player_pos: 0,
              players: t.player_ids.map((pid, order) => {
                const player = players.find((p) => p.id === pid);
                return {
                  id: order + 1,
                  player_id: pid,
                  name: player?.name ?? `Player ${pid}`,
                  spoken_name: player?.spoken_name ?? null,
                  turn_order: order,
                };
              }),
            })),
            turns: [],
          };
          games.push(game);
          return sendJson(res, 201, { game: hydrateGame(game) });
        }

        const turnsLastMatch = url.match(/^\/api\/games\/(\d+)\/turns\/last$/);
        if (turnsLastMatch && method === 'DELETE') {
          const game = games.find((g) => g.id === Number(turnsLastMatch[1]));
          if (!game || game.turns.length === 0) return sendJson(res, 400, { error: 'No turns to undo' });
          const last = game.turns.pop()!;
          const team = game.teams.find((t) => t.id === last.team_id)!;
          team.next_player_pos = (team.next_player_pos - 1 + team.players.length) % team.players.length;
          game.current_round = last.round_number;
          game.active_team_index = team.team_index;
          game.status = 'active';
          game.completed_at = null;
          return sendJson(res, 200, { game: hydrateGame(game) });
        }

        const turnsMatch = url.match(/^\/api\/games\/(\d+)\/turns$/);
        if (turnsMatch && method === 'POST') {
          const game = games.find((g) => g.id === Number(turnsMatch[1]));
          if (!game) return sendJson(res, 404, { error: 'Game not found' });
          const body = await readBody(req);
          const team = game.teams.find((t) => t.id === Number(body.team_id))!;
          const endedRound = Boolean(body.ended_round);
          const roundNumber = Number(body.round_number ?? game.current_round);
          const pointsScored = Number(body.points_scored ?? 0);

          game.turns.push({
            id: nextTurnId++,
            game_id: game.id,
            round_number: roundNumber,
            team_id: team.id,
            player_id: Number(body.player_id),
            points_scored: pointsScored,
            ended_round: endedRound,
            created_at: new Date().toISOString(),
          });

          team.next_player_pos = (team.next_player_pos + 1) % team.players.length;

          if (endedRound) {
            const hydrated = hydrateGame(game);
            const s0 = hydrated.teams[0].score;
            const s1 = hydrated.teams[1].score;
            if (roundNumber >= 3 && s0 !== s1) {
              game.status = 'completed';
              game.completed_at = new Date().toISOString();
            } else {
              game.current_round = roundNumber + 1;
              if (roundNumber >= 3 || s0 === s1) {
                game.active_team_index = team.team_index === 0 ? 1 : 0;
              } else {
                game.active_team_index = s0 < s1 ? 0 : 1;
              }
            }
          } else {
            game.active_team_index = team.team_index === 0 ? 1 : 0;
          }

          return sendJson(res, 201, { game: hydrateGame(game) });
        }

        const gameMatch = url.match(/^\/api\/games\/(\d+)$/);
        if (gameMatch && method === 'PATCH') {
          const game = games.find((g) => g.id === Number(gameMatch[1]));
          if (!game) return sendJson(res, 404, { error: 'Game not found' });
          const body = await readBody(req);
          if (Array.isArray(body.teams)) {
            const updates = body.teams as Array<{ id: number; color?: TeamColor; name?: string; spoken_name?: string | null }>;
            const nextColors = new Map(game.teams.map((team) => [team.id, team.color]));
            const seenIds = new Set<number>();
            for (const update of updates) {
              if (!update || !Number.isInteger(update.id) || !nextColors.has(update.id) || seenIds.has(update.id)) {
                return sendJson(res, 400, { error: 'Invalid team ID' });
              }
              seenIds.add(update.id);
              if (update.color !== undefined) {
                if (!isTeamColor(update.color)) return sendJson(res, 400, { error: 'Invalid team color' });
                nextColors.set(update.id, update.color);
              }
              const color = nextColors.get(update.id);
              if (color && ((update.name !== undefined && update.name !== colorName(color)) || update.spoken_name != null)) {
                return sendJson(res, 400, { error: 'Color teams cannot override their names' });
              }
              if (update.spoken_name != null && (typeof update.spoken_name !== 'string' || update.spoken_name.trim().length > 80)) {
                return sendJson(res, 400, { error: 'Spoken name must be 80 characters or fewer' });
              }
            }
            const colors = [...nextColors.values()].filter((color) => color !== null);
            if (new Set(colors).size !== colors.length) return sendJson(res, 400, { error: 'Teams must have distinct colors' });
            for (const update of updates) {
              const target = game.teams.find((team) => team.id === update.id)!;
              if (update.color !== undefined) {
                target.color = update.color;
                target.name = colorName(update.color);
                target.spoken_name = null;
              } else if (target.color === null) {
                if (typeof update.name === 'string' && update.name.trim()) target.name = update.name.trim();
                if (update.spoken_name !== undefined) {
                  target.spoken_name = typeof update.spoken_name === 'string' ? update.spoken_name.trim() || null : null;
                }
              }
            }
          }
          if (typeof body.status === 'string') {
            game.status = body.status as MockGame['status'];
            if (game.status === 'completed') game.completed_at = new Date().toISOString();
          }
          if (body.tiebreaker_rule !== undefined) {
            game.tiebreaker_rule = body.tiebreaker_rule ? String(body.tiebreaker_rule) : null;
          }
          return sendJson(res, 200, { game: hydrateGame(game) });
        }

        return sendJson(res, 404, { error: 'Not found' });
      });
    },
  };
}
