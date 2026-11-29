-- Monikers Companion App — Cloudflare D1 (SQLite) Schema

CREATE TABLE IF NOT EXISTS players (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL UNIQUE,
  is_regular INTEGER NOT NULL DEFAULT 1 CHECK (is_regular IN (0, 1)),
  archived INTEGER NOT NULL DEFAULT 0 CHECK (archived IN (0, 1)),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE TABLE IF NOT EXISTS games (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  scoring_mode TEXT NOT NULL DEFAULT 'card_value'
    CHECK (scoring_mode IN ('card_value', 'one_per_card', 'casual')),
  status TEXT NOT NULL DEFAULT 'active'
    CHECK (status IN ('active', 'completed', 'abandoned')),
  current_round INTEGER NOT NULL DEFAULT 1,
  active_team_index INTEGER NOT NULL DEFAULT 0 CHECK (active_team_index IN (0, 1)),
  tiebreaker_rule TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  completed_at TEXT
);

CREATE TABLE IF NOT EXISTS game_teams (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  game_id INTEGER NOT NULL REFERENCES games(id) ON DELETE CASCADE,
  team_index INTEGER NOT NULL CHECK (team_index IN (0, 1)),
  name TEXT NOT NULL,
  next_player_pos INTEGER NOT NULL DEFAULT 0,
  UNIQUE (game_id, team_index)
);

CREATE TABLE IF NOT EXISTS game_players (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  game_id INTEGER NOT NULL REFERENCES games(id) ON DELETE CASCADE,
  team_id INTEGER NOT NULL REFERENCES game_teams(id) ON DELETE CASCADE,
  player_id INTEGER NOT NULL REFERENCES players(id),
  turn_order INTEGER NOT NULL,
  UNIQUE (game_id, player_id)
);

CREATE TABLE IF NOT EXISTS turns (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  game_id INTEGER NOT NULL REFERENCES games(id) ON DELETE CASCADE,
  round_number INTEGER NOT NULL,
  team_id INTEGER NOT NULL REFERENCES game_teams(id) ON DELETE CASCADE,
  player_id INTEGER NOT NULL REFERENCES players(id),
  points_scored INTEGER NOT NULL DEFAULT 0,
  ended_round INTEGER NOT NULL DEFAULT 0 CHECK (ended_round IN (0, 1)),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE INDEX IF NOT EXISTS idx_turns_game_id ON turns(game_id);
CREATE INDEX IF NOT EXISTS idx_turns_player_id ON turns(player_id);
