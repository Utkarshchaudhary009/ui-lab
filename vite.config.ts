import type { IncomingMessage, ServerResponse } from "node:http";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig, type Plugin } from "vite";
import {
  createLocalAssetStore,
  createPreview,
  deletePreview,
  getPreview,
  getRevision,
  LabError,
  listPreviews,
  listRevisions,
  prunePreviews,
  restoreRevision,
  setSaved,
  updatePreview,
} from "./scripts/lab-store.ts";
import { handleLabApi } from "./server/api.ts";
import { ASSET_UPLOAD_PATH_RE, readAssetUploadBody } from "./server/http.ts";
import type { PreviewStore } from "./server/store-records.ts";

const localAssetStore = createLocalAssetStore();

const localStore: PreviewStore = {
  list: () => listPreviews(),
  get: (id) => getPreview(id),
  create: async (input) => {
    const created = await createPreview({
      title: input.title,
      tags: input.tags,
      description: input.description,
      source: input.source,
      id: input.id,
      message: input.message,
      saved: input.saved,
    });
    return getPreview(created.id);
  },
  update: (id, input) =>
    updatePreview(id, {
      title: input.title,
      description: input.description,
      tags: input.tags,
      source: input.source,
      message: input.message,
      saved: input.saved,
    }),
  remove: (id) => deletePreview(id, undefined, { skipAssets: true }),
  listRevisions: (id) => listRevisions(id),
  getRevision: (id, ref) => getRevision(id, ref),
  restoreRevision: (id, ref, options) =>
    restoreRevision(id, ref, { message: options?.message }),
  setSaved: (id, saved) => setSaved(id, saved),
  prune: (options) => prunePreviews({ ...options, skipAssets: true }),
};

function sendJson(res: ServerResponse, status: number, body: unknown): void {
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", "no-store");
  res.end(JSON.stringify(body));
}

async function readJsonBody(req: IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    size += buffer.length;
    if (size > 300_000) {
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

function labApi(): Plugin {
  return {
    name: "ui-lab-api",
    apply: "serve",
    configureServer(server) {
      server.middlewares.use(async (req, res, next) => {
        const rawUrl = req.url ?? "/";
        if (!rawUrl.startsWith("/api/lab")) {
          next();
          return;
        }
        const method = (req.method ?? "GET").toUpperCase();
        const host = req.headers.host ?? "localhost:5173";
        const origin = `http://${host}`;
        const url = new URL(rawUrl, origin);
        const pathname = url.pathname.replace(/\/+$/, "") || "/";
        try {
          if (method === "OPTIONS") {
            res.statusCode = 204;
            res.end();
            return;
          }
          if (pathname === "/api/lab/config") {
            sendJson(res, 200, {
              requiresAuth: false,
              authProvider: "none",
            });
            return;
          }
          const isAssetUpload =
            method === "POST" && ASSET_UPLOAD_PATH_RE.test(pathname);
          const body =
            method === "POST" || method === "PUT" || method === "PATCH"
              ? isAssetUpload
                ? await readAssetUploadBody(req, url)
                : await readJsonBody(req)
              : undefined;
          const result = await handleLabApi(method, url, body, undefined, {
            store: localStore,
            assetStore: localAssetStore,
            authenticate: async () => ({
              userId: "local",
              tokenType: "session_token",
            }),
            origin,
          });
          if (result.rawBody !== undefined) {
            res.statusCode = result.status;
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
          const message =
            error instanceof Error ? error.message : "Unexpected error";
          sendJson(res, 500, { error: message });
        }
      });
    },
  };
}

export default defineConfig({
  envPrefix: ["VITE_", "NEXT_PUBLIC_"],
  plugins: [react(), tailwindcss(), labApi()],
  server: {
    port: 5173,
    strictPort: true,
  },
});
