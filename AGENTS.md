# AGENTS.md

UI Lab is a fast workbench for drafting UI components and seeing them instantly, locally or hosted.
A preview is one TSX source with a default-exported React component and optional `meta` (`title`,
`description`, `tags`). Tailwind v4 utilities are available in every preview; previews can import
`react` and `lucide-react`.

## Workflow

1. Local dev: `bun run dev` (port 5173) and edit `previews/<id>.tsx`; it hot-reloads.
2. Hosted: set `UI_LAB_URL` and `UI_LAB_TOKEN` (see `.env.local`), then
   `bun run lab publish ./component.tsx --title "Name" --tags a,b`.
3. Share the printed URL: `<lab-host>/p/<id>`; standalone embed: `<lab-host>/embed/<id>`.
4. Read back with `bun run lab get <id>`; clean up old experiments with `bun run lab rm <id>`.

## CLI (`bun run lab`)

- Remote (when `UI_LAB_URL` or `--url` is set): `list`, `get <id>`, `publish <file> [--id id]`,
  `new <title>`, `rename <id> <title>`, `rm <id>`, `open <id>`.
- Local (default): same commands against `previews/<id>.tsx`, plus `new` scaffolds a starter file.
- Add `--json` for machine output. Previews cannot import arbitrary packages at runtime.

## Architecture

- `src/lab/` client: gallery, preview page, runtime TSX compiler (`runtime.ts`), API client.
- `server/`: preview core validation, MongoDB store (`previews` collection in the `ui-lab`
  database), GitHub fallback store (`lab.json` on `lab-data` branch), API handler. `api/lab/*` are
  Vercel Functions; `vite.config.ts` serves the same API locally.
- Hosted data lives in MongoDB Atlas: `MONGODB_URI`, optional `LAB_MONGODB_DB` (default `ui-lab`);
  if `MONGODB_URI` is unset it falls back to `LAB_GITHUB_REPO`, `LAB_GITHUB_TOKEN`,
  `LAB_DATA_BRANCH`, `LAB_DATA_PATH`. Writes require `LAB_WRITE_TOKEN` (Bearer).
- Preview source is not the app. Never import from `previews/` in `src/`.

## Rules

- Use Bun for installs, scripts, and tests. Never use npm, yarn, or pnpm.
- No comments, except links to an upstream issue or RFC.
- Verify before handoff: run the preview and read it, then run the gates:
  `bun run lint`, `bun run typecheck`, `bun test`, `bun run build`.
- Keep changes small; one task at a time.
