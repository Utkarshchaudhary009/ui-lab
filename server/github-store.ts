import {
  LabError,
  PREVIEW_ID_PATTERN,
  type PreviewRecord,
  previewFile,
  toSummary,
  validateId,
} from "../src/lab/core.js";
import {
  baseIdForTitle,
  conflictId,
  finalizeCreate,
  type PreviewStore,
  prepareCreate,
  updateRecordFor,
} from "./store-records.js";

export type {
  CreateInput,
  PreviewStore,
  UpdateInput,
} from "./store-records.js";

type StoredState = {
  version: 1;
  previews: Record<string, PreviewRecord>;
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
      const prepared = prepareCreate(input);
      const now = new Date().toISOString();
      return mutate(`lab: create ${prepared.title}`, (state) => {
        let id: string;
        if (prepared.explicitId) {
          if (state.previews[prepared.explicitId]) {
            throw new LabError(
              `Preview already exists: ${prepared.explicitId}`,
              409,
            );
          }
          id = prepared.explicitId;
        } else {
          id = conflictId(
            Object.keys(state.previews),
            baseIdForTitle(prepared.title),
          );
        }
        const record = finalizeCreate(prepared, id, now);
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
        const record = updateRecordFor(existing, input, now);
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
