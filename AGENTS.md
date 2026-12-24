# AGENTS.md

UI Lab is a fast local workbench for drafting UI components. A preview is one file in
`previews/<id>.tsx` with a default-exported React component and optional `meta` (`title`,
`description`, `tags`). Tailwind v4 utilities are available in every preview.

## Workflow

1. Start the dev server: `bun run dev` (port 5173, keep it running).
2. Create or edit `previews/<id>.tsx`. It hot-reloads instantly.
3. Check `http://localhost:5173/#/p/<id>` or open one preview inside the gallery.
4. Clean up old experiments with `bun run lab rm <id>` (never leave clutter).

## CLI (`bun run lab`)

- `list [--json]`, `new <title> [--tags a,b]`, `rename <id> <title>`, `rm <id>`, `open <id>`.
- Preview sandbox code is not the app. Never import from `previews/` in `src/`.

## Rules

- Use Bun for installs, scripts, and tests. Never use npm, yarn, or pnpm.
- No comments, except links to an upstream issue or RFC.
- Verify before handoff: run the preview and read it, then run the gates:
  `bun run lint`, `bun run typecheck`, `bun test`, `bun run build`.
- Keep changes small; one task at a time.
