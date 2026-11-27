# Monikers Companion App — Implementation Spec

## 1. Overview & Goals
A mobile-first, single-operator web app for managing in-person games of **Monikers**. One person (the host) operates the app on their phone to manage teams, track clue-giver rotation, run the turn timer, and log turn scores. The app does **not** digitize the card deck.

**Core Principles:**
* **One-handed mobile speed:** Large primary tap targets; destructive or secondary controls (Pause, Reset, Undo) tucked out of the way.
* **Zero manual timer resetting:** Completing and scoring a turn automatically resets the clock for the next player.
* **Strict 3-tier architecture:** The Vue frontend never touches the database directly. All DB reads/writes go through Vercel Serverless Functions (`/api/*`) to Neon Postgres.
* **Stats-ready data model:** Every turn is persisted with `player_id`, `team_id`, `round_number`, and `points_scored` to support future analytics, though no stats UI is required in v1.

---

## 2. Tech Stack
* **Frontend:** Vue 3 (`<script setup>`, Composition API) + Vite + Tailwind CSS. No heavy UI component libraries (no Vuetify/PrimeVue).
* **Backend:** Vercel Serverless Functions (`/api/*.ts` using Node.js runtime).
* **Database:** Neon Postgres via `@neondatabase/serverless` (parameterized SQL; keep it lightweight without a heavy ORM).
* **Hosting:** Vercel.

---

## 3. Authentication (Shared Passcode Gate)
No user registration or OAuth. Protect the app and all `/api/*` routes (except `/api/auth`) with a single shared passcode.
* **Env Vars:** `APP_PASSCODE` (shared secret PIN/passphrase), `COOKIE_SECRET` (random 32-byte hex string for HMAC signing).
* **Flow:**
  1. On load, frontend calls `GET /api/auth`. If `401`, render a minimal passcode entry screen.
  2. Submitting the passcode calls `POST /api/auth` with `{ passcode }`.
  3. Server compares against `process.env.APP_PASSCODE` using a constant-time comparison. On match, sets an `HttpOnly`, `Secure`, `SameSite=Lax` cookie (`monikers_session`, 90-day `Max-Age`) containing an HMAC-SHA256 signed payload.
  4. A shared server helper `requireAuth(req, res)` validates the cookie on every other `/api/*` endpoint and returns `401` if missing or invalid.

---

## 4. Database Schema (Neon Postgres)

```sql
CREATE TABLE players (
  id SERIAL PRIMARY KEY,
  name TEXT NOT NULL UNIQUE,
  is_regular BOOLEAN NOT NULL DEFAULT true,
  archived BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE games (
  id SERIAL PRIMARY KEY,
  scoring_mode TEXT NOT NULL DEFAULT 'card_value'
    CHECK (scoring_mode IN ('card_value', 'one_per_card', 'casual')),
  status TEXT NOT NULL DEFAULT 'active'
    CHECK (status IN ('active', 'completed', 'abandoned')),
  current_round INT NOT NULL DEFAULT 1,
  active_team_index INT NOT NULL DEFAULT 0, -- 0 or 1
  tiebreaker_rule TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  completed_at TIMESTAMPTZ
);

CREATE TABLE game_teams (
  id SERIAL PRIMARY KEY,
  game_id INT NOT NULL REFERENCES games(id) ON DELETE CASCADE,
  team_index INT NOT NULL CHECK (team_index IN (0, 1)),
  name TEXT NOT NULL,
  next_player_pos INT NOT NULL DEFAULT 0, -- index into that team's turn_order
  UNIQUE (game_id, team_index)
);

CREATE TABLE game_players (
  id SERIAL PRIMARY KEY,
  game_id INT NOT NULL REFERENCES games(id) ON DELETE CASCADE,
  team_id INT NOT NULL REFERENCES game_teams(id) ON DELETE CASCADE,
  player_id INT NOT NULL REFERENCES players(id),
  turn_order INT NOT NULL,
  UNIQUE (game_id, player_id)
);

CREATE TABLE turns (
  id SERIAL PRIMARY KEY,
  game_id INT NOT NULL REFERENCES games(id) ON DELETE CASCADE,
  round_number INT NOT NULL,
  team_id INT NOT NULL REFERENCES game_teams(id) ON DELETE CASCADE,
  player_id INT NOT NULL REFERENCES players(id),
  points_scored INT NOT NULL DEFAULT 0,
  ended_round BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_turns_game_id ON turns(game_id);
CREATE INDEX idx_turns_player_id ON turns(player_id);
```

---

## 5. API Endpoints

| Endpoint | Method | Behavior |
| :--- | :--- | :--- |
| `/api/auth` | `GET` / `POST` | `GET` checks valid session cookie (`200`/`401`). `POST` verifies passcode and sets cookie. |
| `/api/players` | `GET` / `POST` | `GET` returns all non-archived players (ordered by `is_regular DESC, name ASC`). `POST` creates a player `{ name, is_regular }`. |
| `/api/players/[id]` | `PATCH` | Update `name`, `is_regular`, or `archived`. |
| `/api/games/active` | `GET` | Returns the most recent `active` game (with teams, ordered players, and turns) so a phone reload resumes seamlessly. Returns `{ game: null }` if none. |
| `/api/games` | `POST` | Creates a new game, marks any prior `active` game as `abandoned`, inserts `game_teams` and `game_players`, and returns full game state. |
| `/api/games/[id]/turns` | `POST` | Logs a turn `{ round_number, team_id, player_id, points_scored, ended_round }`, advances that team's `next_player_pos`, updates `active_team_index` / `current_round` (applying trailing-team rule on round end), and returns updated game state. |
| `/api/games/[id]/turns/last` | `DELETE` | Undo the most recent turn: deletes the last `turns` row and restores `next_player_pos`, `active_team_index`, and `current_round`. |
| `/api/games/[id]` | `PATCH` | Update `status` (`completed`/`abandoned`), `tiebreaker_rule`, or team names mid-game. |

---

## 6. Game Rules & State Machine

### Rounds
1. **Round 1 — Anything Goes:** *"Any words, sounds, or gestures (except the name itself)."*
2. **Round 2 — One Word:** *"One spoken word only. No sounds or gestures."*
3. **Round 3 — Charades:** *"Acting and gestures only. No words or sounds."*
4. **Round 4 — Tiebreaker (only if tied after Round 3):** Offer a 1-tap randomizer drawing from official Monikers 4th-round rules:
   * *Charades under a bedsheet*
   * *Hands only (no standing/body)*
   * *Only sound effects (no words, no gestures)*
   * *One pose / frozen statue*
   * *Acting with eyes closed*
   * *Puppeteer (move a teammate's body)*

### Turn Rotation & Round Transitions
* **Within a round:** Teams alternate (`active_team_index` flips `0 ↔ 1`). After a team's turn is logged, increment that team's `next_player_pos = (next_player_pos + 1) % team.players.length`.
* **When a turn ends the round (`ended_round = true`):**
  * Still increment the current team's `next_player_pos`.
  * Increment `current_round`.
  * **Trailing-team rule:** Compute total scores for Team 0 and Team 1 across all turns. Set `active_team_index` to whichever team has the **lower** total score (even if they just finished the previous round). If tied, alternate to the other team.
* **End of Round 3:** If scores are unequal, transition to **Game Over** and mark game `completed`. If tied, prompt to roll a **Round 4 Tiebreaker** or end in a draw.

### Card Count Helper (Setup Screen)
Display a live recommendation banner based on selected player count (targeting ~40–45 cards):
* **4 players:** Deal 12, keep 10 *(40 cards)*
* **5 players:** Deal 10, keep 8 *(40 cards)*
* **6 players:** Deal 10, keep 7 *(42 cards)*
* **7 players:** Deal 9, keep 6 *(42 cards)*
* **8–9 players:** Deal 8, keep 5 *(40–45 cards)*
* **10+ players:** Deal 7, keep 4 *(40+ cards)*

### Scoring Modes
* **Default:** `card_value` (host enters total card points counted by the player after the turn).
* **Optional (collapsed Settings drawer):** `one_per_card` (same numpad, labeled "Cards Guessed") and `casual` (skips point entry; tapping "Next Turn" logs `0` points and advances rotation).

---

## 7. UI / UX Specification (Mobile-First)

Design for portrait phone screens (`375px–430px` wide) with high-contrast dark mode (easier on the eyes in a living room).

### Screen 1: Passcode Gate
* Clean centered PIN/passphrase input + "Unlock" button.

### Screen 2: Roster & Team Setup
* **Active Game Banner (if any):** If `/api/games/active` returns an in-progress game, show a prominent **"Resume Current Game"** button at the top.
* **Player Picker:**
  * Grid of pill chips for all non-archived players in Neon. Tap to toggle in/out of tonight's game.
  * Inline `+ Add Player` input + button (defaults `is_regular = false` with an optional star/toggle to save as a regular).
* **Card Count Helper Banner:** Updates dynamically as players are toggled.
* **Team Assignment:**
  * Primary button: **Shuffle Teams** (randomly splits selected players evenly into Team 1 & Team 2 and randomizes turn order within each team).
  * Two compact team cards showing ordered player lists. Tapping a player moves them to the other team; small up/down arrows (or drag) adjust turn order if needed.
  * Team names auto-populate from member initials (e.g., `JRM`) whenever membership changes unless manually edited; tapping the team name opens an inline edit field.
* **Collapsed Settings Drawer:** Scoring mode selector (`Card Value` default, `1 Pt / Card`, `Casual`).
* **Start Game** button (enabled once both teams have ≥ 1 player).

### Screen 3: Active Game Screen
* **Top Header:**
  * Compact scoreboard showing both teams' names and live total scores (active team highlighted).
  * Subtle overflow menu (`⋯`): **Undo Last Turn**, **Toggle TTS Announcer**, **End / Abandon Game**.
* **Round Banner:** `Round 1 • Anything Goes` with the 1-line rule reminder beneath it.
* **Up Next Card:**
  * Large, unmistakable display of **Current Clue-Giver** and their **Team Name**.
  * Smaller sub-line: `On deck: [Next Team] — [Next Player]`.
* **Timer Display:**
  * Huge `1:00` countdown (`tabular-nums`). Shifts to amber at `≤ 10s` and pulsing red at `≤ 5s`.
* **Primary Thumb Zone (Bottom):**
  * **Idle state:** One large **Start Turn** button.
  * **Countdown / Running state:** One large **Deck Empty! (End Round)** button so the host can stop the clock the instant the final card is guessed.
  * **Unobtrusive secondary controls:** Small, low-emphasis **Pause / Resume** and **Reset Turn** links/icons tucked quietly below or in the corner (never competing with the primary button; Reset requires a second tap or confirmation if timer is mid-run).

### Screen 4: Post-Turn Score Sheet (Bottom Sheet Modal)
Automatically opens when the timer hits `0:00` (after the end-of-turn sound fires) OR when **Deck Empty!** is tapped.
* Header: `How many points did [Player] score?` (plus a toggle checkbox `Last card of the round?` pre-checked if triggered via **Deck Empty!**, or manually checkable if they cleared the deck right at the buzzer).
* **Custom Thumb Numpad:** Big `0–9` buttons, Backspace, and a clear readout (no fighting the native iOS/Android keyboard).
* **Confirm & Next Turn** button:
  * Saves turn via `POST /api/games/[id]/turns`.
  * Automatically resets timer to `60s`.
  * Advances to next player (or shows a crisp **Round Transition** interstitial announcing the new round, rule reminder, and which trailing team goes first).
  * If TTS is enabled, speaks the next turn announcement.

### Screen 5: Game Over
* Final scores, winner banner, round-by-round team breakdown, and a **Play Again (Same Roster)** button that returns to Setup with tonight's players pre-selected.

---

## 8. Audio & TTS Specification

### Hardcoded Sound Effects (`/public/audio/`)
Create a lightweight `useAudio()` composable that unlocks audio context on the first user gesture (required for iOS Safari / Android Chrome):
* `/public/audio/countdown.mp3` — Plays when **Start Turn** is tapped. The 60-second timer begins as soon as this clip ends (`onended`).
* `/public/audio/time_up.mp3` — Dramatic end-of-turn sound played at `0:00`.
* **Graceful Fallback:** If either MP3 is missing or fails to load during initial development/testing, automatically fall back to a Web Audio API synthesized 3-2-1 beep (for countdown) and a dramatic low brass/klaxon horn synth (for time up) so the app is immediately testable before custom audio files are dropped into `/public/audio/`.

### Optional TTS Announcer
* Toggleable in the active game overflow menu (default **OFF**, persisted in `localStorage`).
* Uses browser-native `window.speechSynthesis` (no external API or caching).
* Announces on turn advance: `"[Team Name], [Player Name] is up."`
* Announces on round change: `"Round [N]: [Round Title]. [Team Name] goes first, [Player Name] is up."`
* Always cancels any in-progress utterance (`speechSynthesis.cancel()`) before speaking a new one.

---

## 9. Suggested Project Structure & Env Vars

```text
/
├── api/
│   ├── _lib/
│   │   ├── auth.ts          # Cookie signing/verification & requireAuth()
│   │   └── db.ts            # Neon serverless client wrapper
│   ├── auth.ts
│   ├── players.ts
│   ├── players/[id].ts
│   ├── games.ts
│   ├── games/active.ts
│   ├── games/[id].ts
│   ├── games/[id]/turns.ts
│   └── games/[id]/turns/last.ts
├── db/
│   └── schema.sql           # Neon migration script
├── public/
│   └── audio/
│       ├── countdown.mp3    # Drop-in custom audio
│       └── time_up.mp3      # Drop-in dramatic end sound
├── src/
│   ├── composables/
│   │   ├── useApi.ts
│   │   ├── useAudio.ts
│   │   └── useTts.ts
│   ├── components/
│   │   ├── PasscodeGate.vue
│   │   ├── SetupScreen.vue
│   │   ├── GameScreen.vue
│   │   ├── ScoreSheet.vue
│   │   ├── RoundInterstitial.vue
│   │   └── GameOverScreen.vue
│   ├── App.vue
│   └── main.ts
├── vercel.json
└── package.json
```

**Required Environment Variables (`.env.local` & Vercel Project Settings):**
* `DATABASE_URL` — Neon Postgres connection string
* `APP_PASSCODE` — Shared passcode to unlock the app
* `COOKIE_SECRET` — Random hex secret for signing session cookies