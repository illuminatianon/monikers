# Repository Guidelines

## Workspace boundaries

- `apps/game/` is the production Vue + Cloudflare Worker + D1 application. Its frontend, Worker, migrations, Vite config, and Wrangler config are independent of the lab.
- `apps/announcer-lab/` is a local React/Vite + Node API experiment harness. Its `data/personas/`, `data/scenarios/`, and `data/modifiers.json` are editable local fixtures. Sessions, auditions, and MP3s under `data/` are private and gitignored; never commit credentials or exports.
- `packages/announcer/` contains experimental shared announcer mechanics imported by the lab with `workspace:*`. It uses web APIs and must remain importable in Node and Cloudflare Workers; filesystem, environment, storage, HTTP routing, playback, and lab diagnostics belong to the consumer. The game does not import this package yet.
- Do not couple the lab UI, styles, dependencies, or experimental session format to the game. Keep announcer prompts and archived sessions unchanged unless the task explicitly asks to alter behavior.

## Game architecture

- `apps/game/src/App.vue` owns auth → setup → game → game-over, API mutations, and toasts; screens communicate via typed props/events. `src/types/game.ts` owns round and rotation helpers.
- `apps/game/worker/index.ts` dispatches API requests and serves static assets via `env.ASSETS.fetch`; `worker/auth.ts` owns signed sessions and `worker/db.ts` derives scores from D1 turns. `migrations/0001_init.sql` defines the database.
- Keep game payloads aligned between `src/types/game.ts`, `src/composables/useApi.ts`, `worker/index.ts`, and `scripts/mock-api-plugin.ts`. Preserve HTTP 401 returning to passcode and derive scores from persisted turns.
- Timer phase is client-only. Do not assume creation is atomic across D1 statements or that the Worker verifies posted turns against current rotation.
- Follow `.editorconfig` and `apps/game/DESIGN.md`; game audio has a synthesized fallback.

## Commands

```sh
pnpm install --frozen-lockfile
pnpm dev                       # game Vite on :5173; API proxies Worker on :8787
pnpm dev:worker                # separate terminal, local Cloudflare Worker
MOCK_API=1 pnpm dev            # game mock API (passcode: monikers)
pnpm dev:lab                   # React Vite on :5174 + Node API on :3001
pnpm test                      # lab and shared-package tests
pnpm typecheck                 # game frontend and Worker
pnpm build                     # only game assets; does not bundle lab
pnpm build:lab                 # lab frontend separately
pnpm db:migrate:local          # game D1, local
pnpm deploy                    # game build + production Worker deploy
```

- Root scripts delegate to workspace packages; run `pnpm --filter @monikers/game <script>` or `pnpm --filter @monikers/announcer-lab <script>` for app-specific commands.
- `apps/game/wrangler.jsonc` retains production identity, binding, compatibility date, asset root, and D1 migrations relative to the game directory. Only the game deploy script invokes Wrangler; lab-only changes must not trigger production deployment automation.
- Set `APP_PASSCODE` and `COOKIE_SECRET` in `apps/game/.dev.vars` (copy its example). The lab reads `OPENROUTER_API_KEY` from its Node environment or accepts an in-memory key through its local UI; neither server should be exposed publicly.
- Use pnpm and the one root `pnpm-lock.yaml`; workspace imports use `workspace:*`. Do not add another package lock or build step for the announcer source package.

## Verification

- `pnpm test` runs announcer tests; the game has no test suite. `pnpm typecheck` checks the game; `pnpm build` builds its production assets.
- Manual game flows: `pnpm dev:worker` with local D1 migrations or `MOCK_API=1 pnpm dev`; verify auth, rotation, turns, and undo against the real Worker when changing persistence.
- Manual lab flows: `pnpm dev:lab`, open :5174, inspect bootstrap, sessions, playback, auditions, and diagnostics. Archived session JSON must remain readable without migration.
- Never deploy during local verification. Keep generated lab data, `.dev.vars`, `.env*`, `.wrangler`, `dist`, and `node_modules` out of git.

## Changes

- Commit coherent verified changes with Conventional Commit subjects, including the package, e.g., fix (app): or feat (announcer).
Include only your edits; leave unrelated work untouched.
