import { humanizeId, slugify } from "./text.js";

export { humanizeId, slugify };

export const PREVIEW_ID_PATTERN = /^[a-z0-9][a-z0-9-]*$/;
export const ASSET_ID_PATTERN = /^[a-z0-9][a-z0-9._-]{0,79}$/;
export const MAX_SOURCE_LENGTH = 200_000;
export const MAX_MESSAGE_LENGTH = 120;
export const MAX_REVISIONS_PER_PREVIEW = 50;
export const MAX_ASSET_BYTES = 4_000_000;
export const MAX_ASSETS_PER_PREVIEW = 20;
export const MAX_ASSET_FILENAME_LENGTH = 120;
export const DEFAULT_RETENTION_DAYS = 30;
const DAY_MS = 86_400_000;
const FNV64_OFFSET = 0xcbf29ce484222325n;
const FNV64_PRIME = 0x100000001b3n;
const FNV64_MASK = 0xffffffffffffffffn;
const MIME_TYPE_PATTERN =
  /^[a-z0-9][a-z0-9!#$&^_.+-]*\/[a-z0-9][a-z0-9!#$&^_.+-]*$/;

const EXTENSION_CONTENT_TYPES: Record<string, string> = {
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  gif: "image/gif",
  webp: "image/webp",
  avif: "image/avif",
  svg: "image/svg+xml",
  ico: "image/x-icon",
  bmp: "image/bmp",
  tif: "image/tiff",
  tiff: "image/tiff",
  pdf: "application/pdf",
  json: "application/json",
  txt: "text/plain",
  md: "text/markdown",
  csv: "text/csv",
  xml: "application/xml",
  zip: "application/zip",
  gz: "application/gzip",
  tar: "application/x-tar",
  mp4: "video/mp4",
  webm: "video/webm",
  mov: "video/quicktime",
  mp3: "audio/mpeg",
  wav: "audio/wav",
  ogg: "audio/ogg",
  woff: "font/woff",
  woff2: "font/woff2",
  ttf: "font/ttf",
  otf: "font/otf",
  html: "text/html",
  htm: "text/html",
  css: "text/css",
  js: "text/javascript",
  mjs: "text/javascript",
};

const INLINE_SAFE_TYPES = new Set([
  "image/png",
  "image/jpeg",
  "image/gif",
  "image/webp",
  "image/avif",
  "image/svg+xml",
  "image/x-icon",
  "image/bmp",
  "image/tiff",
  "application/pdf",
  "text/plain",
  "text/csv",
  "application/json",
  "video/mp4",
  "video/webm",
  "audio/mpeg",
  "audio/wav",
  "audio/ogg",
  "font/woff",
  "font/woff2",
  "font/ttf",
  "font/otf",
]);

export type AssetStorageBackend = "mongo" | "local" | "memory";

export type PreviewAsset = {
  id: string;
  previewId: string;
  filename: string;
  contentType: string;
  size: number;
  sha256: string;
  storage: AssetStorageBackend;
  storageKey: string;
  createdAt: string;
  ownerId?: string;
};

export type PreviewAssetInfo = {
  id: string;
  previewId: string;
  filename: string;
  contentType: string;
  size: number;
  sha256: string;
  storage: AssetStorageBackend;
  url: string;
  createdAt: string;
};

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
  description?: string;
  tags: string[];
  file: string;
  updatedAt?: string;
  ownerId?: string;
  version?: number;
  saved?: boolean;
  savedAt?: string;
};

export type PreviewRecord = {
  id: string;
  title: string;
  description?: string;
  tags: string[];
  source: string;
  createdAt: string;
  updatedAt: string;
  ownerId?: string;
  version?: number;
  saved?: boolean;
  savedAt?: string;
};

export type PreviewRevisionSummary = {
  previewId: string;
  version: number;
  rev: string;
  title: string;
  description?: string;
  tags: string[];
  message?: string;
  createdAt: string;
  authorId?: string;
};

export type PreviewRevision = PreviewRevisionSummary & {
  source: string;
};

export type PruneResult = {
  cutoff: string;
  olderThanDays: number;
  dryRun: boolean;
  deleted: PreviewSummary[];
};

export type PreviewMetadata = {
  title: string;
  description: string | undefined;
  tags: string[];
};

export function validateId(id: unknown): string {
  if (typeof id !== "string" || !PREVIEW_ID_PATTERN.test(id)) {
    throw new LabError(`Invalid preview id: ${JSON.stringify(id)}`, 400);
  }
  return id;
}

export function previewFile(id: string): string {
  return `previews/${id}.tsx`;
}

export function templateFor(
  id: string,
  title: string,
  tags: string[],
  description?: string,
): string {
  const tagList =
    tags.length > 0
      ? `[${tags.map((tag) => JSON.stringify(tag)).join(", ")}]`
      : "[]";
  const descriptionLine = description
    ? `\n  description: ${JSON.stringify(description)},`
    : "";
  return `export const meta = {
  title: ${JSON.stringify(title)},${descriptionLine}
  tags: ${tagList},
};

export default function Preview() {
  return (
    <div className="mx-auto max-w-3xl p-8">
      <h1 className="text-3xl font-semibold tracking-tight text-slate-900">{${JSON.stringify(title)}}</h1>
      <p className="mt-2 text-slate-600">
        Edit <code className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-sm">${previewFile(id)}</code> and save.
      </p>
    </div>
  );
}
`;
}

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

export function extractTags(source: string): string[] {
  const match = source.match(/tags\s*:\s*\[([^\]]*)\]/);
  if (!match?.[1]) {
    return [];
  }
  return [...match[1].matchAll(/"([^"]*)"|'([^']*)'/g)]
    .map((item) => item[1] ?? item[2] ?? "")
    .filter(Boolean);
}

export type SourceMeta = {
  title?: string;
  description?: string;
  tags?: string[];
};

export function extractSourceMeta(source: string): SourceMeta {
  const meta: SourceMeta = {};
  const title = extractStringField(source, "title");
  if (title) {
    meta.title = title;
  }
  const description = extractStringField(source, "description");
  if (description) {
    meta.description = description;
  }
  if (/tags\s*:\s*\[/.test(source)) {
    meta.tags = extractTags(source);
  }
  return meta;
}

export function parsePreviewMeta(source: string, id: string): PreviewMetadata {
  const meta = extractSourceMeta(source);
  return {
    title: meta.title ?? humanizeId(id),
    description: meta.description,
    tags: meta.tags ?? [],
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

export function normalizeDescription(input: unknown): string | undefined {
  if (input === undefined || input === null) {
    return undefined;
  }
  if (typeof input !== "string") {
    throw new LabError("Description must be a string", 400);
  }
  const description = input.replace(/\s+/g, " ").trim();
  if (description.length > 200) {
    throw new LabError("Description must be 200 characters or fewer", 400);
  }
  return description || undefined;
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

export function normalizeSource(input: unknown): string {
  if (typeof input !== "string") {
    throw new LabError("Source is required", 400);
  }
  const source = input.replace(/^\uFEFF/, "");
  if (!source.trim()) {
    throw new LabError("Source is required", 400);
  }
  if (source.length > MAX_SOURCE_LENGTH) {
    throw new LabError(
      `Source must be ${MAX_SOURCE_LENGTH.toLocaleString("en-US")} characters or fewer`,
      413,
    );
  }
  return source;
}

export function normalizeMessage(input: unknown): string | undefined {
  if (input === undefined || input === null) {
    return undefined;
  }
  if (typeof input !== "string") {
    throw new LabError("Message must be a string", 400);
  }
  const message = input.replace(/\s+/g, " ").trim();
  if (message.length > MAX_MESSAGE_LENGTH) {
    throw new LabError(
      `Message must be ${MAX_MESSAGE_LENGTH} characters or fewer`,
      400,
    );
  }
  return message || undefined;
}

export function normalizeRetentionDays(input: unknown): number {
  if (input === undefined || input === null || input === "") {
    return DEFAULT_RETENTION_DAYS;
  }
  const num = typeof input === "string" ? Number(input) : input;
  if (
    typeof num !== "number" ||
    !Number.isInteger(num) ||
    num < 1 ||
    num > 3650
  ) {
    throw new LabError("days must be an integer between 1 and 3650", 400);
  }
  return num;
}

export function computeRevisionHash(input: {
  previewId: string;
  version: number;
  title: string;
  description?: string;
  tags: string[];
  source: string;
}): string {
  const payload = JSON.stringify([
    input.previewId,
    input.version,
    input.title,
    input.description ?? "",
    input.tags,
    input.source,
  ]);
  const bytes = new TextEncoder().encode(payload);
  let hash = FNV64_OFFSET;
  for (const byte of bytes) {
    hash ^= BigInt(byte);
    hash = (hash * FNV64_PRIME) & FNV64_MASK;
  }
  return hash.toString(16).padStart(16, "0").slice(0, 7);
}

export function toRevisionSummary(
  revision: PreviewRevision,
): PreviewRevisionSummary {
  const summary: PreviewRevisionSummary = {
    previewId: revision.previewId,
    version: revision.version,
    rev: revision.rev,
    title: revision.title,
    tags: revision.tags,
    createdAt: revision.createdAt,
  };
  if (revision.description) {
    summary.description = revision.description;
  }
  if (revision.message) {
    summary.message = revision.message;
  }
  if (revision.authorId) {
    summary.authorId = revision.authorId;
  }
  return summary;
}

export function isExpiredUnsaved(
  record: { saved?: boolean; updatedAt?: string },
  nowMs: number,
  olderThanDays: number = DEFAULT_RETENTION_DAYS,
): boolean {
  if (record.saved === true) {
    return false;
  }
  if (!record.updatedAt) {
    return false;
  }
  const updatedMs = Date.parse(record.updatedAt);
  if (Number.isNaN(updatedMs)) {
    return false;
  }
  return nowMs - updatedMs >= olderThanDays * DAY_MS;
}

export function resolveRevisionRef(
  rawRef: string,
  revisions: PreviewRevision[],
  currentVersion: number,
): PreviewRevision {
  const ref = rawRef.trim();
  if (!ref) {
    throw new LabError("Revision reference is required", 400);
  }
  if (revisions.length === 0) {
    throw new LabError(`Revision not found: ${ref}`, 404);
  }
  const byVersion = new Map<number, PreviewRevision>();
  for (const revision of revisions) {
    byVersion.set(revision.version, revision);
  }
  const upper = ref.toUpperCase();
  if (upper === "HEAD") {
    const head = byVersion.get(currentVersion) ?? revisions[0];
    if (!head) {
      throw new LabError(`Revision not found: ${ref}`, 404);
    }
    return head;
  }
  if (upper === "HEAD^") {
    const target = byVersion.get(currentVersion - 1);
    if (!target) {
      throw new LabError(`Revision not found: ${ref}`, 404);
    }
    return target;
  }
  const headTilde = upper.match(/^HEAD~(\d+)$/);
  if (headTilde?.[1]) {
    const offset = Number(headTilde[1]);
    const target = byVersion.get(currentVersion - offset);
    if (!target) {
      throw new LabError(`Revision not found: ${ref}`, 404);
    }
    return target;
  }
  const versionMatch = ref.match(/^[vVrR]?(\d+)$/);
  if (versionMatch?.[1]) {
    const version = Number(versionMatch[1]);
    const target = byVersion.get(version);
    if (!target) {
      throw new LabError(`Revision not found: ${ref}`, 404);
    }
    return target;
  }
  if (/^[a-f0-9]{4,16}$/i.test(ref)) {
    const prefix = ref.toLowerCase();
    const matches = revisions.filter((item) =>
      item.rev.toLowerCase().startsWith(prefix),
    );
    if (matches.length === 1 && matches[0]) {
      return matches[0];
    }
    if (matches.length > 1) {
      throw new LabError(`Ambiguous revision ref: ${ref}`, 400);
    }
    throw new LabError(`Revision not found: ${ref}`, 404);
  }
  throw new LabError(`Invalid revision ref: ${ref}`, 400);
}

export function slugForTitle(title: string): string {
  return slugify(title);
}

export function toSummary(record: PreviewRecord): PreviewSummary {
  const summary: PreviewSummary = {
    id: record.id,
    title: record.title,
    tags: record.tags,
    file: previewFile(record.id),
    updatedAt: record.updatedAt,
  };
  if (record.description) {
    summary.description = record.description;
  }
  if (record.ownerId) {
    summary.ownerId = record.ownerId;
  }
  if (record.version !== undefined) {
    summary.version = record.version;
  }
  if (record.saved !== undefined) {
    summary.saved = record.saved;
  }
  if (record.savedAt) {
    summary.savedAt = record.savedAt;
  }
  return summary;
}

export function renameSourceTitle(source: string, title: string): string {
  const pattern = /(title\s*:\s*)("(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*')/;
  if (!pattern.test(source)) {
    return source;
  }
  return source.replace(
    pattern,
    (_match, prefix: string) => `${prefix}${JSON.stringify(title)}`,
  );
}

export function validateAssetId(id: unknown): string {
  if (
    typeof id !== "string" ||
    !ASSET_ID_PATTERN.test(id) ||
    id.includes("..")
  ) {
    throw new LabError(`Invalid asset id: ${JSON.stringify(id)}`, 400);
  }
  return id;
}

function stripFilenameControls(name: string): string {
  let out = "";
  for (let i = 0; i < name.length; i += 1) {
    const code = name.charCodeAt(i);
    if (code >= 0x20 && code !== 0x7f) {
      out += name[i];
    }
  }
  return out;
}

export function normalizeAssetFilename(input: unknown): string {
  if (typeof input !== "string") {
    throw new LabError("Filename is required", 400);
  }
  const normalized = input.replace(/\\/g, "/");
  const base = normalized.split("/").pop() ?? "";
  const cleaned = stripFilenameControls(base).replace(/\s+/g, " ").trim();
  if (!cleaned || cleaned === "." || cleaned === "..") {
    throw new LabError("Filename is required", 400);
  }
  if (cleaned.length > MAX_ASSET_FILENAME_LENGTH) {
    throw new LabError(
      `Filename must be ${MAX_ASSET_FILENAME_LENGTH} characters or fewer`,
      400,
    );
  }
  return cleaned;
}

export function inferContentType(filename: string): string {
  const dot = filename.lastIndexOf(".");
  if (dot < 0 || dot === filename.length - 1) {
    return "application/octet-stream";
  }
  const ext = filename.slice(dot + 1).toLowerCase();
  return EXTENSION_CONTENT_TYPES[ext] ?? "application/octet-stream";
}

export function normalizeContentType(input: unknown, filename: string): string {
  if (typeof input === "string") {
    const base = input.split(";")[0]?.trim().toLowerCase() ?? "";
    if (
      base &&
      base !== "application/octet-stream" &&
      MIME_TYPE_PATTERN.test(base)
    ) {
      return base;
    }
    if (base && !MIME_TYPE_PATTERN.test(base)) {
      throw new LabError(`Invalid content type: ${base}`, 400);
    }
  }
  return inferContentType(filename);
}

export function isInlineSafeContentType(contentType: string): boolean {
  return INLINE_SAFE_TYPES.has(contentType.toLowerCase());
}

export function isImageContentType(contentType: string): boolean {
  return contentType.toLowerCase().startsWith("image/");
}

export function assetRelativeUrl(previewId: string, assetId: string): string {
  return `/api/lab/previews/${encodeURIComponent(previewId)}/assets/${encodeURIComponent(assetId)}`;
}

export function toAssetInfo(
  asset: PreviewAsset,
  origin?: string,
): PreviewAssetInfo {
  const relative = assetRelativeUrl(asset.previewId, asset.id);
  const url = origin ? `${origin.replace(/\/+$/, "")}${relative}` : relative;
  return {
    id: asset.id,
    previewId: asset.previewId,
    filename: asset.filename,
    contentType: asset.contentType,
    size: asset.size,
    sha256: asset.sha256,
    storage: asset.storage,
    url,
    createdAt: asset.createdAt,
  };
}

export function assetStemAndExtension(filename: string): {
  stem: string;
  ext: string;
} {
  const dot = filename.lastIndexOf(".");
  if (dot <= 0 || dot === filename.length - 1) {
    return { stem: filename, ext: "" };
  }
  const rawExt = filename.slice(dot + 1).toLowerCase();
  const ext = /^[a-z0-9]{1,10}$/.test(rawExt) ? `.${rawExt}` : "";
  return { stem: filename.slice(0, dot), ext };
}

export function makeAssetId(filename: string, suffix: string): string {
  const { stem, ext } = assetStemAndExtension(filename);
  const safeSuffix =
    suffix
      .toLowerCase()
      .replace(/[^a-z0-9]/g, "")
      .slice(0, 8) || "asset";
  const maxStemLen = Math.max(8, 79 - ext.length - safeSuffix.length - 1);
  const cleanStem =
    slugify(stem).slice(0, maxStemLen).replace(/-+$/, "") || "file";
  const candidate = `${cleanStem}-${safeSuffix}${ext}`;
  return validateAssetId(candidate);
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) {
    return "0 B";
  }
  if (bytes < 1024) {
    return `${bytes} B`;
  }
  if (bytes < 1024 * 1024) {
    return `${(bytes / 1024).toFixed(1)} KB`;
  }
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}
