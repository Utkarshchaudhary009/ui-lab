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

## Install the standalone CLI

```bash
curl -fsSL https://ui-lab-psi.vercel.app/install.sh | sh
export PATH="$HOME/.local/bin:$PATH"
```

Create an agent key in the hosted gallery (**Sign in** → **Agent keys**) and save it once:

```bash
uilab login uilab_...
```

`uilab` defaults to the hosted lab, works from any directory, and updates in place with
`uilab upgrade`:

```bash
uilab publish ./card.tsx --title "Pricing card" --tags marketing,card
uilab get pricing-card
uilab list --search pricing --tag marketing --mine
uilab rename pricing-card "Plans and pricing"
uilab rm pricing-card
uilab open pricing-card
```

Pass `--json` for machine-readable output. `--url`/`UI_LAB_URL` and `--token`/`UI_LAB_TOKEN`
override the saved defaults; the saved config lives at `~/.config/ui-lab/uilab.config.json` (or
`$XDG_CONFIG_HOME/ui-lab/uilab.config.json` when `XDG_CONFIG_HOME` is absolute). Release binaries are
built for Linux x64, Linux arm64, and macOS arm64 from `cli/` and published as the latest GitHub
Release.

### Agent skill

The CLI serves its own agent guides so they always match the installed binary:

```bash
uilab skills list                 # core, authoring, troubleshooting
uilab skills get core             # start-here workflows and commands
uilab skills get core --full      # full command, option, JSON, and limit reference
uilab skills install              # write the discovery SKILL.md for agents
```

`uilab skills install` writes `~/.config/opencode/skills/ui-lab/SKILL.md`; pass `--dir <skills-root>`
to target another agent's skills directory or a project's `.opencode/skills`. When `XDG_CONFIG_HOME` is
absolute, the stub is written under `$XDG_CONFIG_HOME/opencode/skills/ui-lab/SKILL.md` instead. The
repository keeps a copy at `.opencode/skills/ui-lab/SKILL.md`.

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

Prefer `uilab` above for hosted work. The repo CLI `bun run lab` remains the local preview editor and
can also publish remotely. Set your lab URL and an agent key:

```bash
export UI_LAB_URL=https://ui-lab-psi.vercel.app
export UI_LAB_TOKEN=uilab_...
```

Sign in to the hosted lab in a browser, click **Agent keys**, and create a key. The token is shown
once; copy it to `UI_LAB_TOKEN` (or pass `--token`). Keys act as your user, can be shared with an
agent, and stop working as soon as you revoke them.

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

Give an agent the hosted lab and a prompt:

> Install the UI Lab CLI with `curl -fsSL https://ui-lab-psi.vercel.app/install.sh | sh` and
> `export PATH="$HOME/.local/bin:$PATH"`, then run `uilab login <token>` with the agent key. Publish components with
> `uilab publish ./file.tsx --title "..." --tags a,b` and reply with the printed `Open` URL. Use
> `uilab list --search "hero" --tag landing --mine` to find previews, `uilab get <id>` to read a
> preview, and `uilab rm <id>` to clean up old experiments. Previews default-export a React
> component, may export `meta` (title, description, tags), and can import `react` and `lucide-react`.

Repository CLI remote commands (`bun run lab`; all non-interactive, add `--json` to list/get/publish/new/rename/rm for machine output):

```bash
bun run lab list
bun run lab list --search "hero card" --tag landing,hero --mine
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
`Authorization: Bearer $UI_LAB_TOKEN` (an agent key from **Agent keys**, or a signed-in Clerk
session token). Previews you create are owned by your account; previews without an owner are public
and can be claimed by signing in and editing them. All responses are JSON; errors are `{ "error": ... }`.

| Method | Path | Purpose |
| --- | --- | --- |
| `GET` | `/api/lab/config` | `{ "requiresAuth": true, "authProvider": "clerk" }` |
| `GET` | `/api/lab/previews` | `{ "previews": [{ id, title, description?, tags, file, updatedAt, url, canManage }] }`; query `q`, `tag`/`tags`, `mine=true` |
| `POST` | `/api/lab/previews` | Create; body `{ title?, description?, tags?, source?, id? }` |
| `GET` | `/api/lab/previews/:id` | `{ "preview": { ..., source, url } }` |
| `PUT` | `/api/lab/previews/:id` | Update any of `{ title, description, tags, source }`; `description: ""` clears |
| `DELETE` | `/api/lab/previews/:id` | Delete |
| `GET` | `/api/lab/keys` | List your agent keys (browser session only) |
| `POST` | `/api/lab/keys` | Create an agent key; `{ name? }` → `{ key, token }` (token shown once) |
| `DELETE` | `/api/lab/keys/:id` | Revoke an agent key (browser session only) |
| `POST` | `/api/mcp` | Streamable HTTP MCP endpoint (Bearer agent key) |

```bash
# Publish a component and get its URL
jq -n --rawfile source ./card.tsx \
  '{ title: "Pricing card", tags: ["marketing", "card"], source: $source }' |
  curl -fsS -X POST "$UI_LAB_URL/api/lab/previews" \
    -H "Authorization: Bearer $UI_LAB_TOKEN" \
    -H "Content-Type: application/json" \
    -d @-

# List, search, filter, inspect, update, delete
curl -fsS "$UI_LAB_URL/api/lab/previews"
curl -fsS "$UI_LAB_URL/api/lab/previews?q=landing+hero&tag=landing,hero"
curl -fsS "$UI_LAB_URL/api/lab/previews?mine=true" \
  -H "Authorization: Bearer $UI_LAB_TOKEN"
curl -fsS "$UI_LAB_URL/api/lab/previews/pricing-card"
curl -fsS -X PUT "$UI_LAB_URL/api/lab/previews/pricing-card" \
  -H "Authorization: Bearer $UI_LAB_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"title":"Pricing v2"}'
curl -fsS -X DELETE "$UI_LAB_URL/api/lab/previews/pricing-card" \
  -H "Authorization: Bearer $UI_LAB_TOKEN"
```

## MCP, OpenAPI, and discovery

Agents can discover UI Lab from the hosted origin:

- `GET /openapi.json`: OpenAPI 3.1 spec for previews, keys, and MCP.
- `GET /.well-known/poppy.json`: Poppy discovery document.
- `GET /.well-known/mcp/server-card.json`: MCP server card.
- `GET /.well-known/oauth-protected-resource` and
  `/.well-known/oauth-protected-resource/api/mcp`: protected-resource metadata.

The MCP endpoint is `POST <lab-host>/api/mcp` using Streamable HTTP. Authenticate with an agent key:
`Authorization: Bearer $UI_LAB_TOKEN`. Tools: `list_previews` (optional `query`, `tags`, `mine`
filters), `get_preview`, `publish_preview` (creates, or updates when `id` exists), `update_preview`,
`delete_preview`, and `open_preview`. `open_preview` returns the preview and embed URLs without
opening a browser.

List search and filter semantics (REST, CLI, and MCP use the same rules):

- `q` / `query` / `--search`: space-separated terms; every term must appear in the preview's id,
  title, description, or tags (case-insensitive).
- `tag` / `tags` / `--tag`: require every listed tag (comma-separated or repeated query params).
- `mine=true` / `--mine`: only previews owned by the authenticated caller.

## How it works

- **Vite 8 + React 19 + Tailwind 4** for local dev; the production build is hosted on Vercel.
- **Runtime TSX**: preview sources are fetched from `/api/lab/previews/:id`, compiled in the browser
  with `sucrase`, and evaluated with a tiny import map (`react`, `lucide-react`). `@tailwindcss/browser`
  compiles the preview's utility classes in production.
- **Isolated iframes**: previews render in same-origin iframes so Tailwind breakpoints (`sm:`, `md:`,
  `lg:`) react to the chosen viewport, not the browser window.
- **Viewport switcher**: Mobile (390px), Tablet (768px), Desktop (1280px), and Full width.
- **Auth**: Clerk (`@clerk/react` in the browser, `@clerk/backend` on the server) signs users in.
  Previews store an `ownerId` (Clerk user id) and only the owner can change or delete them. Agent keys
  are opaque `uilab_<id>_<secret>` tokens generated by UI Lab; only an HMAC-SHA256 hash keyed by
  `LAB_KEY_HASH_SECRET` is stored in MongoDB (`agent_keys`), so revoking the record cuts off access
  immediately. Browser API calls send the Clerk session token; agents send an agent key as
  `Authorization: Bearer <key>`.
- **Hosted storage**: `server/mongo-store.ts` keeps previews in the `previews` collection and agent
  keys in `agent_keys`, both in the `ui-lab` database in MongoDB Atlas via `MONGODB_URI`. If
  `MONGODB_URI` is unset, `server/github-store.ts` falls back to `lab.json` on the `lab-data` branch
  of `LAB_GITHUB_REPO` (agent keys are unavailable without MongoDB).
- **Env**: `MONGODB_URI` (injected by the Vercel MongoDB Atlas integration), optional
  `LAB_MONGODB_DB` (default `ui-lab`), `CLERK_SECRET_KEY`,
  `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY`, and `LAB_KEY_HASH_SECRET` (required for agent keys);
  GitHub fallback uses `LAB_GITHUB_REPO`, `LAB_GITHUB_TOKEN`,
  optional `LAB_DATA_BRANCH` (default `lab-data`) and `LAB_DATA_PATH` (default `lab.json`). Vercel
  deploys are disabled for the `lab-data` branch in `vercel.json`.
- **Browser editing**: sign in with Clerk in the gallery to create, edit, and delete your previews.
  Open **Agent keys** to create or revoke keys for CLI and MCP use. Embed and preview URLs stay
  readable without signing in.

## Scripts

| Command | Purpose |
| --- | --- |
| `bun run dev` | Start the lab on port 5173 |
| `bun run lab ...` | CLI for local or hosted preview CRUD |
| `bun run build` | Typecheck and build production bundle |
| `bun run lint` | Biome lint and format check |
| `bun run typecheck` | TypeScript check |
| `bun test` | Unit tests |

The standalone `uilab` CLI is written in Blood under `cli/` and tested and released by
`.github/workflows/cli.yml`.
