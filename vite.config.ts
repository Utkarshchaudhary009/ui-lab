import { readdirSync, readFileSync } from "node:fs";
import type { IncomingMessage, ServerResponse } from "node:http";
import path from "node:path";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig, type Plugin } from "vite";
import {
  createPreview,
  deletePreview,
  LabError,
  listPreviews,
  PREVIEW_ID_PATTERN,
  PREVIEWS_DIR,
  parsePreviewMeta,
} from "./scripts/lab-store.ts";

const VIRTUAL_REGISTRY_ID = "virtual:lab-previews";
const RESOLVED_VIRTUAL_REGISTRY_ID = `\0${VIRTUAL_REGISTRY_ID}`;

type ScannedPreview = {
  id: string;
  title: string;
  description: string | null;
  tags: string[];
  importPath: string;
};

function scanPreviewEntries(): {
  entries: ScannedPreview[];
  signature: string;
} {
  const entries = readdirSync(PREVIEWS_DIR)
    .filter((file) => file.endsWith(".tsx") && !file.startsWith("_"))
    .map((file) => {
      const id = file.slice(0, -4);
      if (!PREVIEW_ID_PATTERN.test(id)) {
        return null;
      }
      const source = readFileSync(path.join(PREVIEWS_DIR, file), "utf8");
      const meta = parsePreviewMeta(source, id);
      return {
        id,
        title: meta.title,
        description: meta.description ?? null,
        tags: meta.tags,
        importPath: `/previews/${file}`,
      } satisfies ScannedPreview;
    })
    .filter((entry): entry is ScannedPreview => entry !== null)
    .sort((a, b) => a.title.localeCompare(b.title));
  return { entries, signature: JSON.stringify(entries) };
}

function labRegistry(): Plugin {
  let lastSignature = "";
  return {
    name: "ui-lab-registry",
    resolveId(id) {
      if (id === VIRTUAL_REGISTRY_ID) {
        return RESOLVED_VIRTUAL_REGISTRY_ID;
      }
      return null;
    },
    load(id) {
      if (id !== RESOLVED_VIRTUAL_REGISTRY_ID) {
        return null;
      }
      const { entries, signature } = scanPreviewEntries();
      lastSignature = signature;
      for (const entry of entries) {
        this.addWatchFile(path.join(PREVIEWS_DIR, `${entry.id}.tsx`));
      }
      const lines = entries.map(
        (entry) =>
          `  { id: ${JSON.stringify(entry.id)}, title: ${JSON.stringify(entry.title)}, description: ${JSON.stringify(entry.description)}, tags: ${JSON.stringify(entry.tags)}, load: () => import(${JSON.stringify(entry.importPath)}) }`,
      );
      return `export const previews = [\n${lines.join(",\n")}\n];\n`;
    },
    configureServer(server) {
      const onPreviewFile = (file: string) => {
        if (
          path.dirname(file) !== PREVIEWS_DIR ||
          !file.endsWith(".tsx") ||
          file.endsWith(".test.tsx")
        ) {
          return;
        }
        const { signature } = scanPreviewEntries();
        if (signature === lastSignature) {
          return;
        }
        lastSignature = signature;
        const mod = server.moduleGraph.getModuleById(
          RESOLVED_VIRTUAL_REGISTRY_ID,
        );
        if (mod) {
          server.moduleGraph.invalidateModule(mod);
        }
        server.ws.send({ type: "full-reload" });
      };
      server.watcher.on("add", onPreviewFile);
      server.watcher.on("unlink", onPreviewFile);
      server.watcher.on("change", onPreviewFile);
    },
  };
}

function sendJson(res: ServerResponse, status: number, body: unknown): void {
  const payload = JSON.stringify(body);
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", "no-store");
  res.end(payload);
}

async function readJsonBody(req: IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    size += buffer.length;
    if (size > 64 * 1024) {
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
      server.middlewares.use("/api/lab/previews", async (req, res) => {
        try {
          const url = new URL(req.url ?? "/", "http://localhost");
          if (req.method === "GET") {
            sendJson(res, 200, { previews: await listPreviews() });
            return;
          }
          if (req.method === "POST") {
            const body = await readJsonBody(req);
            const payload =
              body !== null && typeof body === "object"
                ? (body as { title?: unknown; tags?: unknown })
                : {};
            const preview = await createPreview({
              title: payload.title,
              tags: payload.tags,
            });
            sendJson(res, 201, preview);
            return;
          }
          if (req.method === "DELETE") {
            const preview = await deletePreview(url.searchParams.get("id"));
            sendJson(res, 200, preview);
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
  plugins: [react(), tailwindcss(), labRegistry(), labApi()],
  server: {
    port: 5173,
    strictPort: true,
  },
});
