import { timingSafeEqual } from "node:crypto";
import type { IncomingMessage, ServerResponse } from "node:http";
import {
  DEFAULT_RETENTION_DAYS,
  LabError,
  MAX_ASSET_BYTES,
} from "../src/lab/core.js";
import {
  createAgentKeyAuthenticate,
  createAgentKeyService,
  createMemoryAgentKeyStore,
  createMongoAgentKeyStore,
  handleAgentKeysApi,
} from "./agent-keys.js";
import { handleLabApi, type UploadedAssetPayload } from "./api.js";
import { type AssetStore, createMongoAssetStore } from "./asset-store.js";
import { createClerkAuth } from "./auth.js";
import { discoveryKindForPath, serveDiscoveryRequest } from "./discovery.js";
import { createGitHubStore } from "./github-store.js";
import { serveMcpRequest } from "./mcp.js";
import { createMongoStore } from "./mongo-store.js";

const MAX_BODY_BYTES = 300_000;
const MAX_ASSET_BODY_BYTES = 5_800_000;
export const ASSET_UPLOAD_PATH_RE = /^\/api\/lab\/previews\/[^/]+\/assets\/?$/;

function originFromRequest(req: IncomingMessage): string {
  const forwardedProto = req.headers["x-forwarded-proto"];
  const forwardedHost = req.headers["x-forwarded-host"];
  const protoValue = Array.isArray(forwardedProto)
    ? forwardedProto[0]
    : forwardedProto;
  const hostValue = Array.isArray(forwardedHost)
    ? forwardedHost[0]
    : forwardedHost;
  const proto = protoValue?.split(",")[0]?.trim() || "https";
  const host =
    hostValue?.split(",")[0]?.trim() || req.headers.host || "localhost";
  return `${proto}://${host}`;
}

function storeFromEnv() {
  const mongoUri = process.env.MONGODB_URI;
  if (mongoUri) {
    return createMongoStore({
      uri: mongoUri,
      dbName: process.env.LAB_MONGODB_DB || "ui-lab",
    });
  }
  const repo = process.env.LAB_GITHUB_REPO;
  if (!repo) {
    throw new LabError(
      "MONGODB_URI or LAB_GITHUB_REPO must be configured",
      500,
    );
  }
  return createGitHubStore({
    repo,
    token: process.env.LAB_GITHUB_TOKEN,
    branch: process.env.LAB_DATA_BRANCH || "lab-data",
    path: process.env.LAB_DATA_PATH || "lab.json",
  });
}

function assetStoreFromEnv(): AssetStore | undefined {
  const mongoUri = process.env.MONGODB_URI;
  if (!mongoUri) {
    return undefined;
  }
  return createMongoAssetStore({
    uri: mongoUri,
    dbName: process.env.LAB_MONGODB_DB || "ui-lab",
  });
}

function agentKeyServiceFromEnv() {
  const mongoUri = process.env.MONGODB_URI;
  if (!mongoUri) {
    throw new LabError("MONGODB_URI must be configured for agent keys", 500);
  }
  return createAgentKeyService({
    store: createMongoAgentKeyStore({
      uri: mongoUri,
      dbName: process.env.LAB_MONGODB_DB || "ui-lab",
    }),
    hashSecret: process.env.LAB_KEY_HASH_SECRET,
  });
}

async function readRawBytes(
  req: IncomingMessage,
  maxBytes: number,
): Promise<Uint8Array> {
  const parsedBody = (req as IncomingMessage & { body?: unknown }).body;
  if (parsedBody !== undefined) {
    if (Buffer.isBuffer(parsedBody)) {
      if (parsedBody.byteLength > maxBytes) {
        throw new LabError("Request body too large", 413);
      }
      return new Uint8Array(parsedBody);
    }
    if (parsedBody instanceof Uint8Array) {
      if (parsedBody.byteLength > maxBytes) {
        throw new LabError("Request body too large", 413);
      }
      return parsedBody;
    }
    if (typeof parsedBody === "string") {
      const buf = Buffer.from(parsedBody, "latin1");
      if (buf.byteLength > maxBytes) {
        throw new LabError("Request body too large", 413);
      }
      return new Uint8Array(buf);
    }
  }
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    size += buffer.length;
    if (size > maxBytes) {
      throw new LabError("Request body too large", 413);
    }
    chunks.push(buffer);
  }
  return new Uint8Array(Buffer.concat(chunks));
}

export async function readAssetUploadBody(
  req: IncomingMessage,
  url: URL,
): Promise<unknown> {
  const rawContentType =
    typeof req.headers["content-type"] === "string"
      ? req.headers["content-type"]
      : "";
  const lowerType = rawContentType.toLowerCase();
  if (lowerType.startsWith("multipart/form-data")) {
    const bytes = await readRawBytes(req, MAX_ASSET_BODY_BYTES);
    const request = new Request(url.toString(), {
      method: "POST",
      headers: { "Content-Type": rawContentType },
      body: Buffer.from(bytes),
    });
    let formData: FormData;
    try {
      formData = await request.formData();
    } catch {
      throw new LabError("Invalid multipart form upload", 400);
    }
    const file = formData.get("file");
    if (!(file instanceof File)) {
      throw new LabError("Upload must include a 'file' field", 400);
    }
    if (file.size > MAX_ASSET_BYTES) {
      throw new LabError(
        `File must be ${Math.floor(MAX_ASSET_BYTES / 1_000_000)} MB or smaller`,
        413,
      );
    }
    const customName = formData.get("filename");
    const customType = formData.get("contentType");
    const payload: UploadedAssetPayload = {
      filename:
        typeof customName === "string" && customName.trim()
          ? customName
          : file.name,
      contentType:
        typeof customType === "string" && customType.trim()
          ? customType
          : file.type || undefined,
      data: new Uint8Array(await file.arrayBuffer()),
    };
    return payload;
  }
  if (lowerType.startsWith("application/json") || !rawContentType) {
    return readBody(req, MAX_ASSET_BODY_BYTES);
  }
  const data = await readRawBytes(req, MAX_ASSET_BYTES);
  const headerName = req.headers["x-filename"];
  const rawFilename =
    url.searchParams.get("filename") ||
    (typeof headerName === "string" ? decodeHeaderFilename(headerName) : "") ||
    "upload";
  return {
    filename: rawFilename,
    contentType: rawContentType,
    data,
  } satisfies UploadedAssetPayload;
}

function decodeHeaderFilename(raw: string): string {
  try {
    return decodeURIComponent(raw);
  } catch {
    return raw;
  }
}

async function readBody(
  req: IncomingMessage,
  maxBytes: number = MAX_BODY_BYTES,
): Promise<unknown> {
  const parsedBody = (req as IncomingMessage & { body?: unknown }).body;
  if (parsedBody !== undefined) {
    if (typeof parsedBody === "string") {
      if (!parsedBody.trim()) {
        return {};
      }
      try {
        return JSON.parse(parsedBody);
      } catch {
        throw new LabError("Invalid JSON body", 400);
      }
    }
    if (Buffer.isBuffer(parsedBody)) {
      try {
        return JSON.parse(parsedBody.toString("utf8"));
      } catch {
        throw new LabError("Invalid JSON body", 400);
      }
    }
    return parsedBody;
  }
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    size += buffer.length;
    if (size > maxBytes) {
      throw new LabError("Request body too large", 413);
    }
    chunks.push(buffer);
  }
  if (chunks.length === 0) {
    return {};
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch {
    throw new LabError("Invalid JSON body", 400);
  }
}

function sendJson(res: ServerResponse, status: number, body: unknown): void {
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Headers", "Authorization, Content-Type");
  res.setHeader(
    "Access-Control-Allow-Methods",
    "GET, POST, PUT, PATCH, DELETE, OPTIONS",
  );
  res.end(JSON.stringify(body));
}

export async function serveLabRequest(
  req: IncomingMessage,
  res: ServerResponse,
): Promise<void> {
  const method = (req.method ?? "GET").toUpperCase();
  if (method === "OPTIONS") {
    sendJson(res, 204, {});
    return;
  }
  const origin = originFromRequest(req);
  const url = new URL(req.url ?? "/", origin);
  const labPathOverride = url.searchParams.get("__lab_path");
  if (
    labPathOverride?.startsWith("/api/lab/") &&
    !labPathOverride.includes("..")
  ) {
    url.pathname = labPathOverride;
    url.searchParams.delete("__lab_path");
  }
  if (discoveryKindForPath(url.pathname)) {
    await serveDiscoveryRequest(req, res);
    return;
  }
  try {
    const isAssetUpload =
      method === "POST" && ASSET_UPLOAD_PATH_RE.test(url.pathname);
    const body =
      method === "POST" || method === "PUT" || method === "PATCH"
        ? isAssetUpload
          ? await readAssetUploadBody(req, url)
          : await readBody(req)
        : undefined;
    const auth = createClerkAuth({
      secretKey: process.env.CLERK_SECRET_KEY,
      publishableKey: process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY,
      origin,
    });
    const mongoUri = process.env.MONGODB_URI;
    const agentKeyStore = mongoUri
      ? createMongoAgentKeyStore({
          uri: mongoUri,
          dbName: process.env.LAB_MONGODB_DB || "ui-lab",
        })
      : createMemoryAgentKeyStore();
    const authenticateAgentKey = createAgentKeyAuthenticate(
      agentKeyStore,
      process.env.LAB_KEY_HASH_SECRET,
    );
    const authenticate = async (authorization: string | undefined) =>
      (await authenticateAgentKey(authorization)) ??
      auth.authenticate(authorization);
    const authenticateForResource = async (
      authorization: string | undefined,
      resourceUrl: string,
    ) =>
      (await authenticateAgentKey(authorization)) ??
      auth.authenticateForResource(authorization, resourceUrl);
    const authorization =
      typeof req.headers.authorization === "string"
        ? req.headers.authorization
        : undefined;

    const assetStore = assetStoreFromEnv();
    if (url.pathname.replace(/\/+$/, "") === "/api/mcp") {
      await serveMcpRequest(req, res, {
        store: storeFromEnv(),
        assetStore,
        authenticateForResource,
        origin,
        body,
      });
      return;
    }

    const isKeysRoute = /^\/api\/lab\/keys(?:\/|$)/.test(url.pathname);
    if (isKeysRoute) {
      const keyResult = await handleAgentKeysApi(
        method,
        url,
        body,
        authorization,
        {
          authenticate,
          service: agentKeyServiceFromEnv(),
          origin,
        },
      );
      sendJson(res, keyResult.status, keyResult.body);
      return;
    }
    const result = await handleLabApi(method, url, body, authorization, {
      store: storeFromEnv(),
      assetStore,
      authenticate,
      origin,
    });
    if (result.rawBody !== undefined) {
      res.statusCode = result.status;
      res.setHeader("Access-Control-Allow-Origin", "*");
      if (result.headers) {
        for (const [key, value] of Object.entries(result.headers)) {
          res.setHeader(key, value);
        }
      }
      res.end(Buffer.from(result.rawBody));
      return;
    }
    sendJson(res, result.status, result.body);
  } catch (error) {
    if (error instanceof LabError) {
      sendJson(res, error.status, { error: error.message });
      return;
    }
    const message = error instanceof Error ? error.message : "Unexpected error";
    sendJson(res, 500, { error: message });
  }
}

function bearerMatchesSecret(
  authorization: string | undefined,
  secret: string,
): boolean {
  if (!authorization) {
    return false;
  }
  const match = authorization.match(/^Bearer\s+(.+)$/i);
  const provided = match?.[1];
  if (!provided) {
    return false;
  }
  const a = Buffer.from(provided, "utf8");
  const b = Buffer.from(secret, "utf8");
  if (a.length !== b.length) {
    return false;
  }
  return timingSafeEqual(a, b);
}

export async function serveCronPrune(
  req: IncomingMessage,
  res: ServerResponse,
): Promise<void> {
  const method = (req.method ?? "GET").toUpperCase();
  if (method !== "GET" && method !== "POST") {
    sendJson(res, 405, { error: "Method not allowed" });
    return;
  }
  const secret = process.env.CRON_SECRET?.trim();
  if (!secret) {
    sendJson(res, 503, { error: "CRON_SECRET is not configured" });
    return;
  }
  const authorization =
    typeof req.headers.authorization === "string"
      ? req.headers.authorization
      : undefined;
  if (!bearerMatchesSecret(authorization, secret)) {
    sendJson(res, 401, { error: "Unauthorized" });
    return;
  }
  try {
    const store = storeFromEnv();
    const assetStore = assetStoreFromEnv();
    const result = await store.prune({
      olderThanDays: DEFAULT_RETENTION_DAYS,
    });
    if (!result.dryRun && assetStore) {
      for (const item of result.deleted) {
        await assetStore.removeAllForPreview(item.id);
      }
    }
    sendJson(res, 200, result);
  } catch (error) {
    if (error instanceof LabError) {
      sendJson(res, error.status, { error: error.message });
      return;
    }
    const message = error instanceof Error ? error.message : "Unexpected error";
    sendJson(res, 500, { error: message });
  }
}
