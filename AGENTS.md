# Repository Guidelines

## Project Overview

Monikers companion app: a mobile-first Vue interface for organizing teams, timing turns, recording scores, and resuming games. The production backend is a Cloudflare Worker with D1.

## Architecture & Data Flow

- `src/main.ts` mounts `src/App.vue`. `App.vue` owns the auth → setup → game → game-over screen flow, active/completed game snapshots, API mutations, loading/errors, and toasts. Screens communicate through typed props and emitted events; there is no router or global store.
- `src/composables/useApi.ts` sends same-origin `/api/*` JSON requests with cookies and throws `ApiError` on failure. `App.vue` returns to the passcode screen on HTTP 401; after authentication it loads players and the active game concurrently.
- `worker/index.ts` dispatches API requests and serves non-API paths via `env.ASSETS.fetch`. `worker/auth.ts` handles the shared passcode and signed HttpOnly session cookie. `worker/db.ts` derives the game DTO and scores from D1 turns; `migrations/0001_init.sql` defines players, games, teams, ordered rosters, and turns.
- `src/types/game.ts` defines frontend game types and pure round/rotation/display helpers. `SetupScreen.vue` owns transient roster choices; `GameScreen.vue` owns the client-only 60-second timer; `ScoreSheet.vue` captures turn points; `App.vue` persists completed turns and handles next-screen selection. Timer phase/remaining time do not persist across reloads; completed turns and game progress do.
- Keep API payloads and DTOs aligned across `src/types/game.ts`, `src/composables/useApi.ts`, `worker/index.ts`, and the active mock. A game takes `scoring_mode` and `teams: [{ name, player_ids }]`; a turn takes `round_number`, `team_id`, `player_id`, `points_scored`, and `ended_round`. Team and player IDs are different identifiers.

## Key Directories

- `src/components/`: screen and gameplay UI; `src/composables/`: API, audio, and speech helpers; `src/types/`: frontend contracts and game helpers.
- `worker/`: Worker routing, auth, D1 access, and environment types; `migrations/`: D1 schema.
- `scripts/`: Vite mock API implementations. `scripts/mock-api-plugin.ts` is wired into Vite; `scripts/dev-mock-api.ts` is not.
- `public/audio/`: optional sound files; `src/composables/useAudio.ts` synthesizes fallback sounds if files cannot load.

## Development Commands

```sh
pnpm install --frozen-lockfile
pnpm dev                    # Vite on :5173; proxies /api to Worker on :8787
pnpm dev:worker             # Wrangler local Worker, separate terminal
MOCK_API=1 pnpm dev         # In-memory mock instead of Worker/D1; passcode: monikers
pnpm db:migrate:local       # Apply D1 migrations locally
pnpm typecheck              # Frontend and Worker TypeScript checks
pnpm build                  # Frontend type-check and Vite production assets
pnpm preview                # Build, then preview with Wrangler
pnpm db:migrate:remote      # Apply production D1 migrations; requires access
pnpm deploy                 # Build and deploy with Wrangler; requires access
```

## Code Conventions & Common Patterns

- TypeScript is strict and no-emit in separate frontend/Worker configs; `@/*` resolves to `src/*`. Follow `.editorconfig`: UTF-8, LF, two spaces, final newline. Vue components use typed props/events, local screen state, and centralized app-level API state rather than a global store.
- Keep JSON/API errors in the existing `ApiError` and Worker response patterns; preserve the 401-to-passcode behavior. Derive scores from persisted turns, not a separate mutable score counter. Keep game rotation and round transitions consistent with `src/types/game.ts` and the Worker.
- `src/composables/useAudio.ts` falls back to synthesized sound; `useTts.ts` stores its enabled setting in localStorage. UI styling and motion follow `DESIGN.md` and tokens in `src/style.css`.
- Do not assume a game creation is atomic across its D1 statements, or that the Worker verifies a posted turn against the current rotation; these are existing boundaries to account for when editing gameplay flows.

## Important Files

- `src/App.vue`, `src/main.ts`, `src/types/game.ts`, `src/composables/useApi.ts`: frontend entry, state flow, shared frontend game logic, and HTTP boundary.
- `worker/index.ts`, `worker/auth.ts`, `worker/db.ts`, `worker/types.ts`, `migrations/0001_init.sql`: API entry, sessions, persistence/DTOs, bindings, and schema.
- `package.json`, `vite.config.ts`, `wrangler.jsonc`, `tsconfig.json`, `tsconfig.worker.json`: commands, local proxy/mock, deployment bindings, and TypeScript scopes.
- `DESIGN.md`: visual guidance and UI conventions.

## Runtime/Tooling Preferences

- Use pnpm and the committed `pnpm-lock.yaml` (no pinned Node version or Bun requirement). Vite builds the Vue app; Wrangler runs/deploys the Cloudflare Worker, serves `dist/` as SPA assets, and binds D1 as `DB`.
- Copy variable names from `.dev.vars.example` for local Worker secrets (`APP_PASSCODE`, `COOKIE_SECRET`); do not commit `.dev.vars` or local D1 state. The mock keeps auth, players, and games only in memory and does not exercise Worker/D1 behavior.

## Testing & QA

- There is currently no test runner, test script, test suite, or lint script. Use `pnpm typecheck` for static checks; `pnpm build` also validates the frontend production build.
- For manual frontend flows use `MOCK_API=1 pnpm dev`; for integration behavior run the local Worker and apply local D1 migrations. Check authentication, game/round transitions, turn logging, and undo against the real Worker when changing API or persistence behavior.
- Audio URLs expected by `useAudio.ts` are `/audio/countdown.mp3` and `/audio/time_up.mp3`; the current assets include `time_up_1.mp3` instead of `time_up.mp3`, so the latter uses synthesis unless the matching file is provided.

## Working with Changes

- Commit proactively after each coherent, verified change rather than accumulating unrelated work. Use Conventional Commit subjects such as `feat: add round transition`, `fix: restore turn rotation`, or `docs: update repository guidelines`.
- Include only files and lines you changed; leave unrelated work in the shared worktree untouched.
