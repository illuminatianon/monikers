# Monikers

Two independent applications in one pnpm workspace:

| Path | Purpose | Runtime |
| --- | --- | --- |
| `apps/game/` | Monikers companion; only production deployment | Vue/Vite + Cloudflare Worker/D1 |
| `apps/announcer-lab/` | Local announcer experiments; [lab guide](apps/announcer-lab/README.md) | React/Vite + Node API |
| `packages/announcer/` | Experimental request, TTS, modifier, persona, history and inference mechanics | Web APIs; direct source imports |

Requires Node.js 20.19+ and pnpm 11. Run `pnpm install --frozen-lockfile` at the root. There is one root lockfile; the lab depends on `@monikers/announcer` with `workspace:*`. The production game does **not** depend on the lab or the announcer package.

| Command | Action |
| --- | --- |
| `pnpm dev` | Game Vite on :5173 (API proxy to local Worker :8787) |
| `pnpm dev:worker` | Game Worker with local D1 (separate terminal) |
| `MOCK_API=1 pnpm dev` | Game with in-memory API (passcode `monikers`) |
| `pnpm dev:lab` | Lab Vite on :5174 and local Node API on :3001 |
| `pnpm test` | Game spoken-name helpers, lab and shared announcer tests |
| `pnpm typecheck` | Game Vue and Worker checks |
| `pnpm build` | Production game only, output `apps/game/dist/` |
| `pnpm build:lab` | Lab frontend only, output `apps/announcer-lab/dist/` |
| `pnpm db:migrate:local` | Apply local game D1 migrations |
| `pnpm deploy` | Build **and deploy only the game** (requires production access) |
| `pnpm deploy:preview` | Deploy a branch Preview of the game Worker (requires Cloudflare access; never promotes to production) |

Copy `apps/game/.dev.vars.example` to `apps/game/.dev.vars` for the local Worker; configure `APP_PASSCODE` and `COOKIE_SECRET`. For the lab set `OPENROUTER_API_KEY` in the local server environment or enter it in the UI. Do not expose the lab API publicly. Existing lab session exports and generated audio remain at `apps/announcer-lab/data/sessions/`, auditions at `data/auditions/`; both directories and credentials are gitignored. Back them up privately before cloning to a new machine. The standalone `../monikers-lab/` is retained as the migration source, not used by the workspace.

`apps/game/wrangler.jsonc` preserves the deployed Worker name, compatibility date, D1 database IDs/migration directory and static asset settings, relative to `apps/game/`. Workers Builds must run Wrangler in that workspace package rather than with `pnpm exec wrangler` from the repository root: the root does not own Wrangler or a Wrangler config. In **Workers & Pages → monikers → Settings → Build**, use the repository root as the Root directory and set **Build command** to `pnpm run build`, **Deploy command** to `pnpm --filter @monikers/game exec wrangler deploy`, and **Preview command** to `pnpm deploy:preview`. The Preview command uses the separate `previews.d1_databases` binding; apply preview migrations separately with `pnpm db:migrate:preview` when needed. Settings changes take effect on the next build; retry a failed build after updating them. Scope build triggers to `apps/game/**` and packages imported by the game (plus production build configuration and relevant lockfile changes); exclude lab-only changes. Run `pnpm --filter @monikers/game exec wrangler deploy --dry-run --outdir <temporary-directory>` to validate a release without uploading it.

Player roster entries have independent display names and optional spoken names; leave the spoken field blank to use the display name. Editing a roster entry preserves its player ID and game associations. New games assign two distinct team colors from Red, Orange, Yellow, Green, Teal, Blue, Purple, and Pink. Team labels and browser speech use those color names without pronunciation overrides. Existing games retain their saved names and spoken-name overrides. The game prepares resolved spoken-name facts for a future announcer without depending on the experimental AI package.
