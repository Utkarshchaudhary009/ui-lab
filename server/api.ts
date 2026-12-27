import {
  isInlineSafeContentType,
  LabError,
  MAX_ASSET_BYTES,
  normalizeAssetFilename,
  type PreviewAsset,
  type PreviewRecord,
  type PreviewSummary,
  toAssetInfo,
  validateAssetId,
  validateId,
} from "../src/lab/core.js";
import { diffRevisions } from "../src/lab/diff.js";
import { applyPreviewFilters, parsePreviewFilters } from "../src/lab/filter.js";
import type { AssetStore } from "./asset-store.js";
import type { Authenticate, AuthUser } from "./auth.js";
import type { CreateInput, PreviewStore, UpdateInput } from "./github-store.js";

export type ApiResponse = {
  status: number;
  body: unknown;
  rawBody?: Uint8Array;
  headers?: Record<string, string>;
};

export type UploadedAssetPayload = {
  filename: string;
  contentType?: string;
  data: Uint8Array;
};

export type ApiDeps = {
  store: PreviewStore;
  assetStore?: AssetStore;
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

function isUploadedAssetPayload(body: unknown): body is UploadedAssetPayload {
  return (
    typeof body === "object" &&
    body !== null &&
    "filename" in body &&
    "data" in body &&
    (body as { data?: unknown }).data instanceof Uint8Array
  );
}

function decodeBase64Bytes(raw: unknown): Uint8Array {
  if (typeof raw !== "string") {
    throw new LabError("dataBase64 is required", 400);
  }
  const stripped = raw.replace(/^data:[^;,]+;base64,/i, "").replace(/\s+/g, "");
  if (!stripped) {
    throw new LabError("Uploaded file is empty", 400);
  }
  if (!/^[A-Za-z0-9+/]*={0,2}$/.test(stripped) || stripped.length % 4 !== 0) {
    throw new LabError("Invalid base64 file data", 400);
  }
  const maxEncodedLength = Math.ceil(MAX_ASSET_BYTES / 3) * 4 + 4;
  if (stripped.length > maxEncodedLength) {
    throw new LabError(
      `File must be ${Math.floor(MAX_ASSET_BYTES / 1_000_000)} MB or smaller`,
      413,
    );
  }
  return new Uint8Array(Buffer.from(stripped, "base64"));
}

function encodeRfc5987(value: string): string {
  return encodeURIComponent(value).replace(
    /['()*]/g,
    (ch) => `%${ch.charCodeAt(0).toString(16).toUpperCase()}`,
  );
}

function contentDispositionFor(
  asset: PreviewAsset,
  forceDownload: boolean,
): string {
  const normalized = normalizeAssetFilename(asset.filename);
  const asciiName =
    normalized.replace(/[^\x20-\x7E]|["\\]/g, "_").trim() || "download";
  const mode =
    forceDownload || !isInlineSafeContentType(asset.contentType)
      ? "attachment"
      : "inline";
  if (asciiName === normalized) {
    return `${mode}; filename="${asciiName}"`;
  }
  return `${mode}; filename="${asciiName}"; filename*=UTF-8''${encodeRfc5987(normalized)}`;
}

function assetResponseHeaders(
  asset: PreviewAsset,
  forceDownload: boolean,
): Record<string, string> {
  return {
    "Content-Type": asset.contentType,
    "Content-Length": String(asset.size),
    "Content-Disposition": contentDispositionFor(asset, forceDownload),
    ETag: `"${asset.sha256}"`,
    "Cache-Control": "public, max-age=31536000, immutable",
    "X-Content-Type-Options": "nosniff",
    "Content-Security-Policy": "default-src 'none'; sandbox",
  };
}

function requireAssetStore(store: AssetStore | undefined): AssetStore {
  if (!store) {
    throw new LabError(
      "File uploads require MONGODB_URI to be configured",
      503,
    );
  }
  return store;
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
        const deletedAssets = deps.assetStore
          ? await deps.assetStore.removeAllForPreview(id)
          : 0;
        return {
          status: 200,
          body: {
            preview: withSummaryUrl(removed, origin, currentUser),
            ...(deps.assetStore ? { deletedAssets } : {}),
          },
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
      if (!result.dryRun && deps.assetStore) {
        for (const item of result.deleted) {
          await deps.assetStore.removeAllForPreview(item.id);
        }
      }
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
      const diff = diffRevisions(id, fromRev, toRev);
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

    const assetsMatch = pathname.match(
      /^\/api\/lab\/previews\/([^/]+)\/assets$/,
    );
    if (assetsMatch?.[1]) {
      const id = safeDecode(assetsMatch[1], "preview id");
      validateId(id);
      const assetStore = requireAssetStore(deps.assetStore);
      if (method === "GET") {
        await deps.store.get(id);
        const assets = await assetStore.list(id);
        return {
          status: 200,
          body: {
            previewId: id,
            assets: assets.map((item) => toAssetInfo(item)),
          },
        };
      }
      if (method === "POST") {
        const currentUser = requireUser();
        const existing = await deps.store.get(id);
        assertCanManage(existing);
        let filename: string;
        let contentType: string | undefined;
        let data: Uint8Array;
        if (isUploadedAssetPayload(body)) {
          filename = body.filename;
          contentType = body.contentType;
          data = body.data;
        } else {
          const parsedBody = parseBodyObject(body);
          filename =
            typeof parsedBody.filename === "string" ? parsedBody.filename : "";
          contentType =
            typeof parsedBody.contentType === "string"
              ? parsedBody.contentType
              : undefined;
          data = decodeBase64Bytes(parsedBody.dataBase64);
        }
        const asset = await assetStore.upload({
          previewId: id,
          filename,
          contentType,
          data,
          ownerId: currentUser.userId,
        });
        return {
          status: 201,
          body: { asset: toAssetInfo(asset) },
        };
      }
      throw new LabError("Method not allowed", 405);
    }

    const assetItemMatch = pathname.match(
      /^\/api\/lab\/previews\/([^/]+)\/assets\/([^/]+)$/,
    );
    if (assetItemMatch?.[1] && assetItemMatch[2]) {
      const id = safeDecode(assetItemMatch[1], "preview id");
      const assetId = safeDecode(assetItemMatch[2], "asset id");
      validateId(id);
      validateAssetId(assetId);
      const assetStore = requireAssetStore(deps.assetStore);
      if (method === "GET") {
        await deps.store.get(id);
        const download = await assetStore.get(id, assetId);
        const forceDownload = url.searchParams.get("download") === "1";
        return {
          status: 200,
          body: null,
          rawBody: download.data,
          headers: assetResponseHeaders(download.asset, forceDownload),
        };
      }
      if (method === "DELETE") {
        requireUser();
        const existing = await deps.store.get(id);
        assertCanManage(existing);
        const removed = await assetStore.remove(id, assetId);
        return {
          status: 200,
          body: { asset: toAssetInfo(removed) },
        };
      }
      throw new LabError("Method not allowed", 405);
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
      const deletedAssets = deps.assetStore
        ? await deps.assetStore.removeAllForPreview(id)
        : 0;
      return {
        status: 200,
        body: {
          preview: withSummaryUrl(removed, origin, currentUser),
          ...(deps.assetStore ? { deletedAssets } : {}),
        },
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
