import {
  LabError,
  type PreviewRecord,
  type PreviewSummary,
  validateId,
} from "../src/lab/core.js";
import { applyPreviewFilters, parsePreviewFilters } from "../src/lab/filter.js";
import type { Authenticate, AuthUser } from "./auth.js";
import type { CreateInput, PreviewStore, UpdateInput } from "./github-store.js";

export type ApiResponse = {
  status: number;
  body: unknown;
};

export type ApiDeps = {
  store: PreviewStore;
  authenticate?: Authenticate;
  origin: string;
};

type RecordWithUrl = Omit<PreviewRecord, "ownerId"> & {
  file: string;
  url: string;
  canManage: boolean;
};
type SummaryWithUrl = Omit<PreviewSummary, "ownerId"> & {
  url: string;
  canManage: boolean;
};

function canManageRecord(
  record: { ownerId?: string },
  user: AuthUser | null,
): boolean {
  if (!user) {
    return false;
  }
  return !record.ownerId || record.ownerId === user.userId;
}

function withRecordUrl(
  record: PreviewRecord,
  origin: string,
  user: AuthUser | null,
): RecordWithUrl {
  const { ownerId, ...rest } = record;
  return {
    ...rest,
    file: `previews/${record.id}.tsx`,
    url: `${origin}/p/${encodeURIComponent(record.id)}`,
    canManage: canManageRecord({ ownerId }, user),
  };
}

function withSummaryUrl(
  summary: PreviewSummary,
  origin: string,
  user: AuthUser | null,
): SummaryWithUrl {
  const { ownerId, ...rest } = summary;
  return {
    ...rest,
    url: `${origin}/p/${encodeURIComponent(summary.id)}`,
    canManage: canManageRecord({ ownerId }, user),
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

function pickCreateInput(body: Record<string, unknown>): CreateInput {
  return {
    id: body.id,
    title: body.title,
    description: body.description,
    tags: body.tags,
    source: body.source,
    dependencies: body.dependencies,
    files: body.files,
    css: body.css,
    shadcnTheme: body.shadcnTheme,
  };
}

function pickUpdateInput(body: Record<string, unknown>): UpdateInput {
  return {
    title: body.title,
    description: body.description,
    tags: body.tags,
    source: body.source,
    dependencies: body.dependencies,
    files: body.files,
    css: body.css,
    shadcnTheme: body.shadcnTheme,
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
    const user = deps.authenticate
      ? await deps.authenticate(authorization)
      : null;

    function requireUser(): AuthUser {
      if (!user) {
        throw new LabError("Sign in required", 401);
      }
      return user;
    }

    function assertCanManage(record: PreviewRecord): void {
      if (record.ownerId && record.ownerId !== user?.userId) {
        throw new LabError("You can only change previews you own", 403);
      }
    }

    if (pathname === "/api/lab/config") {
      if (method !== "GET") {
        throw new LabError("Method not allowed", 405);
      }
      return {
        status: 200,
        body: {
          requiresAuth: Boolean(deps.authenticate),
          authProvider: deps.authenticate ? "clerk" : "none",
        },
      };
    }

    if (pathname === "/api/lab/previews") {
      if (method === "GET") {
        const previews = await deps.store.list();
        const visible = previews.filter((item) =>
          user ? !item.ownerId || item.ownerId === user.userId : !item.ownerId,
        );
        const filtered = applyPreviewFilters(
          visible,
          parsePreviewFilters(url.searchParams),
          { userId: user?.userId },
        );
        return {
          status: 200,
          body: {
            previews: filtered.map((item) =>
              withSummaryUrl(item, origin, user),
            ),
          },
        };
      }
      if (method === "POST") {
        const currentUser = requireUser();
        const input = pickCreateInput(parseBodyObject(body));
        const record = await deps.store.create({
          ...input,
          ownerId: currentUser.userId,
        });
        return {
          status: 201,
          body: { preview: withRecordUrl(record, origin, currentUser) },
        };
      }
      if (method === "DELETE") {
        const currentUser = requireUser();
        const id = url.searchParams.get("id");
        if (!id) {
          throw new LabError("Preview id is required", 400);
        }
        validateId(id);
        const existing = await deps.store.get(id);
        assertCanManage(existing);
        const removed = await deps.store.remove(id);
        return {
          status: 200,
          body: { preview: withSummaryUrl(removed, origin, currentUser) },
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
        body: { preview: withRecordUrl(record, origin, user) },
      };
    }
    if (method === "PUT" || method === "PATCH") {
      const currentUser = requireUser();
      const existing = await deps.store.get(id);
      assertCanManage(existing);
      const input = pickUpdateInput(parseBodyObject(body));
      const record = await deps.store.update(id, {
        ...input,
        ownerId: currentUser.userId,
      });
      return {
        status: 200,
        body: { preview: withRecordUrl(record, origin, currentUser) },
      };
    }
    if (method === "DELETE") {
      const currentUser = requireUser();
      const existing = await deps.store.get(id);
      assertCanManage(existing);
      const removed = await deps.store.remove(id);
      return {
        status: 200,
        body: { preview: withSummaryUrl(removed, origin, currentUser) },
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
