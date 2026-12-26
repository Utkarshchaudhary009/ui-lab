# AGENTS.md

UI Lab is a fast workbench for drafting UI components and seeing them instantly, locally or hosted.
A preview is one TSX source with a default-exported React component and optional `meta` (`title`,
`description`, `tags`, `dependencies`, `shadcn`, `shadcnTheme`, `css`). Tailwind v4 utilities are
available in every preview; bare npm imports (loaded via `esm.sh` inside a sandboxed `srcdoc` iframe
with an import map sharing one React instance) and `@/components/ui/*` shadcn imports are detected
automatically straight from the file—no extra CLI flags required. Optional companion `files`
(`@/...`), custom `css`, and `shadcnTheme` tokens support shadcn/ui and custom component libraries.

## Workflow

1. Local dev: `bun run dev` (port 5173) and edit `previews/<id>.tsx`; it hot-reloads.
2. Hosted fast path: install `curl -fsSL https://ui-lab-psi.vercel.app/install.sh | sh` and
   `export PATH="$HOME/.local/bin:$PATH"`, create an agent key in the hosted gallery (**Sign in** →
   **Agent keys**), run `uilab login <token>`, then
   `uilab publish ./component.tsx --title "Name" --tags a,b`. `uilab upgrade` updates the binary;
   `--url`/`UI_LAB_URL` and `--token`/`UI_LAB_TOKEN` override saved defaults.
3. Repo CLI fallback: set `UI_LAB_URL` and `UI_LAB_TOKEN`, then
   `bun run lab publish ./component.tsx --title "Name" --tags a,b`; local mode edits
   `previews/*.tsx` without a hosted lab. Agent keys are UI Lab's own per-user hashed tokens stored
   in MongoDB, so revocation is immediate.
4. Share the printed URL: `<lab-host>/p/<id>`; standalone embed: `<lab-host>/embed/<id>`.
5. Read back with `uilab get <id>` or `bun run lab get <id>`; search or filter with
   `uilab list --search "hero" --tag landing --mine`; clean up old experiments with `uilab rm <id>`.

## CLI

- Standalone `uilab` (Blood source in `cli/`, released by `.github/workflows/cli.yml` to the latest
  GitHub Release, installed by `public/install.sh`): `login <token>`, `logout`,
  `list [--search text] [--tag a,b] [--mine]`, `get <id>`, `publish <file> [--id id]`, `new <title>`,
  `rename <id> <title>`, `rm <id>`, `open <id>`, `upgrade`, `version`, `help`, `skills list`,
  `skills get <name> [--full]`, `skills install [--dir dir]`. Defaults to the hosted
  lab and saves the token in `~/.config/ui-lab/uilab.config.json` (mode `0600`), or
  `$XDG_CONFIG_HOME/ui-lab/uilab.config.json` when `XDG_CONFIG_HOME` is absolute.
  Agent guides (`.opencode/skills/ui-lab/SKILL.md` discovery stub; content served by
  `cli/src/skills.blood`) cover core workflows, preview authoring, and troubleshooting.
- Repo `bun run lab` (remote when `UI_LAB_URL` or `--url` is set): reads `meta.dependencies`,
  `meta.shadcn`, `meta.shadcnTheme`, `meta.css`, and imported `@/components/ui/*` aliases directly
  from the TSX file (optional `--dep`, `--shadcn`, `--shadcn-theme`, `--css`, and `--attach`
  overrides still work); local mode writes sidecar metadata to `previews/<id>.lab.json` only when
  present, and `new` scaffolds a starter file.
- Add `--json` for machine output (`list`, `get`, `publish`, `new`, `rename`, `rm`, `login`, `logout`,
  `open`, `upgrade`, `skills list`, `skills get`, `skills install`).

## Architecture

- `src/lab/` client: gallery, preview page, Libraries drawer (`libraries-drawer.tsx`), runtime TSX
  compiler (`runtime.ts`), sandboxed ESM iframe runner (`sandbox.ts`), dependency/import helpers
  (`libraries.ts`), shadcn registry resolver (`shadcn.ts`), and API client.
- `server/`: preview core validation, MongoDB store (`previews` and `agent_keys` collections in the
  `ui-lab` database), GitHub fallback store (`lab.json` on `lab-data` branch), Clerk auth
  (`auth.ts`), agent keys (`agent-keys.ts`), REST handler (`api.ts`), MCP handler (`mcp.ts`), and
  discovery documents (`discovery.ts`). `api/lab/*`, `api/mcp.ts`, and `api/discovery.ts` are Vercel
  Functions; `vite.config.ts` serves the same lab API locally.
- Hosted data lives in MongoDB Atlas: `MONGODB_URI`, optional `LAB_MONGODB_DB` (default `ui-lab`);
  if `MONGODB_URI` is unset it falls back to `LAB_GITHUB_REPO`, `LAB_GITHUB_TOKEN`,
  `LAB_DATA_BRANCH`, `LAB_DATA_PATH`. Auth uses `CLERK_SECRET_KEY`,
  `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY`, and `LAB_KEY_HASH_SECRET` (agent-key HMAC key). Unauthenticated
  reads are public; mutations need a Clerk session or an agent key as `Authorization: Bearer <key>`.
- Agent surfaces: `POST /api/mcp` (Streamable HTTP, tools for preview CRUD + open + filtered list),
  `GET /openapi.json`, `GET /.well-known/poppy.json`, `GET /.well-known/mcp/server-card.json`, and
  protected-resource metadata under `/.well-known/oauth-protected-resource`.
  `GET /api/lab/previews` searches with `q` and filters with `tag`/`tags` and `mine=true`; the CLI
  and MCP `list_previews` expose the same filters.
- Preview source is not the app. Never import from `previews/` in `src/`.

## Rules

- Use Bun for installs, scripts, and tests. Never use npm, yarn, or pnpm.
- No comments, except links to an upstream issue or RFC.
- Verify before handoff: run the preview and read it, then run the gates:
  `bun run lint`, `bun run typecheck`, `bun test`, `bun run build`.
- Keep changes small; one task at a time.
