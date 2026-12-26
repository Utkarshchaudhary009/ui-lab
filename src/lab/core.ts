import { LabError } from "./errors.js";
import {
  collectPreviewImports,
  extractSourceCss,
  extractSourceDependencies,
  extractSourceShadcn,
  extractSourceShadcnTheme,
  hasExternalRuntime,
  isBlockedIp,
  normalizeCss,
  normalizeDependencies,
  normalizeFiles,
  normalizeShadcnList,
  normalizeShadcnTheme,
  type PreviewDependencies,
  type PreviewFiles,
  type PreviewStack,
  resolvedPackageMap,
  STACK_PRESETS,
  shouldUseShadcnTheme,
  templateForStack,
} from "./libraries.js";
import { humanizeId, slugify } from "./text.js";

export {
  collectPreviewImports,
  extractSourceCss,
  extractSourceDependencies,
  extractSourceShadcn,
  extractSourceShadcnTheme,
  hasExternalRuntime,
  humanizeId,
  isBlockedIp,
  LabError,
  normalizeCss,
  normalizeDependencies,
  normalizeFiles,
  normalizeShadcnList,
  normalizeShadcnTheme,
  type PreviewDependencies,
  type PreviewFiles,
  type PreviewStack,
  resolvedPackageMap,
  STACK_PRESETS,
  shouldUseShadcnTheme,
  slugify,
  templateForStack,
};

export const PREVIEW_ID_PATTERN = /^[a-z0-9][a-z0-9-]*$/;
export const MAX_SOURCE_LENGTH = 200_000;
export const MAX_REQUEST_BODY_BYTES = 800_000;

export type PreviewSummary = {
  id: string;
  title: string;
  description?: string;
  tags: string[];
  file: string;
  updatedAt?: string;
  ownerId?: string;
  dependencies?: PreviewDependencies;
  libraryCount?: number;
  fileCount?: number;
  shadcnTheme?: boolean;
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
  dependencies?: PreviewDependencies;
  files?: PreviewFiles;
  css?: string;
  shadcnTheme?: boolean;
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
  dependencies?: PreviewDependencies;
  shadcn?: string[];
  shadcnTheme?: boolean;
  css?: string;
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
  const dependencies = extractSourceDependencies(source);
  if (dependencies) {
    meta.dependencies = dependencies;
  }
  const shadcn = extractSourceShadcn(source);
  if (shadcn) {
    meta.shadcn = shadcn;
  }
  const shadcnTheme = extractSourceShadcnTheme(source);
  if (shadcnTheme !== undefined) {
    meta.shadcnTheme = shadcnTheme;
  }
  const css = extractSourceCss(source);
  if (css) {
    meta.css = css;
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
  if (record.dependencies && Object.keys(record.dependencies).length > 0) {
    summary.dependencies = record.dependencies;
  }
  const libraryCount = Object.keys(resolvedPackageMap(record)).length;
  if (libraryCount > 0) {
    summary.libraryCount = libraryCount;
  }
  const fileCount = record.files ? Object.keys(record.files).length : 0;
  if (fileCount > 0) {
    summary.fileCount = fileCount;
  }
  if (record.shadcnTheme) {
    summary.shadcnTheme = true;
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
