import {
  extractSourceMeta,
  humanizeId,
  LabError,
  normalizeDescription,
  normalizeSource,
  normalizeTags,
  normalizeTitle,
  PREVIEW_ID_PATTERN,
  type PreviewRecord,
  type PreviewSummary,
  parsePreviewMeta,
  previewFile,
  slugForTitle,
  templateFor,
  toSummary,
  validateId,
} from "../src/lab/core.js";

type StoredState = {
  version: 1;
  previews: Record<string, PreviewRecord>;
};

export type CreateInput = {
  id?: unknown;
  title?: unknown;
  description?: unknown;
  tags?: unknown;
  source?: unknown;
};

export type UpdateInput = {
  title?: unknown;
  description?: unknown;
  tags?: unknown;
  source?: unknown;
};

export type PreviewStore = {
  list(): Promise<PreviewSummary[]>;
  get(id: string): Promise<PreviewRecord>;
  create(input: CreateInput): Promise<PreviewRecord>;
  update(id: string, input: UpdateInput): Promise<PreviewRecord>;
  remove(id: string): Promise<PreviewSummary>;
};

export type GitHubStoreConfig = {
  repo: string;
  token?: string;
  branch?: string;
  path?: string;
  fetchImpl?: typeof fetch;
};

function emptyState(): StoredState {
  return { version: 1, previews: {} };
}

function parseState(raw: string): StoredState {
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    throw new LabError("Preview store is corrupted", 500);
  }
  if (
    typeof data !== "object" ||
    data === null ||
    !("previews" in data) ||
    typeof (data as { previews?: unknown }).previews !== "object" ||
    (data as { previews?: unknown }).previews === null
  ) {
    return emptyState();
  }
  return {
    version: 1,
    previews: { ...(data as StoredState).previews },
  };
}

function conflictId(
  previews: Record<string, PreviewRecord>,
  base: string,
): string {
  if (!previews[base]) {
    return base;
  }
  for (let counter = 2; counter <= 1000; counter += 1) {
    const candidate = `${base.slice(0, 44)}-${counter}`;
    if (!previews[candidate]) {
      return candidate;
    }
  }
  throw new LabError("Too many previews with that title", 409);
}

function nextSourceForTitle(
  source: string,
  metaTitle: string,
  nextTitle: string,
  id: string,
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
  return parsePreviewMeta(next, id).title === nextTitle ? next : source;
}

export function createGitHubStore(config: GitHubStoreConfig): PreviewStore {
  const repo = config.repo;
  const branch = config.branch ?? "lab-data";
  const filePath = config.path ?? "lab.json";
  const token = config.token;
  const doFetch = config.fetchImpl ?? fetch;
  const apiBase = `https://api.github.com/repos/${repo}/contents/${filePath}`;

  function headers(hasBody: boolean): Record<string, string> {
    const result: Record<string, string> = {
      Accept: "application/vnd.github+json",
      "X-GitHub-Api-Version": "2022-11-28",
      "User-Agent": "ui-lab",
    };
    if (token) {
      result.Authorization = `Bearer ${token}`;
    }
    if (hasBody) {
      result["Content-Type"] = "application/json";
    }
    return result;
  }

  async function readState(): Promise<{
    state: StoredState;
    sha: string | null;
  }> {
    const response = await doFetch(
      `${apiBase}?ref=${encodeURIComponent(branch)}`,
      {
        headers: headers(false),
      },
    );
    if (response.status === 404) {
      return { state: emptyState(), sha: null };
    }
    if (!response.ok) {
      const detail = await safeError(response);
      throw new LabError(`Preview store read failed: ${detail}`, 502);
    }
    const payload = (await response.json()) as {
      content?: string;
      encoding?: string;
      sha?: string;
    };
    if (typeof payload.sha !== "string") {
      throw new LabError("Preview store response is invalid", 502);
    }
    if (!payload.content || payload.encoding !== "base64") {
      return { state: emptyState(), sha: payload.sha };
    }
    const raw = Buffer.from(
      payload.content.replace(/\n/g, ""),
      "base64",
    ).toString("utf8");
    return { state: parseState(raw), sha: payload.sha };
  }

  async function writeState(
    state: StoredState,
    sha: string | null,
    message: string,
  ): Promise<void> {
    const body: Record<string, unknown> = {
      message,
      content: Buffer.from(
        `${JSON.stringify(state, null, 2)}\n`,
        "utf8",
      ).toString("base64"),
      branch,
    };
    if (sha) {
      body.sha = sha;
    }
    const response = await doFetch(apiBase, {
      method: "PUT",
      headers: headers(true),
      body: JSON.stringify(body),
    });
    if (!response.ok) {
      const detail = await safeError(response);
      throw new LabError(
        `Preview store write failed: ${detail}`,
        response.status === 409 ? 409 : 502,
      );
    }
  }

  async function safeError(response: Response): Promise<string> {
    try {
      const payload = (await response.json()) as { message?: string };
      return payload.message ?? `GitHub responded ${response.status}`;
    } catch {
      return `GitHub responded ${response.status}`;
    }
  }

  async function mutate<T>(
    message: string,
    change: (state: StoredState) => {
      state: StoredState;
      result: T;
      conflict?: boolean;
    },
  ): Promise<T> {
    for (let attempt = 0; attempt < 5; attempt += 1) {
      const { state, sha } = await readState();
      const outcome = change(state);
      try {
        await writeState(outcome.state, sha, message);
        return outcome.result;
      } catch (error) {
        const retryable =
          (error instanceof LabError && error.status === 409) ||
          (error instanceof LabError &&
            /sha/i.test(error.message) &&
            /does not match|not match/i.test(error.message));
        if (!retryable) {
          throw error;
        }
      }
    }
    throw new LabError("Preview store was busy; try again", 409);
  }

  async function get(id: string): Promise<PreviewRecord> {
    validateId(id);
    const { state } = await readState();
    const record = state.previews[id];
    if (!record) {
      throw new LabError(`Preview not found: ${id}`, 404);
    }
    return record;
  }

  return {
    async list() {
      const { state } = await readState();
      return Object.values(state.previews)
        .map(toSummary)
        .sort((a, b) => a.title.localeCompare(b.title));
    },

    get,

    async create(input) {
      const hasSource = input.source !== undefined;
      const source = hasSource ? normalizeSource(input.source) : undefined;
      const explicitId =
        input.id !== undefined && input.id !== null && input.id !== ""
          ? validateId(input.id)
          : undefined;
      const parsed =
        source !== undefined ? extractSourceMeta(source) : undefined;
      const rawTitle =
        input.title !== undefined && input.title !== null && input.title !== ""
          ? input.title
          : (parsed?.title ??
            (explicitId ? humanizeId(explicitId) : undefined));
      const title = normalizeTitle(rawTitle);
      const description =
        input.description !== undefined
          ? normalizeDescription(input.description)
          : parsed?.description;
      const tags =
        input.tags !== undefined
          ? normalizeTags(input.tags)
          : (parsed?.tags ?? []);
      const now = new Date().toISOString();

      return mutate(`lab: create ${title}`, (state) => {
        let id: string;
        if (explicitId) {
          if (state.previews[explicitId]) {
            throw new LabError(`Preview already exists: ${explicitId}`, 409);
          }
          id = explicitId;
        } else {
          id = conflictId(state.previews, slugForTitle(title));
        }
        const finalSource =
          source !== undefined
            ? nextSourceForTitle(source, parsed?.title ?? title, title, id)
            : templateFor(id, title, tags, description);
        const record: PreviewRecord = {
          id,
          title,
          tags,
          source: finalSource,
          createdAt: now,
          updatedAt: now,
        };
        if (description) {
          record.description = description;
        }
        return {
          state: { ...state, previews: { ...state.previews, [id]: record } },
          result: record,
        };
      });
    },

    async update(id, input) {
      validateId(id);
      const now = new Date().toISOString();
      return mutate(`lab: update ${id}`, (state) => {
        const existing = state.previews[id];
        if (!existing) {
          throw new LabError(`Preview not found: ${id}`, 404);
        }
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
        const sourceMetaTitle =
          parsed?.title ?? extractSourceMeta(nextSource).title;
        const record: PreviewRecord = {
          id,
          title,
          tags,
          source:
            sourceMetaTitle !== undefined && sourceMetaTitle !== title
              ? nextSourceForTitle(nextSource, sourceMetaTitle, title, id)
              : nextSource,
          createdAt: existing.createdAt,
          updatedAt: now,
        };
        if (description) {
          record.description = description;
        }
        return {
          state: { ...state, previews: { ...state.previews, [id]: record } },
          result: record,
        };
      });
    },

    async remove(id) {
      validateId(id);
      return mutate(`lab: delete ${id}`, (state) => {
        const existing = state.previews[id];
        if (!existing) {
          throw new LabError(`Preview not found: ${id}`, 404);
        }
        const previews = { ...state.previews };
        delete previews[id];
        return {
          state: { ...state, previews },
          result: toSummary(existing),
        };
      });
    },
  };
}

export { PREVIEW_ID_PATTERN, previewFile };
