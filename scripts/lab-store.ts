import {
  mkdir,
  readdir,
  readFile,
  stat,
  unlink,
  writeFile,
} from "node:fs/promises";
import path from "node:path";
import {
  extractTags,
  LabError,
  normalizeDescription,
  normalizeSource,
  normalizeTags,
  normalizeTitle,
  PREVIEW_ID_PATTERN,
  type PreviewMetadata,
  type PreviewRecord,
  type PreviewSummary,
  parsePreviewMeta,
  previewFile,
  renameSourceTitle,
  templateFor,
  toSummary,
  validateId,
} from "../src/lab/core.ts";
import { slugify } from "../src/lab/text.ts";

export type { PreviewMetadata, PreviewRecord, PreviewSummary };
export {
  extractTags,
  LabError,
  normalizeDescription,
  normalizeSource,
  normalizeTags,
  normalizeTitle,
  PREVIEW_ID_PATTERN,
  parsePreviewMeta,
  templateFor,
  validateId,
};

export const PREVIEWS_DIR = path.resolve(import.meta.dirname, "..", "previews");

export function previewPath(id: string, dir: string = PREVIEWS_DIR): string {
  validateId(id);
  const resolved = path.resolve(dir, `${id}.tsx`);
  if (!resolved.startsWith(`${path.resolve(dir)}${path.sep}`)) {
    throw new LabError("Preview path escapes previews directory", 400);
  }
  return resolved;
}

async function fileTimestamps(
  file: string,
): Promise<{ createdAt: string; updatedAt: string }> {
  try {
    const info = await stat(file);
    return {
      createdAt: info.birthtime.toISOString(),
      updatedAt: info.mtime.toISOString(),
    };
  } catch {
    const now = new Date().toISOString();
    return { createdAt: now, updatedAt: now };
  }
}

async function readRecord(
  id: string,
  dir: string = PREVIEWS_DIR,
): Promise<PreviewRecord> {
  const file = previewPath(id, dir);
  let source: string;
  try {
    source = await readFile(file, "utf8");
  } catch {
    throw new LabError(`Preview not found: ${id}`, 404);
  }
  const meta = parsePreviewMeta(source, id);
  const timestamps = await fileTimestamps(file);
  const record: PreviewRecord = {
    id,
    title: meta.title,
    tags: meta.tags,
    source,
    ...timestamps,
  };
  if (meta.description) {
    record.description = meta.description;
  }
  return record;
}

export async function getPreview(
  id: unknown,
  dir: string = PREVIEWS_DIR,
): Promise<PreviewRecord> {
  if (typeof id !== "string") {
    throw new LabError("Preview id is required", 400);
  }
  return readRecord(id, dir);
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
    const record = await readRecord(id, dir);
    previews.push(toSummary(record));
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
    description?: unknown;
    source?: unknown;
    id?: unknown;
  },
  dir: string = PREVIEWS_DIR,
): Promise<PreviewSummary> {
  const hasSource = input.source !== undefined;
  const source = hasSource ? normalizeSource(input.source) : undefined;
  const explicitId = input.id !== undefined ? validateId(input.id) : undefined;
  const meta =
    source !== undefined
      ? parsePreviewMeta(source, explicitId ?? "preview")
      : undefined;
  const title = normalizeTitle(
    input.title !== undefined ? input.title : meta?.title,
  );
  const description =
    input.description !== undefined
      ? normalizeDescription(input.description)
      : meta?.description;
  const tags =
    input.tags !== undefined ? normalizeTags(input.tags) : (meta?.tags ?? []);
  await mkdir(dir, { recursive: true });
  const base = explicitId ?? slugify(title);
  const { id } = await writeNewPreview(base, dir, (candidate) => {
    if (source !== undefined) {
      return title === parsePreviewMeta(source, candidate).title
        ? source
        : renameSourceTitle(source, title);
    }
    return templateFor(candidate, title, tags, description);
  });
  return toSummary(await readRecord(id, dir));
}

export async function publishPreview(
  input: {
    id?: unknown;
    title?: unknown;
    description?: unknown;
    tags?: unknown;
    source: unknown;
  },
  dir: string = PREVIEWS_DIR,
): Promise<PreviewRecord> {
  const source = normalizeSource(input.source);
  const explicitId = input.id !== undefined ? validateId(input.id) : undefined;
  const currentId =
    explicitId ??
    slugify(
      input.title !== undefined
        ? normalizeTitle(input.title)
        : extractTitleOrFallback(source),
    );
  await mkdir(dir, { recursive: true });
  const target = previewPath(currentId, dir);
  let exists = false;
  try {
    await readFile(target, "utf8");
    exists = true;
  } catch {
    exists = false;
  }
  let nextSource = source;
  if (input.title !== undefined) {
    const title = normalizeTitle(input.title);
    const parsed = parsePreviewMeta(source, currentId);
    if (parsed.title !== title) {
      nextSource = renameSourceTitle(source, title);
    }
  }
  if (exists) {
    await writeFile(target, nextSource, "utf8");
    return readRecord(currentId, dir);
  }
  const { id } = await writeNewPreview(currentId, dir, () => nextSource);
  return readRecord(id, dir);
}

function extractTitleOrFallback(source: string): string {
  const match = source.match(
    /title\s*:\s*("(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*')/,
  );
  if (!match?.[1]) {
    return "preview";
  }
  try {
    const literal = match[1];
    return literal.startsWith('"')
      ? (JSON.parse(literal) as string)
      : literal.slice(1, -1);
  } catch {
    return "preview";
  }
}

export async function updatePreview(
  id: unknown,
  input: {
    title?: unknown;
    description?: unknown;
    tags?: unknown;
    source?: unknown;
  },
  dir: string = PREVIEWS_DIR,
): Promise<PreviewRecord> {
  if (typeof id !== "string") {
    throw new LabError("Preview id is required", 400);
  }
  validateId(id);
  const existing = await readRecord(id, dir);
  const offset =
    input.source !== undefined
      ? normalizeSource(input.source)
      : existing.source;
  const title =
    input.title !== undefined ? normalizeTitle(input.title) : undefined;
  const nextSource =
    title !== undefined ? renameSourceTitle(offset, title) : offset;
  if (input.description !== undefined) {
    normalizeDescription(input.description);
  }
  if (input.tags !== undefined) {
    normalizeTags(input.tags);
  }
  await writeFile(previewPath(id, dir), nextSource, "utf8");
  return readRecord(id, dir);
}

export async function deletePreview(
  id: unknown,
  dir: string = PREVIEWS_DIR,
): Promise<PreviewSummary> {
  if (typeof id !== "string") {
    throw new LabError("Preview id is required", 400);
  }
  const record = await readRecord(id, dir);
  await unlink(previewPath(id, dir));
  return toSummary(record);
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
  const record = await readRecord(id, dir);
  const base = slugify(title);
  const updated = renameSourceTitle(record.source, title);
  if (base === id) {
    await writeFile(oldPath, updated, "utf8");
    return toSummary({
      ...record,
      title,
      tags: extractTags(updated),
      source: updated,
    });
  }
  const { id: nextId } = await writeNewPreview(base, dir, () => updated);
  await unlink(oldPath);
  return toSummary(await readRecord(nextId, dir));
}

export { previewFile };
