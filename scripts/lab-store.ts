import { mkdir, readdir, readFile, unlink, writeFile } from "node:fs/promises";
import path from "node:path";
import { humanizeId, slugify } from "../src/lab/text.ts";

export const PREVIEW_ID_PATTERN = /^[a-z0-9][a-z0-9-]*$/;

export const PREVIEWS_DIR = path.resolve(import.meta.dirname, "..", "previews");

export class LabError extends Error {
  status: number;

  constructor(message: string, status = 400) {
    super(message);
    this.name = "LabError";
    this.status = status;
  }
}

export type PreviewSummary = {
  id: string;
  title: string;
  tags: string[];
  file: string;
};

export function validateId(id: string): string {
  if (!PREVIEW_ID_PATTERN.test(id)) {
    throw new LabError(`Invalid preview id: ${JSON.stringify(id)}`, 400);
  }
  return id;
}

export function previewPath(id: string, dir: string = PREVIEWS_DIR): string {
  validateId(id);
  const resolved = path.resolve(dir, `${id}.tsx`);
  if (!resolved.startsWith(`${path.resolve(dir)}${path.sep}`)) {
    throw new LabError("Preview path escapes previews directory", 400);
  }
  return resolved;
}

export function templateFor(id: string, title: string, tags: string[]): string {
  const tagList =
    tags.length > 0
      ? `[${tags.map((tag) => JSON.stringify(tag)).join(", ")}]`
      : "[]";
  return `import type { PreviewMeta } from "../src/lab/preview-types";

export const meta: PreviewMeta = {
  title: ${JSON.stringify(title)},
  tags: ${tagList},
};

export default function Preview() {
  return (
    <div className="mx-auto max-w-3xl p-8">
      <h1 className="text-3xl font-semibold tracking-tight text-slate-900">{${JSON.stringify(title)}}</h1>
      <p className="mt-2 text-slate-600">
        Edit <code className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-sm">previews/${id}.tsx</code> and save.
      </p>
    </div>
  );
}
`;
}

export type PreviewMetadata = {
  title: string;
  description: string | undefined;
  tags: string[];
};

function parseStringLiteral(literal: string): string | undefined {
  try {
    return literal.startsWith('"')
      ? (JSON.parse(literal) as string)
      : literal.slice(1, -1);
  } catch {
    return undefined;
  }
}

function extractStringField(
  source: string,
  field: "title" | "description",
): string | undefined {
  const match = source.match(
    new RegExp(
      `${field}\\s*:\\s*("(?:[^"\\\\]|\\\\.)*"|'(?:[^'\\\\]|\\\\.)*')`,
    ),
  );
  const literal = match?.[1];
  return literal ? parseStringLiteral(literal) : undefined;
}

function extractTags(source: string): string[] {
  const match = source.match(/tags\s*:\s*\[([^\]]*)\]/);
  if (!match?.[1]) {
    return [];
  }
  return [...match[1].matchAll(/"([^"]*)"|'([^']*)'/g)]
    .map((item) => item[1] ?? item[2] ?? "")
    .filter(Boolean);
}

export function parsePreviewMeta(source: string, id: string): PreviewMetadata {
  return {
    title: extractStringField(source, "title") ?? humanizeId(id),
    description: extractStringField(source, "description"),
    tags: extractTags(source),
  };
}

export function normalizeTitle(input: unknown): string {
  if (typeof input !== "string") {
    throw new LabError("Title is required", 400);
  }
  const title = input.replace(/\s+/g, " ").trim();
  if (!title) {
    throw new LabError("Title is required", 400);
  }
  if (title.length > 80) {
    throw new LabError("Title must be 80 characters or fewer", 400);
  }
  return title;
}

export function normalizeTags(input: unknown): string[] {
  if (input === undefined || input === null || input === "") {
    return [];
  }
  const raw = typeof input === "string" ? input.split(",") : input;
  if (!Array.isArray(raw)) {
    throw new LabError("Tags must be a list of strings", 400);
  }
  const seen = new Set<string>();
  for (const value of raw) {
    if (typeof value !== "string") {
      throw new LabError("Tags must be a list of strings", 400);
    }
    const tag = value.replace(/\s+/g, " ").trim().toLowerCase();
    if (tag) {
      seen.add(tag);
    }
  }
  return [...seen].slice(0, 8);
}

export async function listPreviews(
  dir: string = PREVIEWS_DIR,
): Promise<PreviewSummary[]> {
  await mkdir(dir, { recursive: true });
  const files = (await readdir(dir)).filter(
    (file) => file.endsWith(".tsx") && !file.startsWith("_"),
  );
  const previews: PreviewSummary[] = [];
  for (const file of files) {
    if (!file.endsWith(".tsx")) {
      continue;
    }
    const id = file.slice(0, -4);
    if (!PREVIEW_ID_PATTERN.test(id)) {
      continue;
    }
    const source = await readFile(path.join(dir, file), "utf8");
    const meta = parsePreviewMeta(source, id);
    previews.push({
      id,
      title: meta.title,
      tags: meta.tags,
      file: `previews/${file}`,
    });
  }
  return previews.sort((a, b) => a.title.localeCompare(b.title));
}

function isAlreadyExists(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    (error as { code?: unknown }).code === "EEXIST"
  );
}

async function writeNewPreview(
  base: string,
  dir: string,
  contentFor: (id: string) => string,
): Promise<{ id: string; file: string }> {
  for (let counter = 1; counter <= 1000; counter += 1) {
    const id = counter === 1 ? base : `${base.slice(0, 44)}-${counter}`;
    const file = previewPath(id, dir);
    try {
      await writeFile(file, contentFor(id), {
        flag: "wx",
        encoding: "utf8",
      });
      return { id, file };
    } catch (error) {
      if (!isAlreadyExists(error)) {
        throw error;
      }
    }
  }
  throw new LabError("Too many previews with that title", 409);
}

export async function createPreview(
  input: {
    title: unknown;
    tags?: unknown;
  },
  dir: string = PREVIEWS_DIR,
): Promise<PreviewSummary> {
  const title = normalizeTitle(input.title);
  const tags = normalizeTags(input.tags);
  await mkdir(dir, { recursive: true });
  const { id } = await writeNewPreview(slugify(title), dir, (candidate) =>
    templateFor(candidate, title, tags),
  );
  return { id, title, tags, file: `previews/${id}.tsx` };
}

export async function deletePreview(
  id: unknown,
  dir: string = PREVIEWS_DIR,
): Promise<PreviewSummary> {
  if (typeof id !== "string") {
    throw new LabError("Preview id is required", 400);
  }
  const file = previewPath(id, dir);
  let source: string;
  try {
    source = await readFile(file, "utf8");
  } catch {
    throw new LabError(`Preview not found: ${id}`, 404);
  }
  await unlink(file);
  const meta = parsePreviewMeta(source, id);
  return {
    id,
    title: meta.title,
    tags: meta.tags,
    file: `previews/${id}.tsx`,
  };
}

export async function renamePreview(
  id: unknown,
  nextTitleInput: unknown,
  dir: string = PREVIEWS_DIR,
): Promise<PreviewSummary> {
  if (typeof id !== "string") {
    throw new LabError("Preview id is required", 400);
  }
  const oldPath = previewPath(id, dir);
  const title = normalizeTitle(nextTitleInput);
  let source: string;
  try {
    source = await readFile(oldPath, "utf8");
  } catch {
    throw new LabError(`Preview not found: ${id}`, 404);
  }
  const base = slugify(title);
  const updated = source.replace(
    /(title\s*:\s*)("(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*')/,
    (_match, prefix: string) => `${prefix}${JSON.stringify(title)}`,
  );
  if (base === id) {
    await writeFile(oldPath, updated, "utf8");
    return {
      id,
      title,
      tags: extractTags(updated),
      file: `previews/${id}.tsx`,
    };
  }
  const { id: nextId } = await writeNewPreview(base, dir, () => updated);
  await unlink(oldPath);
  return {
    id: nextId,
    title,
    tags: extractTags(updated),
    file: `previews/${nextId}.tsx`,
  };
}
