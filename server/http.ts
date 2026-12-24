import type { IncomingMessage, ServerResponse } from "node:http";
import { LabError } from "../src/lab/core.js";
import { handleLabApi } from "./api.js";
import { createGitHubStore } from "./github-store.js";
import { createMongoStore } from "./mongo-store.js";

const MAX_BODY_BYTES = 300_000;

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

async function readBody(req: IncomingMessage): Promise<unknown> {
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
    if (size > MAX_BODY_BYTES) {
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
  try {
    const url = new URL(req.url ?? "/", origin);
    const body =
      method === "POST" || method === "PUT" || method === "PATCH"
        ? await readBody(req)
        : undefined;
    const result = await handleLabApi(
      method,
      url,
      body,
      typeof req.headers.authorization === "string"
        ? req.headers.authorization
        : undefined,
      {
        store: storeFromEnv(),
        writeToken: process.env.LAB_WRITE_TOKEN,
        origin,
      },
    );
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
