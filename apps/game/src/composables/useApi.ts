import type { FullGame, Player, ScoringMode } from '@/types/game';
import type { TeamColor } from '@/types/teamColors';

export class ApiError extends Error {
  status: number;

  constructor(status: number, message: string) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
  }
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(path, {
    credentials: 'same-origin',
    ...init,
    headers: {
      'Content-Type': 'application/json',
      ...(init?.headers ?? {}),
    },
  });

  const text = await res.text();
  let data: Record<string, unknown> = {};
  if (text) {
    try {
      data = JSON.parse(text) as Record<string, unknown>;
    } catch {
      data = { error: text };
    }
  }

  if (!res.ok) {
    const message =
      typeof data.error === 'string' && data.error
        ? data.error
        : `Request failed (${res.status})`;
    throw new ApiError(res.status, message);
  }

  return data as T;
}

export function useApi() {
  async function checkAuth(): Promise<boolean> {
    try {
      await request<{ authenticated: boolean }>('/api/auth', { method: 'GET' });
      return true;
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        return false;
      }
      throw err;
    }
  }

  async function login(passcode: string): Promise<boolean> {
    await request<{ authenticated: boolean }>('/api/auth', {
      method: 'POST',
      body: JSON.stringify({ passcode }),
    });
    return true;
  }

  async function getPlayers(): Promise<Player[]> {
    const data = await request<{ players: Player[] }>('/api/players', { method: 'GET' });
    return data.players;
  }

  async function createPlayer(name: string, is_regular: boolean, spoken_name: string | null): Promise<Player> {
    const data = await request<{ player: Player }>('/api/players', {
      method: 'POST',
      body: JSON.stringify({ name, spoken_name, is_regular }),
    });
    return data.player;
  }

  async function updatePlayer(
    id: number,
    patch: { name?: string; spoken_name?: string | null; is_regular?: boolean; archived?: boolean },
  ): Promise<Player> {
    const data = await request<{ player: Player }>(`/api/players/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(patch),
    });
    return data.player;
  }

  async function getActiveGame(): Promise<FullGame | null> {
    const data = await request<{ game: FullGame | null }>('/api/games/active', { method: 'GET' });
    return data.game;
  }

  async function createGame(payload: {
    scoring_mode: ScoringMode;
    teams: Array<{ color: TeamColor; player_ids: number[] }>;
  }): Promise<FullGame> {
    const data = await request<{ game: FullGame }>('/api/games', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    return data.game;
  }

  async function logTurn(
    gameId: number,
    payload: {
      round_number: number;
      team_id: number;
      player_id: number;
      points_scored: number;
      ended_round: boolean;
    },
  ): Promise<FullGame> {
    const data = await request<{ game: FullGame }>(`/api/games/${gameId}/turns`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    return data.game;
  }

  async function undoLastTurn(gameId: number): Promise<FullGame> {
    const data = await request<{ game: FullGame }>(`/api/games/${gameId}/turns/last`, {
      method: 'DELETE',
    });
    return data.game;
  }

  async function updateGame(
    gameId: number,
    patch: {
      status?: 'active' | 'completed' | 'abandoned';
      tiebreaker_rule?: string | null;
      teams?: Array<{ id: number; color: TeamColor } | { id: number; name: string; spoken_name?: string | null }>;
    },
  ): Promise<FullGame> {
    const data = await request<{ game: FullGame }>(`/api/games/${gameId}`, {
      method: 'PATCH',
      body: JSON.stringify(patch),
    });
    return data.game;
  }

  return {
    checkAuth,
    login,
    getPlayers,
    createPlayer,
    updatePlayer,
    getActiveGame,
    createGame,
    logTurn,
    undoLastTurn,
    updateGame,
  };
}
