import type { IncomingMessage, ServerResponse } from "node:http";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig, type Plugin } from "vite";
import {
  createPreview,
  deletePreview,
  getPreview,
  LabError,
  listPreviews,
  updatePreview,
} from "./scripts/lab-store.ts";
import {
  MAX_REQUEST_BODY_BYTES,
  type PreviewRecord,
  type PreviewSummary,
} from "./src/lab/core.ts";
import { applyPreviewFilters, parsePreviewFilters } from "./src/lab/filter.ts";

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
    if (size > MAX_REQUEST_BODY_BYTES) {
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

function recordWithUrl(record: PreviewRecord, origin: string) {
  return {
    ...record,
    file: `previews/${record.id}.tsx`,
    url: `${origin}/p/${encodeURIComponent(record.id)}`,
    canManage: true,
  };
}

function summaryWithUrl(summary: PreviewSummary, origin: string) {
  return {
    ...summary,
    url: `${origin}/p/${encodeURIComponent(summary.id)}`,
    canManage: true,
  };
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
          if (pathname === "/api/lab/previews") {
            if (method === "GET") {
              const previews = await listPreviews();
              const filters = parsePreviewFilters(url.searchParams);
              const filtered = applyPreviewFilters(
                previews,
                { ...filters, mine: false },
                { userId: null },
              );
              sendJson(res, 200, {
                previews: filtered.map((item) => summaryWithUrl(item, origin)),
              });
              return;
            }
            if (method === "POST") {
              const body = (await readJsonBody(req)) as Record<string, unknown>;
              const created = await createPreview({
                title: body.title,
                tags: body.tags,
                description: body.description,
                source: body.source,
                id: body.id,
                dependencies: body.dependencies,
                files: body.files,
                css: body.css,
                shadcnTheme: body.shadcnTheme,
              });
              const record = await getPreview(created.id);
              sendJson(res, 201, { preview: recordWithUrl(record, origin) });
              return;
            }
            if (method === "DELETE") {
              const removed = await deletePreview(url.searchParams.get("id"));
              sendJson(res, 200, {
                preview: summaryWithUrl(removed, origin),
              });
              return;
            }
            sendJson(res, 405, { error: "Method not allowed" });
            return;
          }
          const match = pathname.match(/^\/api\/lab\/previews\/([^/]+)$/);
          if (!match?.[1]) {
            sendJson(res, 404, { error: "Not found" });
            return;
          }
          const id = decodeURIComponent(match[1]);
          if (method === "GET") {
            const record = await getPreview(id);
            sendJson(res, 200, { preview: recordWithUrl(record, origin) });
            return;
          }
          if (method === "PUT" || method === "PATCH") {
            const body = (await readJsonBody(req)) as Record<string, unknown>;
            const record = await updatePreview(id, {
              title: body.title,
              description: body.description,
              tags: body.tags,
              source: body.source,
              dependencies: body.dependencies,
              files: body.files,
              css: body.css,
              shadcnTheme: body.shadcnTheme,
            });
            sendJson(res, 200, { preview: recordWithUrl(record, origin) });
            return;
          }
          if (method === "DELETE") {
            const removed = await deletePreview(id);
            sendJson(res, 200, {
              preview: summaryWithUrl(removed, origin),
            });
            return;
          }
          sendJson(res, 405, { error: "Method not allowed" });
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
