# UI Lab

A local workbench for drafting UI components and seeing them instantly. Drop a React file in
`previews/`, save, and it appears in a live gallery at `http://localhost:5173`. Built for AI agents
and humans to create, inspect, rename, and delete throwaway UI previews without touching the real
app.

## Quick start

```bash
bun install
bun run dev
```

Open <http://localhost:5173>. The repo ships with two sample previews so the gallery is never empty.

## Create a preview

One file per preview in `previews/<id>.tsx`. Default-export a React component; optionally export
`meta` for a title, description, and tags. Tailwind CSS v4 classes work out of the box.

```tsx
// previews/pricing-card.tsx
import type { PreviewMeta } from "../src/lab/preview-types";

export const meta: PreviewMeta = {
  title: "Pricing card",
  tags: ["marketing", "card"],
};

export default function Preview() {
  return (
    <div className="p-8">
      <h1 className="text-2xl font-semibold">Pricing</h1>
    </div>
  );
}
```

The file name is the preview id. It updates live on save. Errors show inside the preview with the
stack trace, so a broken component never takes down the gallery.

## Let an AI agent manage it

Give the agent the repo and this prompt:

> Create UI previews in `previews/<id>.tsx` with a default-exported React component and `meta`.
> Use `bun run lab` to list, create, rename, and delete previews. Check `http://localhost:5173/#/p/<id>`.

CLI commands (non-interactive, safe for scripts):

```bash
bun run lab list                 # list previews (add --json for machine output)
bun run lab new "Hero section"   # scaffold previews/hero-section.tsx
bun run lab new "Pricing" --tags pricing,card
bun run lab rename hero-section "Landing hero"
bun run lab rm hero-section      # delete old previews
bun run lab open hero-section    # print the preview URL
```

You can also delete and create previews from the browser UI (dev server only).

## How it works

- **Vite 8 + React 19 + Tailwind 4** for instant startup and HMR.
- **File-based registry**: `import.meta.glob` discovers every `previews/*.tsx`.
- **Isolated iframes**: previews render in same-origin iframes so Tailwind breakpoints (`sm:`,
  `md:`, `lg:`) react to the chosen viewport, not the browser window.
- **Viewport switcher**: Mobile (390px), Tablet (768px), Desktop (1280px), and Full width.
- **Dev API**: `GET/POST/DELETE /api/lab/previews` powers in-browser create and delete.

## Scripts

| Command | Purpose |
| --- | --- |
| `bun run dev` | Start the lab on port 5173 |
| `bun run lab ...` | CLI for preview CRUD |
| `bun run build` | Typecheck and build production bundle |
| `bun run lint` | Biome lint and format check |
| `bun run typecheck` | TypeScript check |
| `bun test` | Unit tests |
