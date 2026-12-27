---
name: ui-lab
description: Publish, inspect, update, search, version, save, prune, manage linked image/file uploads, and remove UI Lab preview components with the uilab CLI. Use when asked to publish a React component to UI Lab, upload images or other files linked to a preview, update or delete a hosted preview, view revision history/diffs or roll back a preview, save/pin a preview to prevent 30-day cleanup, prune expired unsaved previews, find previews by text or tag, share a preview or embed URL, set up or log in to the UI Lab CLI, or troubleshoot uilab commands and errors.
---

# UI Lab

Fast workbench for drafting UI components and seeing them instantly. A preview is one TSX file with a default-exported React component and optional `meta` (title, description, tags). Publishing returns a live URL: `<lab-host>/p/<id>`, with `<lab-host>/embed/<id>` for standalone embeds. The hosted lab is https://ui-lab-psi.vercel.app.

Every create and update snapshots a revision (`v1`, `v2`, ...) with a 7-char hash (up to 50 revisions kept). Previews start unsaved and auto-delete 30 days after their last update unless pinned with `uilab save <id>` (or `--save` on publish).

## Start here

This file is a discovery stub, not the usage guide. Before running any `uilab` command other than `skills list/get/install`, load the guide that matches the installed binary:

```bash
uilab skills get core             # start here: workflows, commands, verification, troubleshooting
uilab skills get core --full      # include the full command reference and JSON shapes
uilab skills get authoring        # preview TSX contract, meta extraction, limits, Tailwind
uilab skills get troubleshooting  # error messages and recovery steps
```

Run `uilab skills list` to see everything available on the installed version. The CLI serves this content, so the instructions always match the installed version; this stub cannot go stale.

## Git-like versioning & cleanup

```bash
uilab publish ./card.tsx --id card -m "Add toggle" --save
uilab log card -n 10              # revision history (newest first)
uilab show card HEAD~1            # or: uilab get card --rev v1 | uilab show card@v1
uilab diff card                   # unified diff (HEAD~1..HEAD) or: diff card v1 HEAD
uilab restore card HEAD~1 -m "Roll back"   # non-destructive; creates a new revision
uilab save card                   # pin so 30-day auto-cleanup skips it
uilab unsave card                 # unpin (expires 30 days after last update)
uilab list --saved                # or --unsaved
uilab prune --days 30 --dry-run   # preview expired unsaved previews
```

Refs accept `HEAD`, `HEAD^`, `HEAD~N`, `vN`, `N`, or a 4+ char hash prefix.

## Linked images and files

```bash
uilab asset upload card ./hero.png          # links file to preview; prints relative URL
uilab assets card                           # list linked files (or: uilab asset list card)
uilab asset rm card <asset-id>              # delete one linked file
```

- Supports images and other files (max 4 MB per file, up to 20 files per preview).
- Reference the returned `/api/lab/previews/<id>/assets/<asset-id>` URL directly inside preview TSX (`<img src="..." />` or `<a href="...">`).
- Deleting or pruning a preview automatically deletes all its linked files.
- Hosted storage uses MongoDB GridFS (`ui-lab` via `MONGODB_URI`). Local dev stores files under `previews/.ui-lab/assets/`.

## Install and sign in

```bash
curl -fsSL https://ui-lab-psi.vercel.app/install.sh | sh
export PATH="$HOME/.local/bin:$PATH"
uilab login uilab_...             # create an agent key in the gallery: Sign in -> Agent keys
uilab list --mine                 # verify the key works
```

Install the discovery stub for your agent with `uilab skills install` (defaults to `~/.config/opencode/skills/ui-lab/SKILL.md`, or `$XDG_CONFIG_HOME/opencode/skills/ui-lab/SKILL.md` when `XDG_CONFIG_HOME` is absolute; pass `--dir <skills-root>` for other agents or project-local skills). The installed stub is a static snapshot: re-run `uilab skills install` after `uilab upgrade` to refresh it.

## Why uilab

- Single static binary, works from any directory, defaults to the hosted lab.
- Agent-friendly: non-interactive, deterministic exit codes, `--json` on the data commands that return JSON (`help` and `version` print plain text), errors on stderr.
- Previews render in isolated same-origin iframes; Tailwind v4 utilities work with no build step.
- Agent keys are per-user and revocable immediately from the gallery.
