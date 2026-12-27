import {
  LabError,
  type PreviewRecord,
  type PreviewSummary,
  validateId,
} from "../src/lab/core.js";
import { unifiedDiff } from "../src/lab/diff.js";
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
    message: body.message,
    saved: body.saved,
  };
}

function pickUpdateInput(body: Record<string, unknown>): UpdateInput {
  return {
    title: body.title,
    description: body.description,
    tags: body.tags,
    source: body.source,
    message: body.message,
    saved: body.saved,
  };
}

function safeDecode(segment: string, label: string): string {
  try {
    return decodeURIComponent(segment);
  } catch {
    throw new LabError(`Invalid ${label}`, 400);
  }
}

function parseOptionalLimit(raw: string | null): number | undefined {
  if (raw === null || raw.trim() === "") {
    return undefined;
  }
  const value = Number(raw);
  if (!Number.isInteger(value) || value < 1 || value > 100) {
    throw new LabError("limit must be an integer between 1 and 100", 400);
  }
  return value;
}

function parseOptionalDryRun(
  bodyValue: unknown,
  queryValue: string | null,
): boolean {
  if (bodyValue !== undefined) {
    if (typeof bodyValue !== "boolean") {
      throw new LabError("dryRun must be a boolean", 400);
    }
    return bodyValue;
  }
  if (queryValue === null || queryValue.trim() === "") {
    return false;
  }
  const value = queryValue.trim().toLowerCase();
  if (value === "true" || value === "1") {
    return true;
  }
  if (value === "false" || value === "0") {
    return false;
  }
  throw new LabError("dryRun must be true or false", 400);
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

    if (pathname === "/api/lab/prune") {
      if (method !== "POST") {
        throw new LabError("Method not allowed", 405);
      }
      const currentUser = requireUser();
      const parsedBody = parseBodyObject(body);
      const olderThanDays =
        parsedBody.days ?? url.searchParams.get("days") ?? undefined;
      const dryRun = parseOptionalDryRun(
        parsedBody.dryRun,
        url.searchParams.get("dryRun"),
      );
      const result = await deps.store.prune({
        olderThanDays,
        dryRun,
        ownerId: currentUser.userId,
      });
      return {
        status: 200,
        body: {
          ...result,
          deleted: result.deleted.map((item) =>
            withSummaryUrl(item, origin, currentUser),
          ),
        },
      };
    }

    const versionsMatch = pathname.match(
      /^\/api\/lab\/previews\/([^/]+)\/versions$/,
    );
    if (versionsMatch?.[1]) {
      const id = safeDecode(versionsMatch[1], "preview id");
      validateId(id);
      if (method !== "GET") {
        throw new LabError("Method not allowed", 405);
      }
      const preview = await deps.store.get(id);
      const limit = parseOptionalLimit(url.searchParams.get("limit"));
      const allVersions = await deps.store.listRevisions(id);
      const versions = limit ? allVersions.slice(0, limit) : allVersions;
      return {
        status: 200,
        body: {
          previewId: id,
          currentVersion: preview.version ?? 1,
          versions,
        },
      };
    }

    const versionRefMatch = pathname.match(
      /^\/api\/lab\/previews\/([^/]+)\/versions\/([^/]+)$/,
    );
    if (versionRefMatch?.[1] && versionRefMatch[2]) {
      const id = safeDecode(versionRefMatch[1], "preview id");
      const ref = safeDecode(versionRefMatch[2], "revision ref");
      validateId(id);
      if (method !== "GET") {
        throw new LabError("Method not allowed", 405);
      }
      const revision = await deps.store.getRevision(id, ref);
      return {
        status: 200,
        body: { revision },
      };
    }

    const diffMatch = pathname.match(/^\/api\/lab\/previews\/([^/]+)\/diff$/);
    if (diffMatch?.[1]) {
      const id = safeDecode(diffMatch[1], "preview id");
      validateId(id);
      if (method !== "GET") {
        throw new LabError("Method not allowed", 405);
      }
      const preview = await deps.store.get(id);
      const fromParam = url.searchParams.get("from")?.trim() || "";
      const toParam = url.searchParams.get("to")?.trim() || "HEAD";
      const toRev = await deps.store.getRevision(id, toParam);
      if (!fromParam && (preview.version ?? 1) <= 1) {
        return {
          status: 200,
          body: {
            previewId: id,
            from: `v${toRev.version}`,
            to: `v${toRev.version}`,
            fromRev: toRev.rev,
            toRev: toRev.rev,
            diff: "",
            changed: false,
          },
        };
      }
      const fromRev = await deps.store.getRevision(id, fromParam || "HEAD~1");
      const diff = unifiedDiff(fromRev.source, toRev.source, {
        fromLabel: `${id}@v${fromRev.version} (${fromRev.rev})`,
        toLabel: `${id}@v${toRev.version} (${toRev.rev})`,
      });
      return {
        status: 200,
        body: {
          previewId: id,
          from: `v${fromRev.version}`,
          to: `v${toRev.version}`,
          fromRev: fromRev.rev,
          toRev: toRev.rev,
          diff,
          changed: diff.length > 0,
        },
      };
    }

    const restoreMatch = pathname.match(
      /^\/api\/lab\/previews\/([^/]+)\/restore$/,
    );
    if (restoreMatch?.[1]) {
      const id = safeDecode(restoreMatch[1], "preview id");
      validateId(id);
      if (method !== "POST") {
        throw new LabError("Method not allowed", 405);
      }
      const currentUser = requireUser();
      const existing = await deps.store.get(id);
      assertCanManage(existing);
      const parsedBody = parseBodyObject(body);
      const ref = parsedBody.ref;
      if (typeof ref !== "string" || !ref.trim()) {
        throw new LabError("Revision ref is required", 400);
      }
      const restored = await deps.store.restoreRevision(id, ref, {
        message: parsedBody.message,
        ownerId: currentUser.userId,
      });
      return {
        status: 200,
        body: { preview: withRecordUrl(restored, origin, currentUser) },
      };
    }

    const saveMatch = pathname.match(
      /^\/api\/lab\/previews\/([^/]+)\/(save|unsave)$/,
    );
    if (saveMatch?.[1] && saveMatch[2]) {
      const id = safeDecode(saveMatch[1], "preview id");
      validateId(id);
      const action = saveMatch[2];
      const targetSaved =
        action === "save"
          ? method === "POST"
            ? true
            : method === "DELETE"
              ? false
              : undefined
          : method === "POST"
            ? false
            : undefined;
      if (targetSaved === undefined) {
        throw new LabError("Method not allowed", 405);
      }
      const currentUser = requireUser();
      const existing = await deps.store.get(id);
      assertCanManage(existing);
      const updated = await deps.store.setSaved(id, targetSaved);
      return {
        status: 200,
        body: { preview: withRecordUrl(updated, origin, currentUser) },
      };
    }

    const match = pathname.match(/^\/api\/lab\/previews\/([^/]+)$/);
    if (!match?.[1]) {
      throw new LabError("Not found", 404);
    }
    const id = safeDecode(match[1], "preview id");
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
