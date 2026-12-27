import {
  mkdir,
  readdir,
  readFile,
  rename,
  rm,
  stat,
  unlink,
  writeFile,
} from "node:fs/promises";
import path from "node:path";
import {
  type AssetDownload,
  type AssetStore,
  prepareAssetUpload,
} from "../server/asset-store.ts";
import {
  buildRevision,
  capRevisions,
  hasContentChanged,
  normalizeSavedFlag,
  type PruneOptions,
  planPrune,
  withBaselineRevision,
} from "../server/store-records.ts";
import {
  extractTags,
  LabError,
  MAX_ASSETS_PER_PREVIEW,
  normalizeDescription,
  normalizeMessage,
  normalizeSource,
  normalizeTags,
  normalizeTitle,
  PREVIEW_ID_PATTERN,
  type PreviewAsset,
  type PreviewMetadata,
  type PreviewRecord,
  type PreviewRevision,
  type PreviewRevisionSummary,
  type PreviewSummary,
  type PruneResult,
  parsePreviewMeta,
  previewFile,
  renameSourceTitle,
  resolveRevisionRef,
  templateFor,
  toRevisionSummary,
  toSummary,
  validateAssetId,
  validateId,
} from "../src/lab/core.ts";
import { slugify } from "../src/lab/text.ts";

export type {
  PreviewMetadata,
  PreviewRecord,
  PreviewRevision,
  PreviewRevisionSummary,
  PreviewSummary,
  PruneOptions,
  PruneResult,
};
export {
  extractTags,
  LabError,
  MAX_ASSETS_PER_PREVIEW,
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

type LocalPreviewState = {
  version: number;
  saved?: boolean;
  savedAt?: string;
  revisions: PreviewRevision[];
};

function metaDir(dir: string): string {
  return path.join(dir, ".ui-lab");
}

function metaPath(id: string, dir: string): string {
  validateId(id);
  return path.join(metaDir(dir), `${id}.json`);
}

async function readLocalState(
  id: string,
  dir: string,
): Promise<LocalPreviewState | null> {
  try {
    const raw = await readFile(metaPath(id, dir), "utf8");
    const parsed = JSON.parse(raw) as Partial<LocalPreviewState>;
    return {
      version: typeof parsed.version === "number" ? parsed.version : 1,
      saved: typeof parsed.saved === "boolean" ? parsed.saved : false,
      savedAt: typeof parsed.savedAt === "string" ? parsed.savedAt : undefined,
      revisions: Array.isArray(parsed.revisions) ? parsed.revisions : [],
    };
  } catch {
    return null;
  }
}

async function writeLocalState(
  id: string,
  state: LocalPreviewState,
  dir: string,
): Promise<void> {
  await mkdir(metaDir(dir), { recursive: true });
  await writeFile(
    metaPath(id, dir),
    `${JSON.stringify(state, null, 2)}\n`,
    "utf8",
  );
}

async function removeLocalState(id: string, dir: string): Promise<void> {
  try {
    await unlink(metaPath(id, dir));
  } catch {}
}

function assetsRootDir(dir: string): string {
  return path.join(metaDir(dir), "assets");
}

function previewAssetsDir(id: string, dir: string): string {
  validateId(id);
  const root = path.resolve(assetsRootDir(dir));
  const resolved = path.resolve(root, id);
  if (!resolved.startsWith(`${root}${path.sep}`)) {
    throw new LabError("Asset path escapes assets directory", 400);
  }
  return resolved;
}

function assetDataPath(id: string, assetId: string, dir: string): string {
  validateAssetId(assetId);
  const folder = previewAssetsDir(id, dir);
  const resolved = path.resolve(folder, assetId);
  if (!resolved.startsWith(`${folder}${path.sep}`)) {
    throw new LabError("Asset path escapes preview assets directory", 400);
  }
  return resolved;
}

function assetMetaPath(id: string, assetId: string, dir: string): string {
  return `${assetDataPath(id, assetId, dir)}.meta.json`;
}

export async function listAssets(
  previewId: string,
  dir: string = PREVIEWS_DIR,
): Promise<PreviewAsset[]> {
  validateId(previewId);
  const folder = previewAssetsDir(previewId, dir);
  let entries: string[];
  try {
    entries = await readdir(folder);
  } catch {
    return [];
  }
  const assets: PreviewAsset[] = [];
  for (const entry of entries) {
    if (!entry.endsWith(".meta.json")) {
      continue;
    }
    try {
      const raw = await readFile(path.join(folder, entry), "utf8");
      assets.push(JSON.parse(raw) as PreviewAsset);
    } catch {}
  }
  return assets.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
}

export async function getAsset(
  previewId: string,
  assetId: string,
  dir: string = PREVIEWS_DIR,
): Promise<AssetDownload> {
  validateId(previewId);
  validateAssetId(assetId);
  let asset: PreviewAsset;
  let data: Buffer;
  try {
    const raw = await readFile(assetMetaPath(previewId, assetId, dir), "utf8");
    asset = JSON.parse(raw) as PreviewAsset;
    data = await readFile(assetDataPath(previewId, assetId, dir));
  } catch {
    throw new LabError(`Asset not found: ${assetId}`, 404);
  }
  return { asset, data: new Uint8Array(data) };
}

export async function uploadAsset(
  input: {
    previewId: string;
    filename: string;
    contentType?: string;
    data: Uint8Array;
    ownerId?: string;
  },
  dir: string = PREVIEWS_DIR,
): Promise<PreviewAsset> {
  const prepared = prepareAssetUpload(input);
  const existing = await listAssets(prepared.previewId, dir);
  if (existing.length >= MAX_ASSETS_PER_PREVIEW) {
    throw new LabError(
      `A preview can have at most ${MAX_ASSETS_PER_PREVIEW} files`,
      400,
    );
  }
  const folder = previewAssetsDir(prepared.previewId, dir);
  await mkdir(folder, { recursive: true });
  const storageKey = `${prepared.previewId}/${prepared.id}`;
  const asset: PreviewAsset = {
    id: prepared.id,
    previewId: prepared.previewId,
    filename: prepared.filename,
    contentType: prepared.contentType,
    size: prepared.size,
    sha256: prepared.sha256,
    storage: "local",
    storageKey,
    createdAt: prepared.createdAt,
    ...(prepared.ownerId ? { ownerId: prepared.ownerId } : {}),
  };
  await writeFile(
    assetDataPath(prepared.previewId, prepared.id, dir),
    Buffer.from(prepared.data),
  );
  await writeFile(
    assetMetaPath(prepared.previewId, prepared.id, dir),
    `${JSON.stringify(asset, null, 2)}\n`,
    "utf8",
  );
  return asset;
}

export async function deleteAsset(
  previewId: string,
  assetId: string,
  dir: string = PREVIEWS_DIR,
): Promise<PreviewAsset> {
  validateId(previewId);
  validateAssetId(assetId);
  const { asset } = await getAsset(previewId, assetId, dir);
  await unlink(assetDataPath(previewId, assetId, dir)).catch(() => undefined);
  await unlink(assetMetaPath(previewId, assetId, dir)).catch(() => undefined);
  return asset;
}

export async function deleteAllAssets(
  previewId: string,
  dir: string = PREVIEWS_DIR,
): Promise<number> {
  validateId(previewId);
  const existing = await listAssets(previewId, dir);
  const folder = previewAssetsDir(previewId, dir);
  await rm(folder, { recursive: true, force: true });
  return existing.length;
}

async function moveAssets(
  fromId: string,
  toId: string,
  dir: string,
): Promise<void> {
  const existing = await listAssets(fromId, dir);
  if (existing.length === 0) {
    return;
  }
  const srcFolder = previewAssetsDir(fromId, dir);
  const destFolder = previewAssetsDir(toId, dir);
  await mkdir(assetsRootDir(dir), { recursive: true });
  await rename(srcFolder, destFolder);
  for (const asset of existing) {
    const updated: PreviewAsset = {
      ...asset,
      previewId: toId,
      storageKey: `${toId}/${asset.id}`,
    };
    await writeFile(
      assetMetaPath(toId, asset.id, dir),
      `${JSON.stringify(updated, null, 2)}\n`,
      "utf8",
    );
  }
}

export function createLocalAssetStore(dir: string = PREVIEWS_DIR): AssetStore {
  return {
    backend: "local",
    list: (previewId) => listAssets(previewId, dir),
    get: (previewId, assetId) => getAsset(previewId, assetId, dir),
    upload: (input) => uploadAsset(input, dir),
    remove: (previewId, assetId) => deleteAsset(previewId, assetId, dir),
    removeAllForPreview: (previewId) => deleteAllAssets(previewId, dir),
  };
}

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
  const state = await readLocalState(id, dir);
  const record: PreviewRecord = {
    id,
    title: meta.title,
    tags: meta.tags,
    source,
    ...timestamps,
    version: state?.version ?? 1,
    saved: state?.saved === true,
  };
  if (state?.saved && state.savedAt) {
    record.savedAt = state.savedAt;
  }
  if (meta.description) {
    record.description = meta.description;
  }
  return record;
}

async function recordInitialState(
  record: PreviewRecord,
  options: { message?: string; saved?: boolean },
  dir: string,
): Promise<void> {
  const now = record.updatedAt;
  const saved = options.saved === true;
  const initial = buildRevision(record, 1, {
    message: options.message ?? "Initial version",
    createdAt: now,
  });
  await writeLocalState(
    record.id,
    {
      version: 1,
      saved,
      ...(saved ? { savedAt: now } : {}),
      revisions: [initial],
    },
    dir,
  );
}

async function recordNextRevision(
  prev: PreviewRecord,
  next: PreviewRecord,
  options: { message?: string; saved?: boolean },
  dir: string,
): Promise<void> {
  const existingState = await readLocalState(prev.id, dir);
  const existingRevs = withBaselineRevision(
    prev,
    existingState?.revisions ?? [],
  );
  const changed = hasContentChanged(prev, next);
  const message = options.message;
  const saved =
    options.saved !== undefined ? options.saved : existingState?.saved === true;
  const now = new Date().toISOString();
  const savedAt = saved
    ? existingState?.saved && existingState.savedAt
      ? existingState.savedAt
      : now
    : undefined;
  if (!changed && !message) {
    if (options.saved !== undefined) {
      await writeLocalState(
        prev.id,
        {
          version: existingState?.version ?? prev.version ?? 1,
          saved,
          ...(savedAt ? { savedAt } : {}),
          revisions: existingRevs,
        },
        dir,
      );
    }
    return;
  }
  const nextVersion = (existingState?.version ?? prev.version ?? 1) + 1;
  const rev = buildRevision(next, nextVersion, {
    message,
    createdAt: now,
  });
  await writeLocalState(
    prev.id,
    {
      version: nextVersion,
      saved,
      ...(savedAt ? { savedAt } : {}),
      revisions: capRevisions([...existingRevs, rev]),
    },
    dir,
  );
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
    message?: unknown;
    saved?: unknown;
  },
  dir: string = PREVIEWS_DIR,
): Promise<PreviewSummary> {
  const hasSource = input.source !== undefined;
  const source = hasSource ? normalizeSource(input.source) : undefined;
  const explicitId = input.id !== undefined ? validateId(input.id) : undefined;
  const message = normalizeMessage(input.message);
  const saved = normalizeSavedFlag(input.saved);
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
  const created = await readRecord(id, dir);
  await recordInitialState(created, { message, saved }, dir);
  return toSummary(await readRecord(id, dir));
}

export async function publishPreview(
  input: {
    id?: unknown;
    title?: unknown;
    description?: unknown;
    tags?: unknown;
    source: unknown;
    message?: unknown;
    saved?: unknown;
  },
  dir: string = PREVIEWS_DIR,
): Promise<PreviewRecord> {
  const source = normalizeSource(input.source);
  const explicitId = input.id !== undefined ? validateId(input.id) : undefined;
  const message = normalizeMessage(input.message);
  const saved = normalizeSavedFlag(input.saved);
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
    const prev = await readRecord(currentId, dir);
    await writeFile(target, nextSource, "utf8");
    const next = await readRecord(currentId, dir);
    await recordNextRevision(prev, next, { message, saved }, dir);
    return readRecord(currentId, dir);
  }
  const { id } = await writeNewPreview(currentId, dir, () => nextSource);
  const created = await readRecord(id, dir);
  await recordInitialState(created, { message, saved }, dir);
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
    message?: unknown;
    saved?: unknown;
  },
  dir: string = PREVIEWS_DIR,
): Promise<PreviewRecord> {
  if (typeof id !== "string") {
    throw new LabError("Preview id is required", 400);
  }
  validateId(id);
  const existing = await readRecord(id, dir);
  const message = normalizeMessage(input.message);
  const saved = normalizeSavedFlag(input.saved);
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
  const next = await readRecord(id, dir);
  await recordNextRevision(existing, next, { message, saved }, dir);
  return readRecord(id, dir);
}

export async function deletePreview(
  id: unknown,
  dir: string = PREVIEWS_DIR,
  options: { skipAssets?: boolean } = {},
): Promise<PreviewSummary> {
  if (typeof id !== "string") {
    throw new LabError("Preview id is required", 400);
  }
  const record = await readRecord(id, dir);
  await unlink(previewPath(id, dir));
  await removeLocalState(id, dir);
  if (!options.skipAssets) {
    await deleteAllAssets(id, dir);
  }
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
    const next = await readRecord(id, dir);
    await recordNextRevision(
      record,
      next,
      { message: `Rename to ${title}` },
      dir,
    );
    return toSummary(await readRecord(id, dir));
  }
  const oldState = await readLocalState(id, dir);
  const oldAssetPrefix = `/api/lab/previews/${id}/assets/`;
  const { id: nextId } = await writeNewPreview(base, dir, (candidate) =>
    updated.replaceAll(
      oldAssetPrefix,
      `/api/lab/previews/${candidate}/assets/`,
    ),
  );
  await unlink(oldPath);
  await removeLocalState(id, dir);
  await moveAssets(id, nextId, dir);
  const nextRecord = await readRecord(nextId, dir);
  const oldRevs = withBaselineRevision(record, oldState?.revisions ?? []).map(
    (rev) => ({ ...rev, previewId: nextId }),
  );
  const nextVersion = (oldState?.version ?? record.version ?? 1) + 1;
  const rev = buildRevision(nextRecord, nextVersion, {
    message: `Rename to ${title}`,
    createdAt: new Date().toISOString(),
  });
  await writeLocalState(
    nextId,
    {
      version: nextVersion,
      saved: oldState?.saved === true,
      ...(oldState?.saved && oldState.savedAt
        ? { savedAt: oldState.savedAt }
        : {}),
      revisions: capRevisions([...oldRevs, rev]),
    },
    dir,
  );
  return toSummary(await readRecord(nextId, dir));
}

export async function listRevisions(
  id: unknown,
  dir: string = PREVIEWS_DIR,
): Promise<PreviewRevisionSummary[]> {
  if (typeof id !== "string") {
    throw new LabError("Preview id is required", 400);
  }
  const record = await readRecord(id, dir);
  const state = await readLocalState(id, dir);
  return withBaselineRevision(record, state?.revisions ?? [])
    .sort((a, b) => b.version - a.version)
    .map(toRevisionSummary);
}

export async function getRevision(
  id: unknown,
  ref: unknown,
  dir: string = PREVIEWS_DIR,
): Promise<PreviewRevision> {
  if (typeof id !== "string") {
    throw new LabError("Preview id is required", 400);
  }
  if (typeof ref !== "string") {
    throw new LabError("Revision reference is required", 400);
  }
  const record = await readRecord(id, dir);
  const state = await readLocalState(id, dir);
  const revisions = withBaselineRevision(record, state?.revisions ?? []);
  return resolveRevisionRef(ref, revisions, record.version ?? 1);
}

export async function restoreRevision(
  id: unknown,
  ref: unknown,
  options: { message?: unknown } = {},
  dir: string = PREVIEWS_DIR,
): Promise<PreviewRecord> {
  const target = await getRevision(id, ref, dir);
  const message =
    normalizeMessage(options.message) ?? `Restore v${target.version}`;
  return updatePreview(
    id,
    {
      source: target.source,
      message,
    },
    dir,
  );
}

export async function setSaved(
  id: unknown,
  saved: boolean,
  dir: string = PREVIEWS_DIR,
): Promise<PreviewRecord> {
  if (typeof id !== "string") {
    throw new LabError("Preview id is required", 400);
  }
  validateId(id);
  const record = await readRecord(id, dir);
  const state = await readLocalState(id, dir);
  const revisions = withBaselineRevision(record, state?.revisions ?? []);
  const now = new Date().toISOString();
  const savedAt = saved
    ? state?.saved && state.savedAt
      ? state.savedAt
      : now
    : undefined;
  await writeLocalState(
    id,
    {
      version: state?.version ?? record.version ?? 1,
      saved,
      ...(savedAt ? { savedAt } : {}),
      revisions,
    },
    dir,
  );
  return readRecord(id, dir);
}

export async function prunePreviews(
  options: PruneOptions & { skipAssets?: boolean } = {},
  dir: string = PREVIEWS_DIR,
): Promise<PruneResult> {
  const summaries = await listPreviews(dir);
  const records = await Promise.all(
    summaries.map((item) => readRecord(item.id, dir)),
  );
  const plan = planPrune(records, options);
  if (!plan.dryRun) {
    for (const target of plan.targets) {
      await unlink(previewPath(target.id, dir));
      await removeLocalState(target.id, dir);
      if (!options.skipAssets) {
        await deleteAllAssets(target.id, dir);
      }
    }
  }
  return {
    cutoff: plan.cutoff,
    olderThanDays: plan.olderThanDays,
    dryRun: plan.dryRun,
    deleted: plan.targets.map(toSummary),
  };
}

export { previewFile };
