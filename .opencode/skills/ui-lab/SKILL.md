---
name: ui-lab
description: Publish, inspect, update, search, and remove UI Lab preview components with the uilab CLI. Use when asked to publish a React component to UI Lab, update or delete a hosted preview, find previews by text or tag, share a preview or embed URL, set up or log in to the UI Lab CLI, or troubleshoot uilab commands and errors.
---

# UI Lab

Fast workbench for drafting UI components and seeing them instantly. A preview is one TSX file with a default-exported React component and optional `meta` (title, description, tags). Publishing returns a live URL: `<lab-host>/p/<id>`, with `<lab-host>/embed/<id>` for standalone embeds. The hosted lab is https://ui-lab-psi.vercel.app.

## Start here

This file is a discovery stub, not the usage guide. Before running any `uilab` command other than `skills list/get/install`, load the guide that matches the installed binary:

```bash
uilab skills get core             # start here: workflows, commands, verification, troubleshooting
uilab skills get core --full      # include the full command reference and JSON shapes
uilab skills get authoring        # preview TSX contract, meta extraction, limits, Tailwind
uilab skills get troubleshooting  # error messages and recovery steps
```

Run `uilab skills list` to see everything available on the installed version. The CLI serves this content, so the instructions always match the installed version; this stub cannot go stale.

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
