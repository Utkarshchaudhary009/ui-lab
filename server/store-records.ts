import {
  extractSourceMeta,
  humanizeId,
  LabError,
  normalizeCss,
  normalizeDependencies,
  normalizeDescription,
  normalizeFiles,
  normalizeShadcnTheme,
  normalizeSource,
  normalizeTags,
  normalizeTitle,
  type PreviewDependencies,
  type PreviewFiles,
  type PreviewRecord,
  type PreviewSummary,
  slugForTitle,
  templateFor,
  validateId,
} from "../src/lab/core.js";

export type CreateInput = {
  id?: unknown;
  title?: unknown;
  description?: unknown;
  tags?: unknown;
  source?: unknown;
  dependencies?: unknown;
  files?: unknown;
  css?: unknown;
  shadcnTheme?: unknown;
  ownerId?: string;
};

export type UpdateInput = {
  title?: unknown;
  description?: unknown;
  tags?: unknown;
  source?: unknown;
  dependencies?: unknown;
  files?: unknown;
  css?: unknown;
  shadcnTheme?: unknown;
  ownerId?: string;
};

export type PreviewStore = {
  list(): Promise<PreviewSummary[]>;
  get(id: string): Promise<PreviewRecord>;
  create(input: CreateInput): Promise<PreviewRecord>;
  update(id: string, input: UpdateInput): Promise<PreviewRecord>;
  remove(id: string): Promise<PreviewSummary>;
};

export type PreparedCreate = {
  explicitId?: string;
  title: string;
  description?: string;
  tags: string[];
  source?: string;
  sourceTitle?: string;
  dependencies?: PreviewDependencies;
  files?: PreviewFiles;
  css?: string;
  shadcnTheme?: boolean;
  ownerId?: string;
};

export function nextSourceForTitle(
  source: string,
  metaTitle: string,
  nextTitle: string,
): string {
  if (metaTitle === nextTitle) {
    return source;
  }
  const titlePattern = /(title\s*:\s*)("(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*')/;
  if (!titlePattern.test(source)) {
    return source;
  }
  const next = source.replace(
    titlePattern,
    (_match, prefix: string) => `${prefix}${JSON.stringify(nextTitle)}`,
  );
  return extractSourceMeta(next).title === nextTitle ? next : source;
}

export function conflictId(
  existingIds: Iterable<string>,
  base: string,
): string {
  const taken = new Set(existingIds);
  if (!taken.has(base)) {
    return base;
  }
  for (let counter = 2; counter <= 1000; counter += 1) {
    const candidate = `${base.slice(0, 44)}-${counter}`;
    if (!taken.has(candidate)) {
      return candidate;
    }
  }
  throw new LabError("Too many previews with that title", 409);
}

export function prepareCreate(input: CreateInput): PreparedCreate {
  const hasSource = input.source !== undefined;
  const source = hasSource ? normalizeSource(input.source) : undefined;
  const explicitId =
    input.id !== undefined && input.id !== null && input.id !== ""
      ? validateId(input.id)
      : undefined;
  const parsed = source !== undefined ? extractSourceMeta(source) : undefined;
  const rawTitle =
    input.title !== undefined && input.title !== null && input.title !== ""
      ? input.title
      : (parsed?.title ?? (explicitId ? humanizeId(explicitId) : undefined));
  const title = normalizeTitle(rawTitle);
  const description =
    input.description !== undefined
      ? normalizeDescription(input.description)
      : parsed?.description;
  const tags =
    input.tags !== undefined ? normalizeTags(input.tags) : (parsed?.tags ?? []);
  const dependencies =
    input.dependencies !== undefined
      ? normalizeDependencies(input.dependencies)
      : parsed?.dependencies
        ? normalizeDependencies(parsed.dependencies)
        : undefined;
  const files = normalizeFiles(input.files);
  const css = input.css !== undefined ? normalizeCss(input.css) : parsed?.css;
  const shadcnTheme =
    input.shadcnTheme !== undefined
      ? normalizeShadcnTheme(input.shadcnTheme)
      : parsed?.shadcnTheme
        ? true
        : undefined;
  const prepared: PreparedCreate = {
    title,
    tags,
  };
  if (explicitId) {
    prepared.explicitId = explicitId;
  }
  if (description) {
    prepared.description = description;
  }
  if (source !== undefined) {
    prepared.source = source;
    if (parsed?.title !== undefined) {
      prepared.sourceTitle = parsed.title;
    }
  }
  if (dependencies) {
    prepared.dependencies = dependencies;
  }
  if (files) {
    prepared.files = files;
  }
  if (css) {
    prepared.css = css;
  }
  if (shadcnTheme) {
    prepared.shadcnTheme = true;
  }
  if (input.ownerId) {
    prepared.ownerId = input.ownerId;
  }
  return prepared;
}

export function finalizeCreate(
  prepared: PreparedCreate,
  id: string,
  now: string,
): PreviewRecord {
  const finalSource =
    prepared.source !== undefined
      ? nextSourceForTitle(
          prepared.source,
          prepared.sourceTitle ?? prepared.title,
          prepared.title,
        )
      : templateFor(id, prepared.title, prepared.tags, prepared.description);
  const record: PreviewRecord = {
    id,
    title: prepared.title,
    tags: prepared.tags,
    source: finalSource,
    createdAt: now,
    updatedAt: now,
  };
  if (prepared.description) {
    record.description = prepared.description;
  }
  if (prepared.dependencies) {
    record.dependencies = prepared.dependencies;
  }
  if (prepared.files) {
    record.files = prepared.files;
  }
  if (prepared.css) {
    record.css = prepared.css;
  }
  if (prepared.shadcnTheme) {
    record.shadcnTheme = true;
  }
  if (prepared.ownerId) {
    record.ownerId = prepared.ownerId;
  }
  return record;
}

export function updateRecordFor(
  existing: PreviewRecord,
  input: UpdateInput,
  now: string,
): PreviewRecord {
  const hasSource = input.source !== undefined;
  const nextSource = hasSource
    ? normalizeSource(input.source)
    : existing.source;
  const parsed = hasSource ? extractSourceMeta(nextSource) : undefined;
  const title =
    input.title !== undefined
      ? normalizeTitle(input.title)
      : (parsed?.title ?? existing.title);
  const description =
    input.description !== undefined
      ? normalizeDescription(input.description)
      : (parsed?.description ?? existing.description);
  const tags =
    input.tags !== undefined
      ? normalizeTags(input.tags)
      : parsed?.tags !== undefined
        ? normalizeTags(parsed.tags)
        : existing.tags;
  const dependencies =
    input.dependencies !== undefined
      ? normalizeDependencies(input.dependencies)
      : hasSource
        ? parsed?.dependencies
          ? normalizeDependencies(parsed.dependencies)
          : undefined
        : existing.dependencies;
  const files =
    input.files !== undefined ? normalizeFiles(input.files) : existing.files;
  const css =
    input.css !== undefined
      ? normalizeCss(input.css)
      : (parsed?.css ?? existing.css);
  const shadcnTheme =
    input.shadcnTheme !== undefined
      ? normalizeShadcnTheme(input.shadcnTheme)
      : parsed?.shadcnTheme !== undefined
        ? normalizeShadcnTheme(parsed.shadcnTheme)
        : existing.shadcnTheme;
  const sourceMetaTitle = parsed?.title ?? extractSourceMeta(nextSource).title;
  const record: PreviewRecord = {
    id: existing.id,
    title,
    tags,
    source:
      sourceMetaTitle !== undefined && sourceMetaTitle !== title
        ? nextSourceForTitle(nextSource, sourceMetaTitle, title)
        : nextSource,
    createdAt: existing.createdAt,
    updatedAt: now,
  };
  if (description) {
    record.description = description;
  }
  if (dependencies) {
    record.dependencies = dependencies;
  }
  if (files) {
    record.files = files;
  }
  if (css) {
    record.css = css;
  }
  if (shadcnTheme) {
    record.shadcnTheme = true;
  }
  const ownerId = existing.ownerId ?? input.ownerId;
  if (ownerId) {
    record.ownerId = ownerId;
  }
  return record;
}

export function baseIdForTitle(title: string): string {
  return slugForTitle(title);
}
