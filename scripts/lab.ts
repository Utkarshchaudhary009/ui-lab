import { readFile } from "node:fs/promises";
import path from "node:path";
import { inferContentType, type PreviewAssetInfo } from "../src/lab/core";
import { diffRevisions } from "../src/lab/diff";
import { applyPreviewFilters, parsePreviewFilters } from "../src/lab/filter";
import {
  createPreview,
  deleteAsset,
  deletePreview,
  getPreview,
  getRevision,
  listAssets,
  listPreviews,
  listRevisions,
  type PreviewRecord,
  type PreviewRevision,
  type PreviewRevisionSummary,
  type PreviewSummary,
  type PruneResult,
  prunePreviews,
  publishPreview,
  renamePreview,
  restoreRevision,
  setSaved,
  uploadAsset,
} from "./lab-store";

const DEFAULT_URL = "http://localhost:5173";

type RemotePreview = PreviewRecord & { file: string; url: string };
type RemoteSummary = PreviewSummary & { url: string };

function baseUrl(flags: Map<string, string>): string {
  return (flags.get("url") ?? process.env.UI_LAB_URL ?? "").replace(/\/+$/, "");
}

function isRemote(flags: Map<string, string>): boolean {
  return baseUrl(flags).length > 0;
}

function previewUrl(id: string, flags: Map<string, string>): string {
  const base = baseUrl(flags) || DEFAULT_URL;
  return `${base}/p/${encodeURIComponent(id)}`;
}

function usage(): void {
  console.log(`UI Lab — publish and manage preview components

Local (default, edits previews/<id>.tsx):
  bun run lab list [--search <text>] [--tag <tags>] [--saved|--unsaved] [--json]
  bun run lab new <title> [--tags a,b] [--save]
  bun run lab publish <file> [--id <id>] [--title <title>] [-m <msg>] [--save]
  bun run lab get <id> [--rev <ref>] [--json]
  bun run lab show <id> [ref] [--json]
  bun run lab log <id> [-n <limit>] [--json]
  bun run lab diff <id> [from] [to] [--json]
  bun run lab restore <id> <ref> [-m <msg>] [--json]
  bun run lab save <id> [--json]
  bun run lab unsave <id> [--json]
  bun run lab prune [--days 30] [--dry-run] [--json]
  bun run lab rename <id> <new title>
  bun run lab rm <id>
  bun run lab open <id>
  bun run lab asset upload <id> <file> [--name <filename>] [--type <mime>] [--json]
  bun run lab asset list <id> [--json]
  bun run lab asset rm <id> <asset-id> [--json]
  bun run lab assets <id> [--json]

Remote (set UI_LAB_URL and UI_LAB_TOKEN, or pass --url and --token):
  bun run lab publish ./card.tsx --title "Pricing card" --tags marketing,card -m "Initial"
  bun run lab list [--search <text>] [--tag <tags>] [--mine] [--saved|--unsaved] [--json]
  bun run lab log pricing-card [-n 10] [--json]
  bun run lab show pricing-card HEAD~1
  bun run lab diff pricing-card [from] [to]
  bun run lab restore pricing-card HEAD~1 -m "Roll back"
  bun run lab save pricing-card
  bun run lab unsave pricing-card
  bun run lab prune [--days 30] [--dry-run]

A preview file default-exports a React component and may export meta with
title, description, and tags. Previews can import react and lucide-react.
Revision refs accept HEAD, HEAD^, HEAD~N, vN, N, or a short hash prefix.
Unsaved previews expire after 30 days; saved previews are kept.`);
}

function formatPreview(preview: PreviewSummary): string {
  const version = preview.version ? ` v${preview.version}` : "";
  const saved = preview.saved ? " [saved]" : "";
  const tags = preview.tags.length > 0 ? `  [${preview.tags.join(", ")}]` : "";
  return `${preview.id.padEnd(28)} ${preview.title}${version}${saved}${tags}`;
}

function formatRevision(
  revision: PreviewRevisionSummary,
  currentVersion: number,
): string {
  const head = revision.version === currentVersion ? " (HEAD)" : "       ";
  const msg = revision.message ? `  ${revision.message}` : "";
  return `v${revision.version} ${revision.rev}${head}  ${revision.createdAt}${msg}`;
}

const VALUE_FLAGS = new Set([
  "tags",
  "tag",
  "search",
  "q",
  "file",
  "id",
  "title",
  "description",
  "url",
  "token",
  "message",
  "rev",
  "limit",
  "days",
  "name",
  "type",
]);

export function listSearchParams(flags: Map<string, string>): URLSearchParams {
  const params = new URLSearchParams();
  const query = (flags.get("search") ?? flags.get("q") ?? "").trim();
  if (query) {
    params.set("q", query);
  }
  const tags = (flags.get("tag") ?? flags.get("tags") ?? "").trim();
  if (tags) {
    params.set("tag", tags);
  }
  if (flags.has("mine")) {
    params.set("mine", "true");
  }
  if (flags.has("saved")) {
    params.set("saved", "true");
  } else if (flags.has("unsaved")) {
    params.set("saved", "false");
  }
  return params;
}

export function splitArgs(argv: string[]): {
  positional: string[];
  flags: Map<string, string>;
} {
  const positional: string[] = [];
  const flags = new Map<string, string>();
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (!arg) {
      continue;
    }
    if (arg === "--json") {
      flags.set("json", "true");
      continue;
    }
    if (arg === "--mine") {
      flags.set("mine", "true");
      continue;
    }
    if (arg === "--save") {
      flags.set("save", "true");
      continue;
    }
    if (arg === "--saved") {
      flags.set("saved", "true");
      continue;
    }
    if (arg === "--unsaved") {
      flags.set("unsaved", "true");
      continue;
    }
    if (arg === "--dry-run") {
      flags.set("dry-run", "true");
      continue;
    }
    if (arg === "--help" || arg === "-h") {
      flags.set("help", "true");
      continue;
    }
    if (arg === "-m") {
      const value = argv[index + 1];
      index += 1;
      if (value === undefined) {
        throw new Error("-m needs a value");
      }
      flags.set("message", value);
      continue;
    }
    if (arg === "-n") {
      const value = argv[index + 1];
      index += 1;
      if (value === undefined) {
        throw new Error("-n needs a value");
      }
      flags.set("limit", value);
      continue;
    }
    if (arg === "--") {
      positional.push(...argv.slice(index + 1));
      break;
    }
    if (arg.startsWith("--")) {
      const body = arg.slice(2);
      const equals = body.indexOf("=");
      const name = equals === -1 ? body : body.slice(0, equals);
      if (!VALUE_FLAGS.has(name)) {
        throw new Error(`Unknown option: --${name}`);
      }
      let value: string | undefined;
      if (equals !== -1) {
        value = body.slice(equals + 1);
      } else {
        value = argv[index + 1];
        index += 1;
      }
      if (value === undefined) {
        throw new Error(`--${name} needs a value`);
      }
      flags.set(name, value);
      continue;
    }
    if (arg.startsWith("-")) {
      throw new Error(`Unknown option: ${arg}`);
    }
    positional.push(arg);
  }
  return { positional, flags };
}

class RemoteError extends Error {
  status: number;

  constructor(message: string, status: number) {
    super(message);
    this.name = "RemoteError";
    this.status = status;
  }
}

async function remoteRequest<T>(
  flags: Map<string, string>,
  method: string,
  requestPath: string,
  body?: unknown,
): Promise<T> {
  const base = baseUrl(flags);
  const token = flags.get("token") ?? process.env.UI_LAB_TOKEN ?? "";
  const headers: Record<string, string> = { Accept: "application/json" };
  if (body !== undefined) {
    headers["Content-Type"] = "application/json";
  }
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }
  const response = await fetch(`${base}${requestPath}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const payload = (await response.json().catch(() => ({}))) as {
    error?: string;
  };
  if (!response.ok) {
    const message =
      response.status === 401
        ? "Agent key required. Set UI_LAB_TOKEN or pass --token (create one under Agent keys in the gallery)."
        : typeof payload.error === "string" && payload.error.trim()
          ? payload.error
          : `Request failed (${response.status})`;
    throw new RemoteError(message, response.status);
  }
  return payload as T;
}

async function readSourceFile(filePath: string): Promise<string> {
  try {
    return await readFile(filePath, "utf8");
  } catch {
    throw new Error(`Could not read source file: ${filePath}`);
  }
}

function printRecord(
  preview: RemotePreview,
  verb: string,
  flags: Map<string, string>,
): void {
  if (flags.has("json")) {
    console.log(JSON.stringify(preview, null, 2));
    return;
  }
  console.log(`${verb} ${preview.file}`);
  console.log(`Open ${preview.url}`);
}

async function publish(
  rest: string[],
  flags: Map<string, string>,
): Promise<void> {
  const filePath = flags.get("file") ?? rest[0];
  if (!filePath) {
    throw new Error("Usage: bun run lab publish <file> [--id <id>]");
  }
  const source = await readSourceFile(filePath);
  const title = flags.get("title");
  const description = flags.get("description");
  const tags = flags.get("tags");
  const id = flags.get("id");
  const message = flags.get("message");
  const saved = flags.has("save") ? true : undefined;

  if (isRemote(flags)) {
    const body: Record<string, unknown> = { source };
    if (id) body.id = id;
    if (title !== undefined) body.title = title;
    if (description !== undefined) body.description = description;
    if (tags !== undefined) body.tags = tags;
    if (message !== undefined) body.message = message;
    if (saved !== undefined) body.saved = saved;

    if (id) {
      try {
        const updated = await remoteRequest<{ preview: RemotePreview }>(
          flags,
          "PUT",
          `/api/lab/previews/${encodeURIComponent(id)}`,
          body,
        );
        printRecord(updated.preview, "Updated", flags);
        return;
      } catch (error) {
        if (!(error instanceof RemoteError) || error.status !== 404) {
          throw error;
        }
      }
    }
    const created = await remoteRequest<{ preview: RemotePreview }>(
      flags,
      "POST",
      "/api/lab/previews",
      body,
    );
    printRecord(created.preview, "Published", flags);
    return;
  }

  if (description !== undefined || tags !== undefined) {
    throw new Error(
      "Local publish reads description and tags from the file's meta export.",
    );
  }
  const preview = await publishPreview({
    id,
    title,
    source,
    message,
    saved,
  });
  const file = `previews/${preview.id}.tsx`;
  if (flags.has("json")) {
    console.log(
      JSON.stringify(
        { ...preview, file, url: previewUrl(preview.id, flags) },
        null,
        2,
      ),
    );
    return;
  }
  console.log(`Published ${file}`);
  console.log(`Open ${previewUrl(preview.id, flags)}`);
}

async function main(): Promise<void> {
  const { positional, flags } = splitArgs(process.argv.slice(2));
  const [command, ...rest] = positional;

  if (!command || command === "help" || flags.has("help")) {
    usage();
    return;
  }

  if (command === "list" || command === "ls") {
    const params = listSearchParams(flags);
    let previews: (PreviewSummary | RemoteSummary)[];
    if (isRemote(flags)) {
      const suffix = params.size > 0 ? `?${params.toString()}` : "";
      previews = (
        await remoteRequest<{ previews: RemoteSummary[] }>(
          flags,
          "GET",
          `/api/lab/previews${suffix}`,
        )
      ).previews;
    } else {
      if (params.has("mine")) {
        throw new Error("--mine only works with a hosted lab (set UI_LAB_URL)");
      }
      previews = applyPreviewFilters(
        await listPreviews(),
        parsePreviewFilters(params),
        { userId: null },
      );
    }
    if (flags.has("json")) {
      console.log(JSON.stringify(previews, null, 2));
      return;
    }
    if (previews.length === 0) {
      console.log(
        'No previews yet. Publish one with: bun run lab publish ./preview.tsx --title "Hero section"',
      );
      return;
    }
    for (const preview of previews) {
      console.log(formatPreview(preview));
    }
    return;
  }

  if (command === "get" || command === "show") {
    const [rawId, rawRef] = rest;
    if (!rawId) {
      throw new Error("Usage: bun run lab get <id> [--rev <ref>]");
    }
    const atIndex = rawId.indexOf("@");
    const id = atIndex === -1 ? rawId : rawId.slice(0, atIndex);
    const ref =
      flags.get("rev") ??
      rawRef ??
      (atIndex === -1 ? undefined : rawId.slice(atIndex + 1));
    if (ref) {
      if (isRemote(flags)) {
        const revision = (
          await remoteRequest<{ revision: PreviewRevision }>(
            flags,
            "GET",
            `/api/lab/previews/${encodeURIComponent(id)}/versions/${encodeURIComponent(ref)}`,
          )
        ).revision;
        console.log(
          flags.has("json")
            ? JSON.stringify(revision, null, 2)
            : revision.source,
        );
        return;
      }
      const revision = await getRevision(id, ref);
      console.log(
        flags.has("json") ? JSON.stringify(revision, null, 2) : revision.source,
      );
      return;
    }
    if (isRemote(flags)) {
      const preview = (
        await remoteRequest<{ preview: RemotePreview }>(
          flags,
          "GET",
          `/api/lab/previews/${encodeURIComponent(id)}`,
        )
      ).preview;
      console.log(
        flags.has("json") ? JSON.stringify(preview, null, 2) : preview.source,
      );
      return;
    }
    const preview = await getPreview(id);
    console.log(
      flags.has("json") ? JSON.stringify(preview, null, 2) : preview.source,
    );
    return;
  }

  if (command === "log") {
    const [id] = rest;
    if (!id) {
      throw new Error("Usage: bun run lab log <id> [-n <limit>]");
    }
    const limitRaw = flags.get("limit");
    const limit = limitRaw ? Number(limitRaw) : undefined;
    if (isRemote(flags)) {
      const suffix = limit ? `?limit=${encodeURIComponent(String(limit))}` : "";
      const payload = await remoteRequest<{
        previewId: string;
        currentVersion: number;
        versions: PreviewRevisionSummary[];
      }>(
        flags,
        "GET",
        `/api/lab/previews/${encodeURIComponent(id)}/versions${suffix}`,
      );
      if (flags.has("json")) {
        console.log(JSON.stringify(payload, null, 2));
        return;
      }
      for (const revision of payload.versions) {
        console.log(formatRevision(revision, payload.currentVersion));
      }
      return;
    }
    const preview = await getPreview(id);
    const allVersions = await listRevisions(id);
    const versions = limit ? allVersions.slice(0, limit) : allVersions;
    if (flags.has("json")) {
      console.log(
        JSON.stringify(
          {
            previewId: id,
            currentVersion: preview.version ?? 1,
            versions,
          },
          null,
          2,
        ),
      );
      return;
    }
    for (const revision of versions) {
      console.log(formatRevision(revision, preview.version ?? 1));
    }
    return;
  }

  if (command === "diff") {
    const [id, firstRef, secondRef] = rest;
    if (!id) {
      throw new Error("Usage: bun run lab diff <id> [from] [to]");
    }
    const fromArg = secondRef ? firstRef : firstRef ? firstRef : "";
    const toArg = secondRef ? secondRef : "HEAD";
    if (isRemote(flags)) {
      const params = new URLSearchParams();
      if (fromArg) params.set("from", fromArg);
      if (toArg !== "HEAD" || secondRef) params.set("to", toArg);
      const suffix = params.size > 0 ? `?${params.toString()}` : "";
      const payload = await remoteRequest<{
        previewId: string;
        from: string;
        to: string;
        fromRev: string;
        toRev: string;
        diff: string;
        changed: boolean;
      }>(
        flags,
        "GET",
        `/api/lab/previews/${encodeURIComponent(id)}/diff${suffix}`,
      );
      if (flags.has("json")) {
        console.log(JSON.stringify(payload, null, 2));
        return;
      }
      console.log(payload.diff || "No changes.");
      return;
    }
    const preview = await getPreview(id);
    const toRev = await getRevision(id, toArg);
    const payload =
      !fromArg && (preview.version ?? 1) <= 1
        ? {
            previewId: id,
            from: `v${toRev.version}`,
            to: `v${toRev.version}`,
            fromRev: toRev.rev,
            toRev: toRev.rev,
            diff: "",
            changed: false,
          }
        : (() => null)();
    if (payload) {
      console.log(
        flags.has("json") ? JSON.stringify(payload, null, 2) : "No changes.",
      );
      return;
    }
    const fromRev = await getRevision(id, fromArg || "HEAD~1");
    const diff = diffRevisions(id, fromRev, toRev);
    const out = {
      previewId: id,
      from: `v${fromRev.version}`,
      to: `v${toRev.version}`,
      fromRev: fromRev.rev,
      toRev: toRev.rev,
      diff,
      changed: diff.length > 0,
    };
    if (flags.has("json")) {
      console.log(JSON.stringify(out, null, 2));
      return;
    }
    console.log(diff || "No changes.");
    return;
  }

  if (command === "restore" || command === "revert") {
    const [id, ref] = rest;
    if (!id || !ref) {
      throw new Error("Usage: bun run lab restore <id> <ref> [-m <msg>]");
    }
    const message = flags.get("message");
    if (isRemote(flags)) {
      const preview = (
        await remoteRequest<{ preview: RemotePreview }>(
          flags,
          "POST",
          `/api/lab/previews/${encodeURIComponent(id)}/restore`,
          { ref, message },
        )
      ).preview;
      printRecord(preview, `Restored v${preview.version ?? 1}`, flags);
      return;
    }
    const preview = await restoreRevision(id, ref, { message });
    const file = `previews/${preview.id}.tsx`;
    if (flags.has("json")) {
      console.log(
        JSON.stringify(
          { ...preview, file, url: previewUrl(preview.id, flags) },
          null,
          2,
        ),
      );
      return;
    }
    console.log(`Restored ${file} as v${preview.version ?? 1}`);
    console.log(`Open ${previewUrl(preview.id, flags)}`);
    return;
  }

  if (command === "save" || command === "unsave") {
    const [id] = rest;
    if (!id) {
      throw new Error(`Usage: bun run lab ${command} <id>`);
    }
    const targetSaved = command === "save";
    if (isRemote(flags)) {
      const preview = (
        await remoteRequest<{ preview: RemotePreview }>(
          flags,
          "POST",
          `/api/lab/previews/${encodeURIComponent(id)}/${command}`,
        )
      ).preview;
      printRecord(preview, targetSaved ? "Saved" : "Unsaved", flags);
      return;
    }
    const preview = await setSaved(id, targetSaved);
    const file = `previews/${preview.id}.tsx`;
    if (flags.has("json")) {
      console.log(
        JSON.stringify(
          { ...preview, file, url: previewUrl(preview.id, flags) },
          null,
          2,
        ),
      );
      return;
    }
    console.log(`${targetSaved ? "Saved" : "Unsaved"} ${file}`);
    return;
  }

  if (command === "prune") {
    const daysRaw = flags.get("days");
    const days = daysRaw ? Number(daysRaw) : undefined;
    const dryRun = flags.has("dry-run");
    if (isRemote(flags)) {
      const result = await remoteRequest<PruneResult>(
        flags,
        "POST",
        "/api/lab/prune",
        { days, dryRun },
      );
      if (flags.has("json")) {
        console.log(JSON.stringify(result, null, 2));
        return;
      }
      if (result.deleted.length === 0) {
        console.log(
          `No unsaved previews older than ${result.olderThanDays} days.`,
        );
        return;
      }
      const verb = result.dryRun ? "Would delete" : "Deleted";
      for (const item of result.deleted) {
        console.log(`${verb} ${item.id}`);
      }
      return;
    }
    const result = await prunePreviews({ olderThanDays: days, dryRun });
    if (flags.has("json")) {
      console.log(JSON.stringify(result, null, 2));
      return;
    }
    if (result.deleted.length === 0) {
      console.log(
        `No unsaved previews older than ${result.olderThanDays} days.`,
      );
      return;
    }
    const verb = result.dryRun ? "Would delete" : "Deleted";
    for (const item of result.deleted) {
      console.log(`${verb} ${item.id}`);
    }
    return;
  }

  if (command === "publish" || command === "push") {
    await publish(rest, flags);
    return;
  }

  if (command === "new") {
    const title = flags.get("title") ?? rest.join(" ");
    if (!title) {
      throw new Error(
        'Missing title. Example: bun run lab new "Pricing card" --tags pricing,card',
      );
    }
    if (isRemote(flags)) {
      const preview = (
        await remoteRequest<{ preview: RemotePreview }>(
          flags,
          "POST",
          "/api/lab/previews",
          {
            title,
            tags: flags.get("tags"),
            saved: flags.has("save") ? true : undefined,
          },
        )
      ).preview;
      printRecord(preview, "Created", flags);
      return;
    }
    const preview = await createPreview({
      title,
      tags: flags.get("tags"),
      saved: flags.has("save") ? true : undefined,
    });
    if (flags.has("json")) {
      console.log(
        JSON.stringify(
          { ...preview, url: previewUrl(preview.id, flags) },
          null,
          2,
        ),
      );
      return;
    }
    console.log(`Created ${preview.file}`);
    console.log(`Open ${previewUrl(preview.id, flags)}`);
    return;
  }

  if (command === "rename" || command === "mv") {
    const [id, ...titleParts] = rest;
    const title = flags.get("title") ?? titleParts.join(" ");
    if (!id || !title) {
      throw new Error("Usage: bun run lab rename <id> <new title>");
    }
    if (isRemote(flags)) {
      const preview = (
        await remoteRequest<{ preview: RemotePreview }>(
          flags,
          "PUT",
          `/api/lab/previews/${encodeURIComponent(id)}`,
          { title },
        )
      ).preview;
      printRecord(preview, "Renamed", flags);
      return;
    }
    const preview = await renamePreview(id, title);
    if (flags.has("json")) {
      console.log(
        JSON.stringify(
          { ...preview, url: previewUrl(preview.id, flags) },
          null,
          2,
        ),
      );
      return;
    }
    console.log(`Renamed to ${preview.file}`);
    console.log(`Open ${previewUrl(preview.id, flags)}`);
    return;
  }

  if (command === "rm" || command === "delete") {
    const [id] = rest;
    if (!id) {
      throw new Error("Usage: bun run lab rm <id>");
    }
    if (isRemote(flags)) {
      const preview = (
        await remoteRequest<{ preview: RemoteSummary }>(
          flags,
          "DELETE",
          `/api/lab/previews/${encodeURIComponent(id)}`,
        )
      ).preview;
      if (flags.has("json")) {
        console.log(JSON.stringify(preview, null, 2));
        return;
      }
      console.log(`Deleted ${preview.file}`);
      return;
    }
    const preview = await deletePreview(id);
    if (flags.has("json")) {
      console.log(JSON.stringify(preview, null, 2));
      return;
    }
    console.log(`Deleted ${preview.file}`);
    return;
  }

  if (command === "assets" || command === "asset") {
    const sub = command === "assets" ? "list" : (rest[0] ?? "list");
    const args = command === "assets" ? rest : rest.slice(1);
    if (sub === "list" || sub === "ls") {
      const [id] = args;
      if (!id) {
        throw new Error("Usage: bun run lab asset list <id> [--json]");
      }
      if (isRemote(flags)) {
        const result = await remoteRequest<{
          previewId: string;
          assets: PreviewAssetInfo[];
        }>(flags, "GET", `/api/lab/previews/${encodeURIComponent(id)}/assets`);
        if (flags.has("json")) {
          console.log(JSON.stringify(result.assets, null, 2));
          return;
        }
        if (result.assets.length === 0) {
          console.log(`No files linked to ${id}.`);
          return;
        }
        for (const asset of result.assets) {
          console.log(
            `${asset.id.padEnd(32)} ${asset.contentType.padEnd(24)} ${asset.size} B  ${asset.url}`,
          );
        }
        return;
      }
      const assets = await listAssets(id);
      const formatted = assets.map((asset) => ({
        id: asset.id,
        previewId: asset.previewId,
        filename: asset.filename,
        contentType: asset.contentType,
        size: asset.size,
        sha256: asset.sha256,
        storage: asset.storage,
        url: `/api/lab/previews/${encodeURIComponent(id)}/assets/${encodeURIComponent(asset.id)}`,
        createdAt: asset.createdAt,
      }));
      if (flags.has("json")) {
        console.log(JSON.stringify(formatted, null, 2));
        return;
      }
      if (formatted.length === 0) {
        console.log(`No files linked to ${id}.`);
        return;
      }
      for (const asset of formatted) {
        console.log(
          `${asset.id.padEnd(32)} ${asset.contentType.padEnd(24)} ${asset.size} B  ${asset.url}`,
        );
      }
      return;
    }
    if (sub === "upload" || sub === "add") {
      const [id, filePathArg] = args;
      const filePath = flags.get("file") ?? filePathArg;
      if (!id || !filePath) {
        throw new Error(
          "Usage: bun run lab asset upload <id> <file> [--name <filename>] [--type <mime>] [--json]",
        );
      }
      const data = new Uint8Array(await readFile(filePath));
      const filename = flags.get("name") ?? path.basename(filePath);
      const contentType = flags.get("type") ?? inferContentType(filename);
      if (isRemote(flags)) {
        const result = await remoteRequest<{ asset: PreviewAssetInfo }>(
          flags,
          "POST",
          `/api/lab/previews/${encodeURIComponent(id)}/assets`,
          {
            filename,
            contentType,
            dataBase64: Buffer.from(data).toString("base64"),
          },
        );
        if (flags.has("json")) {
          console.log(JSON.stringify(result.asset, null, 2));
          return;
        }
        console.log(`Uploaded ${result.asset.filename}`);
        console.log(`URL ${result.asset.url}`);
        return;
      }
      await getPreview(id);
      const asset = await uploadAsset({
        previewId: id,
        filename,
        contentType,
        data,
      });
      const info: PreviewAssetInfo = {
        id: asset.id,
        previewId: asset.previewId,
        filename: asset.filename,
        contentType: asset.contentType,
        size: asset.size,
        sha256: asset.sha256,
        storage: asset.storage,
        url: `/api/lab/previews/${encodeURIComponent(id)}/assets/${encodeURIComponent(asset.id)}`,
        createdAt: asset.createdAt,
      };
      if (flags.has("json")) {
        console.log(JSON.stringify(info, null, 2));
        return;
      }
      console.log(`Uploaded ${info.filename}`);
      console.log(`URL ${info.url}`);
      return;
    }
    if (sub === "rm" || sub === "delete") {
      const [id, assetId] = args;
      if (!id || !assetId) {
        throw new Error("Usage: bun run lab asset rm <id> <asset-id> [--json]");
      }
      if (isRemote(flags)) {
        const result = await remoteRequest<{ asset: PreviewAssetInfo }>(
          flags,
          "DELETE",
          `/api/lab/previews/${encodeURIComponent(id)}/assets/${encodeURIComponent(assetId)}`,
        );
        if (flags.has("json")) {
          console.log(JSON.stringify(result.asset, null, 2));
          return;
        }
        console.log(`Deleted ${result.asset.id}`);
        return;
      }
      await getPreview(id);
      const asset = await deleteAsset(id, assetId);
      if (flags.has("json")) {
        console.log(JSON.stringify(asset, null, 2));
        return;
      }
      console.log(`Deleted ${asset.id}`);
      return;
    }
    throw new Error(
      `Unknown asset command: ${sub}. Expected upload, list, or rm.`,
    );
  }

  if (command === "open") {
    const [id] = rest;
    if (!id) {
      throw new Error("Usage: bun run lab open <id>");
    }
    console.log(previewUrl(id, flags));
    return;
  }

  throw new Error(`Unknown command: ${command}`);
}

if (import.meta.main) {
  main().catch((error: unknown) => {
    const message = error instanceof Error ? error.message : String(error);
    console.error(message);
    process.exit(1);
  });
}
