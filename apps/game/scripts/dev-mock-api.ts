import type { IncomingMessage, ServerResponse } from 'node:http';
import type { Plugin } from 'vite';

interface MockPlayer {
  id: number;
  name: string;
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
    next_player_pos: number;
    players: Array<{ id: number; player_id: number; name: string; turn_order: number }>;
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
    { id: 1, name: 'Jordan', is_regular: true, archived: false, created_at: new Date().toISOString() },
    { id: 2, name: 'Maya', is_regular: true, archived: false, created_at: new Date().toISOString() },
    { id: 3, name: 'Sam', is_regular: true, archived: false, created_at: new Date().toISOString() },
    { id: 4, name: 'Priya', is_regular: true, archived: false, created_at: new Date().toISOString() },
    { id: 5, name: 'Devon', is_regular: false, archived: false, created_at: new Date().toISOString() },
    { id: 6, name: 'Elena', is_regular: false, archived: false, created_at: new Date().toISOString() },
  ];

  const games: MockGame[] = [];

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
            const name = String(body.name ?? '').trim();
            if (!name) return sendJson(res, 400, { error: 'Name required' });
            const player: MockPlayer = {
              id: nextPlayerId++,
              name,
              is_regular: Boolean(body.is_regular),
              archived: false,
              created_at: new Date().toISOString(),
            };
            players.push(player);
            return sendJson(res, 201, { player });
          }
        }

        if (url === '/api/games/active' && method === 'GET') {
          const active = [...games].reverse().find((g) => g.status === 'active');
          return sendJson(res, 200, { game: active ? hydrateGame(active) : null });
        }

        if (url === '/api/games' && method === 'POST') {
          const body = await readBody(req);
          for (const g of games) {
            if (g.status === 'active') g.status = 'abandoned';
          }
          const rawTeams = (body.teams as Array<{ name: string; player_ids: number[] }>) ?? [];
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
              name: t.name,
              next_player_pos: 0,
              players: t.player_ids.map((pid, order) => ({
                id: order + 1,
                player_id: pid,
                name: players.find((p) => p.id === pid)?.name ?? `Player ${pid}`,
                turn_order: order,
              })),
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
          if (typeof body.status === 'string') {
            game.status = body.status as MockGame['status'];
            if (game.status === 'completed') game.completed_at = new Date().toISOString();
          }
          if (body.tiebreaker_rule !== undefined) {
            game.tiebreaker_rule = body.tiebreaker_rule ? String(body.tiebreaker_rule) : null;
          }
          if (Array.isArray(body.teams)) {
            for (const u of body.teams as Array<{ id: number; name: string }>) {
              const t = game.teams.find((x) => x.id === u.id);
              if (t && u.name.trim()) t.name = u.name.trim();
            }
          }
          return sendJson(res, 200, { game: hydrateGame(game) });
        }

        return sendJson(res, 404, { error: 'Not found' });
      });
    },
  };
}
