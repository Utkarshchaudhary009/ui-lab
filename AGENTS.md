# AGENTS.md

UI Lab is a fast workbench for drafting UI components and seeing them instantly, locally or hosted.
A preview is one TSX source with a default-exported React component and optional `meta` (`title`,
`description`, `tags`). Tailwind v4 utilities are available in every preview; previews can import
`react` and `lucide-react`.

## Workflow

1. Local dev: `bun run dev` (port 5173) and edit `previews/<id>.tsx`; it hot-reloads.
2. Hosted: create an agent key in the hosted gallery (**Sign in** → **Agent keys**), set
   `UI_LAB_URL` and `UI_LAB_TOKEN`, then
   `bun run lab publish ./component.tsx --title "Name" --tags a,b`. Agent keys are UI Lab's own
   per-user hashed tokens stored in MongoDB, so revocation is immediate.
3. Share the printed URL: `<lab-host>/p/<id>`; standalone embed: `<lab-host>/embed/<id>`.
4. Read back with `bun run lab get <id>`; search or filter with
   `bun run lab list --search "hero" --tag landing --mine`; clean up old experiments with
   `bun run lab rm <id>`.

## CLI (`bun run lab`)

- Remote (when `UI_LAB_URL` or `--url` is set): `list [--search text] [--tag a,b] [--mine]`,
  `get <id>`, `publish <file> [--id id]`, `new <title>`, `rename <id> <title>`, `rm <id>`,
  `open <id>`.
- Local (default): same commands against `previews/<id>.tsx`, plus `new` scaffolds a starter file.
- Add `--json` for machine output. Previews cannot import arbitrary packages at runtime.

## Architecture

- `src/lab/` client: gallery, preview page, runtime TSX compiler (`runtime.ts`), API client.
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
