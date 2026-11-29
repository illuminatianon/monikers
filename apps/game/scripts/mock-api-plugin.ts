import type { Plugin } from 'vite';
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { FullGame, Player, ScoringMode } from '../src/types/game';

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

function sendJson(res: ServerResponse, status: number, data: unknown) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json');
  res.end(JSON.stringify(data));
}

export function mockApiPlugin(): Plugin {
  let authed = false;
  let nextPlayerId = 7;
  let nextGameId = 1;
  let nextTurnId = 1;

  const players: Player[] = [
    { id: 1, name: 'Jordan', is_regular: true, archived: false, created_at: new Date().toISOString() },
    { id: 2, name: 'Maya', is_regular: true, archived: false, created_at: new Date().toISOString() },
    { id: 3, name: 'Devon', is_regular: true, archived: false, created_at: new Date().toISOString() },
    { id: 4, name: 'Priya', is_regular: true, archived: false, created_at: new Date().toISOString() },
    { id: 5, name: 'Sam', is_regular: true, archived: false, created_at: new Date().toISOString() },
    { id: 6, name: 'Elena', is_regular: false, archived: false, created_at: new Date().toISOString() },
  ];

  const games = new Map<number, FullGame>();

  function recomputeScores(game: FullGame) {
    for (const team of game.teams) {
      team.score = 0;
      team.round_scores = {};
    }
    for (const t of game.turns) {
      const team = game.teams.find((x) => x.id === t.team_id);
      if (team) {
        team.score += t.points_scored;
        team.round_scores[t.round_number] = (team.round_scores[t.round_number] ?? 0) + t.points_scored;
      }
    }
  }

  return {
    name: 'monikers-mock-api',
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
            if (String(body.passcode ?? '').trim() === 'monikers') {
              authed = true;
              return sendJson(res, 200, { authenticated: true });
            }
            return sendJson(res, 401, { error: 'Incorrect passcode (try "monikers" in mock mode)' });
          }
        }

        if (!authed) {
          return sendJson(res, 401, { error: 'Unauthorized' });
        }

        if (url === '/api/players') {
          if (method === 'GET') {
            return sendJson(res, 200, { players: players.filter((p) => !p.archived) });
          }
          if (method === 'POST') {
            const body = await readBody(req);
            const name = String(body.name ?? '').trim();
            if (!name) return sendJson(res, 400, { error: 'Player name is required' });
            const player: Player = {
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
          const active = [...games.values()].reverse().find((g) => g.status === 'active') ?? null;
          return sendJson(res, 200, { game: active });
        }

        if (url === '/api/games' && method === 'POST') {
          const body = await readBody(req);
          for (const g of games.values()) {
            if (g.status === 'active') g.status = 'abandoned';
          }
          const id = nextGameId++;
          const rawTeams = (body.teams as Array<{ name: string; player_ids: number[] }>) ?? [];
          const game: FullGame = {
            id,
            scoring_mode: (body.scoring_mode as ScoringMode) || 'card_value',
            status: 'active',
            current_round: 1,
            active_team_index: 0,
            tiebreaker_rule: null,
            created_at: new Date().toISOString(),
            completed_at: null,
            teams: rawTeams.map((t, idx) => ({
              id: id * 10 + idx,
              team_index: idx,
              name: t.name,
              next_player_pos: 0,
              score: 0,
              round_scores: {},
              players: t.player_ids.map((pid, order) => ({
                id: id * 100 + idx * 50 + order,
                player_id: pid,
                name: players.find((p) => p.id === pid)?.name ?? `Player ${pid}`,
                turn_order: order,
              })),
            })),
            turns: [],
          };
          games.set(id, game);
          return sendJson(res, 201, { game });
        }

        const turnMatch = url.match(/^\/api\/games\/(\d+)\/turns$/);
        if (turnMatch && method === 'POST') {
          const game = games.get(Number(turnMatch[1]));
          if (!game) return sendJson(res, 404, { error: 'Game not found' });
          const body = await readBody(req);
          const teamId = Number(body.team_id);
          const playerId = Number(body.player_id);
          const points = Math.max(0, Number(body.points_scored ?? 0));
          const endedRound = Boolean(body.ended_round);
          const roundNum = Number(body.round_number ?? game.current_round);

          const team = game.teams.find((t) => t.id === teamId);
          if (!team) return sendJson(res, 400, { error: 'Invalid team' });

          game.turns.push({
            id: nextTurnId++,
            game_id: game.id,
            round_number: roundNum,
            team_id: teamId,
            player_id: playerId,
            points_scored: points,
            ended_round: endedRound,
            created_at: new Date().toISOString(),
          });
          team.next_player_pos = (team.next_player_pos + 1) % Math.max(1, team.players.length);
          recomputeScores(game);

          if (endedRound) {
            const s0 = game.teams[0].score;
            const s1 = game.teams[1].score;
            if (roundNum >= 3 && s0 !== s1) {
              game.status = 'completed';
              game.completed_at = new Date().toISOString();
            } else {
              game.current_round = roundNum + 1;
              if (s0 < s1) game.active_team_index = 0;
              else if (s1 < s0) game.active_team_index = 1;
              else game.active_team_index = team.team_index === 0 ? 1 : 0;
            }
          } else {
            game.active_team_index = team.team_index === 0 ? 1 : 0;
          }

          return sendJson(res, 201, { game });
        }

        const undoMatch = url.match(/^\/api\/games\/(\d+)\/turns\/last$/);
        if (undoMatch && method === 'DELETE') {
          const game = games.get(Number(undoMatch[1]));
          if (!game || game.turns.length === 0) return sendJson(res, 400, { error: 'No turns to undo' });
          const last = game.turns.pop()!;
          const team = game.teams.find((t) => t.id === last.team_id)!;
          team.next_player_pos =
            (team.next_player_pos - 1 + Math.max(1, team.players.length)) %
            Math.max(1, team.players.length);
          game.current_round = last.round_number;
          game.active_team_index = team.team_index;
          game.status = 'active';
          game.completed_at = null;
          recomputeScores(game);
          return sendJson(res, 200, { game });
        }

        const patchGameMatch = url.match(/^\/api\/games\/(\d+)$/);
        if (patchGameMatch && method === 'PATCH') {
          const game = games.get(Number(patchGameMatch[1]));
          if (!game) return sendJson(res, 404, { error: 'Game not found' });
          const body = await readBody(req);
          if (body.status) game.status = body.status as FullGame['status'];
          if (body.tiebreaker_rule !== undefined) {
            game.tiebreaker_rule = body.tiebreaker_rule ? String(body.tiebreaker_rule) : null;
          }
          if (Array.isArray(body.teams)) {
            for (const tu of body.teams as Array<{ id: number; name: string }>) {
              const target = game.teams.find((t) => t.id === tu.id);
              if (target && tu.name.trim()) target.name = tu.name.trim();
            }
          }
          return sendJson(res, 200, { game });
        }

        return sendJson(res, 404, { error: 'Mock route not found' });
      });
    },
  };
}
