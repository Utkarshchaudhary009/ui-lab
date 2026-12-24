# UI Lab

A fast workbench for drafting UI components and seeing them instantly, locally or hosted. AI agents
and humans publish React components; each one gets a live URL they can open, inspect at mobile,
tablet, and desktop widths, rename, and delete without touching the real app.

Production: <https://ui-lab-psi.vercel.app>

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
export const meta = {
  title: "Pricing card",
  description: "Plan card with billing toggle",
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

## Publish to the hosted lab

The hosted lab stores previews in MongoDB Atlas (provisioned through Vercel Marketplace), so
publishing is instant and does not trigger a redeploy. Each preview gets a stable URL:

- View: `https://<lab-host>/p/<id>`
- Standalone embed: `https://<lab-host>/embed/<id>`

Set your lab URL and write token (use the values from the deployed project; the local checkout keeps
yours in `.env.local`):

```bash
export UI_LAB_URL=https://ui-lab-psi.vercel.app
export UI_LAB_TOKEN=lab_...
```

Publish or update a component file:

```bash
bun run lab publish ./card.tsx --title "Pricing card" --tags marketing,card
# prints: Published previews/pricing-card.tsx
#         Open https://<lab-host>/p/pricing-card

bun run lab publish ./card.tsx --id pricing-card   # update that preview's source
```

`publish` reads `meta` from the source when `--title`, `--description`, or `--tags` are omitted. Pass
`--id` to update an existing preview; omit it to create a new one. Previews can import `react` and
`lucide-react`, and use any Tailwind CSS classes (compiled in the browser at view time).

## Let an AI agent manage it

Give an agent the hosted URL, token, and this prompt:

> Publish UI previews to UI Lab with `bun run lab publish ./file.tsx --title "..." --tags a,b` using
> the `UI_LAB_URL` and `UI_LAB_TOKEN` environment variables. Reply with the printed `Open` URL. Use
> `bun run lab get <id>` to read a preview and `bun run lab rm <id>` to clean up old experiments.
> Previews default-export a React component, may export `meta` (title, description, tags), and can
> import `react` and `lucide-react`.

Remote CLI commands (all non-interactive; add `--json` for machine output):

```bash
bun run lab list
bun run lab list --json
bun run lab get pricing-card
bun run lab publish ./card.tsx --title "Pricing card" --tags marketing,card
bun run lab publish ./card.tsx --id pricing-card
bun run lab rename pricing-card "Plans and pricing"
bun run lab rm pricing-card
bun run lab open pricing-card
```

Local-only commands edit `previews/*.tsx` directly:

```bash
bun run lab list
bun run lab new "Hero section" --tags landing
bun run lab publish ./card.tsx --id hero-section
bun run lab rename hero-section "Landing hero"
bun run lab rm hero-section
```

## HTTP API

Replace `<lab-host>` and set `UI_LAB_TOKEN` for mutations. Reads are public; writes need
`Authorization: Bearer $UI_LAB_TOKEN`. All responses are JSON.

| Method | Path | Purpose |
| --- | --- | --- |
| `GET` | `/api/lab/config` | `{ "requiresAuth": true }` |
| `GET` | `/api/lab/previews` | `{ "previews": [{ id, title, description?, tags, file, updatedAt, url }] }` |
| `POST` | `/api/lab/previews` | Create; body `{ title?, description?, tags?, source?, id? }` |
| `GET` | `/api/lab/previews/:id` | `{ "preview": { ..., source, url } }` |
| `PUT` | `/api/lab/previews/:id` | Update any of `{ title, description, tags, source }`; `description: ""` clears |
| `DELETE` | `/api/lab/previews/:id` | Delete |

```bash
# Publish a component and get its URL
jq -n --rawfile source ./card.tsx \
  '{ title: "Pricing card", tags: ["marketing", "card"], source: $source }' |
  curl -fsS -X POST "$UI_LAB_URL/api/lab/previews" \
    -H "Authorization: Bearer $UI_LAB_TOKEN" \
    -H "Content-Type: application/json" \
    -d @-

# List, inspect, update, delete
curl -fsS "$UI_LAB_URL/api/lab/previews"
curl -fsS "$UI_LAB_URL/api/lab/previews/pricing-card"
curl -fsS -X PUT "$UI_LAB_URL/api/lab/previews/pricing-card" \
  -H "Authorization: Bearer $UI_LAB_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"title":"Pricing v2"}'
curl -fsS -X DELETE "$UI_LAB_URL/api/lab/previews/pricing-card" \
  -H "Authorization: Bearer $UI_LAB_TOKEN"
```

## How it works

- **Vite 8 + React 19 + Tailwind 4** for local dev; the production build is hosted on Vercel.
- **Runtime TSX**: preview sources are fetched from `/api/lab/previews/:id`, compiled in the browser
  with `sucrase`, and evaluated with a tiny import map (`react`, `lucide-react`). `@tailwindcss/browser`
  compiles the preview's utility classes in production.
- **Isolated iframes**: previews render in same-origin iframes so Tailwind breakpoints (`sm:`, `md:`,
  `lg:`) react to the chosen viewport, not the browser window.
- **Viewport switcher**: Mobile (390px), Tablet (768px), Desktop (1280px), and Full width.
- **Hosted storage**: `server/mongo-store.ts` keeps previews in the `previews` collection of the
  `ui-lab` database in MongoDB Atlas via `MONGODB_URI`; `api/lab/*` exposes CRUD with bearer-token
  auth via `LAB_WRITE_TOKEN`. If `MONGODB_URI` is unset, `server/github-store.ts` falls back to
  `lab.json` on the `lab-data` branch of `LAB_GITHUB_REPO`.
- **Env**: `MONGODB_URI` (injected by the Vercel MongoDB Atlas integration), optional
  `LAB_MONGODB_DB` (default `ui-lab`), `LAB_WRITE_TOKEN`; GitHub fallback uses `LAB_GITHUB_REPO`,
  `LAB_GITHUB_TOKEN`, optional `LAB_DATA_BRANCH` (default `lab-data`) and `LAB_DATA_PATH` (default
  `lab.json`). Vercel deploys are disabled for the `lab-data` branch in `vercel.json`.
- **Browser editing**: on the hosted lab, click **Add token** and paste `UI_LAB_TOKEN` to create and
  delete previews from the gallery. Use **Change token** to replace or remove a rejected token; the
  token stays in that browser's localStorage.

## Scripts

| Command | Purpose |
| --- | --- |
| `bun run dev` | Start the lab on port 5173 |
| `bun run lab ...` | CLI for local or hosted preview CRUD |
| `bun run build` | Typecheck and build production bundle |
| `bun run lint` | Biome lint and format check |
| `bun run typecheck` | TypeScript check |
| `bun test` | Unit tests |
