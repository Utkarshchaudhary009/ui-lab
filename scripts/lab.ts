import { readFile } from "node:fs/promises";
import { applyPreviewFilters, parsePreviewFilters } from "../src/lab/filter";
import {
  createPreview,
  deletePreview,
  getPreview,
  listPreviews,
  type PreviewRecord,
  type PreviewSummary,
  publishPreview,
  renamePreview,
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
  bun run lab list [--search <text>] [--tag <tags>] [--json]
  bun run lab new <title> [--tags a,b]
  bun run lab publish <file> [--id <id>] [--title <title>]
  bun run lab rename <id> <new title>
  bun run lab rm <id>
  bun run lab get <id> [--json]
  bun run lab open <id>

Remote (set UI_LAB_URL and UI_LAB_TOKEN, or pass --url and --token):
  bun run lab publish ./card.tsx --title "Pricing card" --tags marketing,card
  bun run lab publish ./card.tsx --id pricing-card
  bun run lab list [--search <text>] [--tag <tags>] [--mine] [--json]
  bun run lab get pricing-card [--json]
  bun run lab rename pricing-card "New title"
  bun run lab rm pricing-card
  bun run lab open pricing-card

A preview file default-exports a React component and may export meta with
title, description, and tags. Previews can import react and lucide-react.`);
}

function formatPreview(preview: PreviewSummary): string {
  const tags = preview.tags.length > 0 ? `  [${preview.tags.join(", ")}]` : "";
  return `${preview.id.padEnd(28)} ${preview.title}${tags}`;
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
    if (arg === "--help" || arg === "-h") {
      flags.set("help", "true");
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
        : (payload.error ?? `Request failed (${response.status})`);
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

  if (isRemote(flags)) {
    const body: Record<string, unknown> = { source };
    if (id) body.id = id;
    if (title !== undefined) body.title = title;
    if (description !== undefined) body.description = description;
    if (tags !== undefined) body.tags = tags;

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
    const [id] = rest;
    if (!id) {
      throw new Error("Usage: bun run lab get <id>");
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
          },
        )
      ).preview;
      printRecord(preview, "Created", flags);
      return;
    }
    const preview = await createPreview({ title, tags: flags.get("tags") });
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
