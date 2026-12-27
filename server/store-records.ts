import {
  computeRevisionHash,
  extractSourceMeta,
  humanizeId,
  isExpiredUnsaved,
  LabError,
  MAX_REVISIONS_PER_PREVIEW,
  normalizeDescription,
  normalizeMessage,
  normalizeRetentionDays,
  normalizeSource,
  normalizeTags,
  normalizeTitle,
  type PreviewRecord,
  type PreviewRevision,
  type PreviewRevisionSummary,
  type PreviewSummary,
  type PruneResult,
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
  ownerId?: string;
  message?: unknown;
  saved?: unknown;
};

export type UpdateInput = {
  title?: unknown;
  description?: unknown;
  tags?: unknown;
  source?: unknown;
  ownerId?: string;
  message?: unknown;
  saved?: unknown;
};

export type RestoreInput = {
  message?: unknown;
  ownerId?: string;
};

export type PruneOptions = {
  olderThanDays?: unknown;
  dryRun?: boolean;
  now?: Date;
  ownerId?: string;
};

export type PreviewStore = {
  list(): Promise<PreviewSummary[]>;
  get(id: string): Promise<PreviewRecord>;
  create(input: CreateInput): Promise<PreviewRecord>;
  update(id: string, input: UpdateInput): Promise<PreviewRecord>;
  remove(id: string): Promise<PreviewSummary>;
  listRevisions(id: string): Promise<PreviewRevisionSummary[]>;
  getRevision(id: string, ref: string): Promise<PreviewRevision>;
  restoreRevision(
    id: string,
    ref: string,
    options?: RestoreInput,
  ): Promise<PreviewRecord>;
  setSaved(id: string, saved: boolean): Promise<PreviewRecord>;
  prune(options?: PruneOptions): Promise<PruneResult>;
};

export type PreparedCreate = {
  explicitId?: string;
  title: string;
  description?: string;
  tags: string[];
  source?: string;
  sourceTitle?: string;
  ownerId?: string;
  message?: string;
  saved?: boolean;
};

export function normalizeSavedFlag(input: unknown): boolean | undefined {
  if (input === undefined || input === null) {
    return undefined;
  }
  if (typeof input === "boolean") {
    return input;
  }
  throw new LabError("saved must be a boolean", 400);
}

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
  const message = normalizeMessage(input.message);
  const saved = normalizeSavedFlag(input.saved);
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
  if (input.ownerId) {
    prepared.ownerId = input.ownerId;
  }
  if (message) {
    prepared.message = message;
  }
  if (saved !== undefined) {
    prepared.saved = saved;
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
    version: 1,
    saved: prepared.saved === true,
  };
  if (prepared.saved === true) {
    record.savedAt = now;
  }
  if (prepared.description) {
    record.description = prepared.description;
  }
  if (prepared.ownerId) {
    record.ownerId = prepared.ownerId;
  }
  return record;
}

export function hasContentChanged(
  prev: PreviewRecord,
  next: PreviewRecord,
): boolean {
  if (prev.title !== next.title) {
    return true;
  }
  if ((prev.description ?? "") !== (next.description ?? "")) {
    return true;
  }
  if (prev.source !== next.source) {
    return true;
  }
  if (prev.tags.length !== next.tags.length) {
    return true;
  }
  for (let i = 0; i < prev.tags.length; i += 1) {
    if (prev.tags[i] !== next.tags[i]) {
      return true;
    }
  }
  return false;
}

export function buildRevision(
  record: PreviewRecord,
  version: number,
  options: { message?: string; authorId?: string; createdAt?: string } = {},
): PreviewRevision {
  const revision: PreviewRevision = {
    previewId: record.id,
    version,
    rev: computeRevisionHash({
      previewId: record.id,
      version,
      title: record.title,
      description: record.description,
      tags: record.tags,
      source: record.source,
    }),
    title: record.title,
    tags: [...record.tags],
    source: record.source,
    createdAt: options.createdAt ?? record.updatedAt,
  };
  if (record.description) {
    revision.description = record.description;
  }
  if (options.message) {
    revision.message = options.message;
  }
  const authorId = options.authorId ?? record.ownerId;
  if (authorId) {
    revision.authorId = authorId;
  }
  return revision;
}

export function withBaselineRevision(
  record: PreviewRecord,
  revisions: PreviewRevision[],
): PreviewRevision[] {
  if (revisions.length > 0) {
    return revisions;
  }
  return [
    buildRevision(record, record.version ?? 1, {
      message: "Initial version",
      createdAt: record.updatedAt || record.createdAt,
      authorId: record.ownerId,
    }),
  ];
}

export function capRevisions(
  revisions: PreviewRevision[],
  max: number = MAX_REVISIONS_PER_PREVIEW,
): PreviewRevision[] {
  const sorted = [...revisions].sort((a, b) => a.version - b.version);
  if (sorted.length <= max) {
    return sorted;
  }
  return sorted.slice(sorted.length - max);
}

export function applySavedFlag(
  record: PreviewRecord,
  saved: boolean,
  now: string,
): PreviewRecord {
  const next: PreviewRecord = {
    ...record,
    saved,
  };
  if (saved) {
    next.savedAt = record.saved && record.savedAt ? record.savedAt : now;
  } else {
    delete next.savedAt;
  }
  return next;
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
  const sourceMetaTitle = parsed?.title ?? extractSourceMeta(nextSource).title;
  const savedInput = normalizeSavedFlag(input.saved);
  const saved = savedInput !== undefined ? savedInput : existing.saved;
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
    version: existing.version ?? 1,
  };
  if (description) {
    record.description = description;
  }
  const ownerId = existing.ownerId ?? input.ownerId;
  if (ownerId) {
    record.ownerId = ownerId;
  }
  if (saved !== undefined) {
    record.saved = saved;
    if (saved) {
      record.savedAt =
        existing.saved && existing.savedAt ? existing.savedAt : now;
    }
  }
  return record;
}

export function updateRecordWithRevision(
  existing: PreviewRecord,
  input: UpdateInput,
  now: string,
): { record: PreviewRecord; revision?: PreviewRevision } {
  const message = normalizeMessage(input.message);
  const nextBase = updateRecordFor(existing, input, now);
  const changed = hasContentChanged(existing, nextBase);
  const shouldBump = changed || message !== undefined;
  if (!shouldBump) {
    return {
      record: {
        ...nextBase,
        version: existing.version ?? 1,
        updatedAt: existing.updatedAt,
      },
    };
  }
  const nextVersion = (existing.version ?? 1) + 1;
  const record: PreviewRecord = { ...nextBase, version: nextVersion };
  const revision = buildRevision(record, nextVersion, {
    message,
    authorId: input.ownerId ?? existing.ownerId,
    createdAt: now,
  });
  return { record, revision };
}

export function planPrune(
  records: PreviewRecord[],
  options: PruneOptions = {},
): {
  cutoff: string;
  olderThanDays: number;
  dryRun: boolean;
  targets: PreviewRecord[];
} {
  const olderThanDays = normalizeRetentionDays(options.olderThanDays);
  const dryRun = options.dryRun === true;
  const nowMs = (options.now ?? new Date()).getTime();
  const cutoff = new Date(nowMs - olderThanDays * 86_400_000).toISOString();
  const targets = records.filter((record) => {
    if (options.ownerId && record.ownerId !== options.ownerId) {
      return false;
    }
    return isExpiredUnsaved(record, nowMs, olderThanDays);
  });
  return { cutoff, olderThanDays, dryRun, targets };
}

export function baseIdForTitle(title: string): string {
  return slugForTitle(title);
}
