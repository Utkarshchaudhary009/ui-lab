import {
  LabError,
  type PreviewRecord,
  type PreviewSummary,
  validateId,
} from "../src/lab/core.js";
import type { CreateInput, PreviewStore, UpdateInput } from "./github-store.js";

export type ApiResponse = {
  status: number;
  body: unknown;
};

export type ApiDeps = {
  store: PreviewStore;
  writeToken?: string;
  origin: string;
};

type RecordWithUrl = PreviewRecord & { file: string; url: string };
type SummaryWithUrl = PreviewSummary & { url: string };

function withRecordUrl(record: PreviewRecord, origin: string): RecordWithUrl {
  return {
    ...record,
    file: `previews/${record.id}.tsx`,
    url: `${origin}/p/${encodeURIComponent(record.id)}`,
  };
}

function withSummaryUrl(
  summary: PreviewSummary,
  origin: string,
): SummaryWithUrl {
  return {
    ...summary,
    url: `${origin}/p/${encodeURIComponent(summary.id)}`,
  };
}

function parseBodyObject(body: unknown): Record<string, unknown> {
  if (body === undefined || body === null) {
    return {};
  }
  if (typeof body !== "object" || Array.isArray(body)) {
    throw new LabError("Request body must be a JSON object", 400);
  }
  return body as Record<string, unknown>;
}

function unauthorized(
  deps: ApiDeps,
  authorization: string | undefined,
): boolean {
  if (!deps.writeToken) {
    return false;
  }
  return authorization !== `Bearer ${deps.writeToken}`;
}

function pickCreateInput(body: Record<string, unknown>): CreateInput {
  return {
    id: body.id,
    title: body.title,
    description: body.description,
    tags: body.tags,
    source: body.source,
  };
}

function pickUpdateInput(body: Record<string, unknown>): UpdateInput {
  return {
    title: body.title,
    description: body.description,
    tags: body.tags,
    source: body.source,
  };
}

export async function handleLabApi(
  method: string,
  url: URL,
  body: unknown,
  authorization: string | undefined,
  deps: ApiDeps,
): Promise<ApiResponse> {
  const origin = deps.origin.replace(/\/+$/, "");
  const pathname = url.pathname.replace(/\/+$/, "") || "/";

  try {
    if (pathname === "/api/lab/config") {
      if (method !== "GET") {
        throw new LabError("Method not allowed", 405);
      }
      return {
        status: 200,
        body: { requiresAuth: Boolean(deps.writeToken) },
      };
    }

    if (pathname === "/api/lab/previews") {
      if (method === "GET") {
        const previews = await deps.store.list();
        return {
          status: 200,
          body: {
            previews: previews.map((item) => withSummaryUrl(item, origin)),
          },
        };
      }
      if (method === "POST") {
        if (unauthorized(deps, authorization)) {
          throw new LabError("Write token required", 401);
        }
        const input = pickCreateInput(parseBodyObject(body));
        const record = await deps.store.create(input);
        return {
          status: 201,
          body: { preview: withRecordUrl(record, origin) },
        };
      }
      if (method === "DELETE") {
        if (unauthorized(deps, authorization)) {
          throw new LabError("Write token required", 401);
        }
        const id = url.searchParams.get("id");
        if (!id) {
          throw new LabError("Preview id is required", 400);
        }
        validateId(id);
        const removed = await deps.store.remove(id);
        return {
          status: 200,
          body: { preview: withSummaryUrl(removed, origin) },
        };
      }
      throw new LabError("Method not allowed", 405);
    }

    const match = pathname.match(/^\/api\/lab\/previews\/([^/]+)$/);
    if (!match?.[1]) {
      throw new LabError("Not found", 404);
    }
    let id: string;
    try {
      id = decodeURIComponent(match[1]);
    } catch {
      throw new LabError("Invalid preview id", 400);
    }
    validateId(id);

    if (method === "GET") {
      const record = await deps.store.get(id);
      return {
        status: 200,
        body: { preview: withRecordUrl(record, origin) },
      };
    }
    if (method === "PUT" || method === "PATCH") {
      if (unauthorized(deps, authorization)) {
        throw new LabError("Write token required", 401);
      }
      const input = pickUpdateInput(parseBodyObject(body));
      const record = await deps.store.update(id, input);
      return {
        status: 200,
        body: { preview: withRecordUrl(record, origin) },
      };
    }
    if (method === "DELETE") {
      if (unauthorized(deps, authorization)) {
        throw new LabError("Write token required", 401);
      }
      const removed = await deps.store.remove(id);
      return {
        status: 200,
        body: { preview: withSummaryUrl(removed, origin) },
      };
    }
    throw new LabError("Method not allowed", 405);
  } catch (error) {
    if (error instanceof LabError) {
      return { status: error.status, body: { error: error.message } };
    }
    const message = error instanceof Error ? error.message : "Unexpected error";
    return { status: 500, body: { error: message } };
  }
}
