ALTER TABLE game_teams ADD COLUMN color TEXT
  CHECK (color IS NULL OR color IN ('red', 'orange', 'yellow', 'green', 'teal', 'blue', 'purple', 'pink'));

CREATE UNIQUE INDEX game_teams_game_color_unique ON game_teams(game_id, color)
  WHERE color IS NOT NULL;
