import type { IncomingMessage, ServerResponse } from "node:http";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { z } from "zod";
import { type ApiResponse, handleLabApi } from "./api.js";
import type { AssetStore } from "./asset-store.js";
import type {
  Authenticate,
  AuthenticateForResource,
  AuthUser,
} from "./auth.js";
import type { PreviewStore } from "./github-store.js";

const SERVER_INSTRUCTIONS =
  "UI Lab publishes React UI previews and returns live URLs with simple Git-like versioning and linked file/image assets. A preview is one TSX source with a default-exported React component, optional `export const meta = { title, description, tags }`, Tailwind CSS classes, and imports limited to `react` and `lucide-react`. Upload images and files linked to a preview with upload_asset (referenced inside TSX via the returned `/api/lab/previews/<id>/assets/<assetId>` url); deleting or pruning a preview automatically deletes all its linked assets. Every update creates a revision (v1, v2, ...) you can inspect with list_versions, compare with diff_preview, and roll back with restore_preview. Previews are unsaved by default and auto-deleted after 30 days unless pinned with set_saved.";

type ToolResult = {
  content: Array<{ type: "text"; text: string }>;
  isError?: boolean;
};

function okResult(body: unknown): ToolResult {
  return {
    content: [{ type: "text", text: JSON.stringify(body, null, 2) }],
  };
}

function errorResult(response: ApiResponse): ToolResult {
  const body = response.body as { error?: unknown } | null | undefined;
  const message =
    typeof body?.error === "string"
      ? body.error
      : `UI Lab request failed (${response.status})`;
  return {
    isError: true,
    content: [{ type: "text", text: message }],
  };
}

function resultFor(response: ApiResponse): ToolResult {
  if (response.status >= 400) {
    return errorResult(response);
  }
  return okResult(response.body);
}

export type LabMcpDeps = {
  store: PreviewStore;
  assetStore?: AssetStore;
  origin: string;
  user: AuthUser;
};

export function createLabMcpServer(deps: LabMcpDeps): McpServer {
  const origin = deps.origin.replace(/\/+$/, "");
  const authenticate: Authenticate = async () => deps.user;
  const server = new McpServer(
    { name: "ui-lab", version: "1.0.0" },
    { instructions: SERVER_INSTRUCTIONS },
  );

  async function callApi(
    method: string,
    path: string,
    body?: unknown,
  ): Promise<ApiResponse> {
    return handleLabApi(method, new URL(path, origin), body, undefined, {
      store: deps.store,
      assetStore: deps.assetStore,
      authenticate,
      origin,
    });
  }

  server.registerTool(
    "list_previews",
    {
      title: "List previews",
      description:
        "List previews visible to you (your previews and public samples), with ids, titles, tags, and live URLs. Optionally search metadata with `query` (all terms must match id, title, description, or tags) and filter by `tags` or `mine`.",
      inputSchema: {
        query: z
          .string()
          .optional()
          .describe(
            "Search terms (space-separated; all must match id, title, description, or tags, case-insensitive)",
          ),
        tags: z
          .union([z.string(), z.array(z.string())])
          .optional()
          .describe(
            "Only previews carrying all these tags (array or comma-separated string)",
          ),
        mine: z.boolean().optional().describe("Only previews you own"),
        saved: z
          .boolean()
          .optional()
          .describe("Filter by saved (true) or unsaved (false)"),
      },
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    async (args) => {
      const params = new URLSearchParams();
      const query = args.query?.trim();
      if (query) {
        params.set("q", query);
      }
      if (args.tags !== undefined) {
        const tags = Array.isArray(args.tags) ? args.tags.join(",") : args.tags;
        if (tags.trim()) {
          params.set("tag", tags);
        }
      }
      if (args.mine) {
        params.set("mine", "true");
      }
      if (args.saved !== undefined) {
        params.set("saved", String(args.saved));
      }
      const suffix = params.size > 0 ? `?${params.toString()}` : "";
      return resultFor(await callApi("GET", `/api/lab/previews${suffix}`));
    },
  );

  server.registerTool(
    "get_preview",
    {
      title: "Get preview",
      description:
        "Read one preview by id, including its full TSX source and live URLs.",
      inputSchema: { id: z.string().min(1).describe("Preview id") },
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    async ({ id }) =>
      resultFor(
        await callApi("GET", `/api/lab/previews/${encodeURIComponent(id)}`),
      ),
  );

  server.registerTool(
    "publish_preview",
    {
      title: "Publish preview",
      description:
        "Create a preview or update it when `id` matches an existing preview. Provide TSX source default-exporting a React component. Returns the preview with `url` (view) and `file`; reply to the user with that URL.",
      inputSchema: {
        source: z
          .string()
          .min(1)
          .describe(
            "TSX source with a default-exported React component; may include export const meta = { title, description, tags }",
          ),
        id: z
          .string()
          .optional()
          .describe(
            "Optional stable id. If it exists, the preview is updated; otherwise it is created with this id.",
          ),
        title: z.string().optional().describe("Human title"),
        description: z.string().optional().describe("Short description"),
        tags: z
          .union([z.string(), z.array(z.string())])
          .optional()
          .describe("Tags as an array or comma-separated string"),
        message: z
          .string()
          .optional()
          .describe("Short commit-like message describing this version"),
        saved: z
          .boolean()
          .optional()
          .describe(
            "Keep this preview indefinitely (skip 30-day auto-cleanup)",
          ),
      },
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    async (args) => {
      const id = args.id?.trim();
      const payload = {
        source: args.source,
        title: args.title,
        description: args.description,
        tags: args.tags,
        id: id || undefined,
        message: args.message,
        saved: args.saved,
      };
      if (id) {
        const updated = await callApi(
          "PUT",
          `/api/lab/previews/${encodeURIComponent(id)}`,
          payload,
        );
        if (updated.status !== 404) {
          return resultFor(updated);
        }
      }
      return resultFor(await callApi("POST", "/api/lab/previews", payload));
    },
  );

  server.registerTool(
    "update_preview",
    {
      title: "Update preview",
      description:
        "Update fields of an existing preview you own. Omitted fields stay unchanged; pass an empty description to clear it.",
      inputSchema: {
        id: z.string().min(1).describe("Preview id"),
        title: z.string().optional(),
        description: z.string().optional(),
        tags: z.union([z.string(), z.array(z.string())]).optional(),
        source: z.string().optional(),
        message: z.string().optional(),
        saved: z.boolean().optional(),
      },
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    async ({ id, ...rest }) =>
      resultFor(
        await callApi(
          "PUT",
          `/api/lab/previews/${encodeURIComponent(id)}`,
          rest,
        ),
      ),
  );

  server.registerTool(
    "delete_preview",
    {
      title: "Delete preview",
      description: "Delete a preview you own by id.",
      inputSchema: { id: z.string().min(1).describe("Preview id") },
      annotations: {
        readOnlyHint: false,
        destructiveHint: true,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    async ({ id }) =>
      resultFor(
        await callApi("DELETE", `/api/lab/previews/${encodeURIComponent(id)}`),
      ),
  );

  server.registerTool(
    "open_preview",
    {
      title: "Open preview",
      description:
        "Resolve the shareable view URL and standalone embed URL for an existing preview.",
      inputSchema: {
        id: z.string().min(1).describe("Preview id"),
        mode: z
          .enum(["view", "embed"])
          .optional()
          .describe("Preferred URL: view (default) or embed"),
      },
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    async ({ id, mode }) => {
      const response = await callApi(
        "GET",
        `/api/lab/previews/${encodeURIComponent(id)}`,
      );
      if (response.status >= 400) {
        return errorResult(response);
      }
      const preview = (
        response.body as {
          preview: { id: string; title: string; url: string };
        }
      ).preview;
      const embedUrl = `${origin}/embed/${encodeURIComponent(preview.id)}`;
      const openUrl = mode === "embed" ? embedUrl : preview.url;
      return okResult({
        id: preview.id,
        title: preview.title,
        openUrl,
        url: preview.url,
        embedUrl,
      });
    },
  );

  server.registerTool(
    "list_versions",
    {
      title: "List preview versions",
      description:
        "Show the Git-like revision history (newest first) for a preview.",
      inputSchema: {
        id: z.string().min(1).describe("Preview id"),
        limit: z
          .number()
          .int()
          .min(1)
          .max(100)
          .optional()
          .describe("Max revisions to return"),
      },
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    async ({ id, limit }) => {
      const suffix = limit ? `?limit=${limit}` : "";
      return resultFor(
        await callApi(
          "GET",
          `/api/lab/previews/${encodeURIComponent(id)}/versions${suffix}`,
        ),
      );
    },
  );

  server.registerTool(
    "diff_preview",
    {
      title: "Diff preview versions",
      description:
        "Return a unified diff between two revisions of a preview. Defaults to HEAD~1 vs HEAD.",
      inputSchema: {
        id: z.string().min(1).describe("Preview id"),
        from: z
          .string()
          .optional()
          .describe("Base ref (HEAD~1, v1, 1, or hash prefix)"),
        to: z.string().optional().describe("Target ref (defaults to HEAD)"),
      },
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    async ({ id, from, to }) => {
      const params = new URLSearchParams();
      if (from) params.set("from", from);
      if (to) params.set("to", to);
      const suffix = params.size > 0 ? `?${params.toString()}` : "";
      return resultFor(
        await callApi(
          "GET",
          `/api/lab/previews/${encodeURIComponent(id)}/diff${suffix}`,
        ),
      );
    },
  );

  server.registerTool(
    "restore_preview",
    {
      title: "Restore preview version",
      description:
        "Restore a previous revision non-destructively by creating a new revision with its contents.",
      inputSchema: {
        id: z.string().min(1).describe("Preview id"),
        ref: z
          .string()
          .min(1)
          .describe("Revision ref (HEAD~1, v1, 1, or hash prefix)"),
        message: z.string().optional().describe("Optional restore message"),
      },
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false,
        openWorldHint: false,
      },
    },
    async ({ id, ref, message }) =>
      resultFor(
        await callApi(
          "POST",
          `/api/lab/previews/${encodeURIComponent(id)}/restore`,
          { ref, message },
        ),
      ),
  );

  server.registerTool(
    "set_saved",
    {
      title: "Save or unsave preview",
      description:
        "Pin a preview (saved=true) so 30-day automatic cleanup never deletes it, or unpin it (saved=false).",
      inputSchema: {
        id: z.string().min(1).describe("Preview id"),
        saved: z
          .boolean()
          .describe("true to keep forever, false to allow 30-day cleanup"),
      },
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    async ({ id, saved }) =>
      resultFor(
        await callApi(
          "POST",
          `/api/lab/previews/${encodeURIComponent(id)}/${saved ? "save" : "unsave"}`,
        ),
      ),
  );

  server.registerTool(
    "prune_previews",
    {
      title: "Prune old unsaved previews",
      description:
        "Delete your unsaved previews older than `days` (default 30). Saved previews are never deleted.",
      inputSchema: {
        days: z.number().int().min(1).max(3650).optional(),
        dryRun: z.boolean().optional(),
      },
      annotations: {
        readOnlyHint: false,
        destructiveHint: true,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    async ({ days, dryRun }) =>
      resultFor(await callApi("POST", "/api/lab/prune", { days, dryRun })),
  );

  server.registerTool(
    "list_assets",
    {
      title: "List preview assets",
      description:
        "List uploaded images and files linked to a preview, with their relative URLs for use in TSX.",
      inputSchema: { id: z.string().min(1).describe("Preview id") },
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    async ({ id }) =>
      resultFor(
        await callApi(
          "GET",
          `/api/lab/previews/${encodeURIComponent(id)}/assets`,
        ),
      ),
  );

  server.registerTool(
    "upload_asset",
    {
      title: "Upload preview asset",
      description:
        "Upload an image or other file (max 4 MB, up to 20 per preview) linked to a preview you own. Use the returned `asset.url` in preview TSX. Linked assets are automatically deleted when the preview is deleted or pruned.",
      inputSchema: {
        id: z.string().min(1).describe("Preview id"),
        filename: z
          .string()
          .min(1)
          .describe("Original filename, e.g. hero.png"),
        dataBase64: z
          .string()
          .min(1)
          .describe("Base64-encoded file bytes (or data URI)"),
        contentType: z
          .string()
          .optional()
          .describe("Optional MIME type; inferred from filename if omitted"),
      },
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false,
        openWorldHint: false,
      },
    },
    async ({ id, filename, dataBase64, contentType }) =>
      resultFor(
        await callApi(
          "POST",
          `/api/lab/previews/${encodeURIComponent(id)}/assets`,
          { filename, dataBase64, contentType },
        ),
      ),
  );

  server.registerTool(
    "delete_asset",
    {
      title: "Delete preview asset",
      description: "Delete a single uploaded asset from a preview you own.",
      inputSchema: {
        id: z.string().min(1).describe("Preview id"),
        assetId: z.string().min(1).describe("Asset id"),
      },
      annotations: {
        readOnlyHint: false,
        destructiveHint: true,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    async ({ id, assetId }) =>
      resultFor(
        await callApi(
          "DELETE",
          `/api/lab/previews/${encodeURIComponent(id)}/assets/${encodeURIComponent(assetId)}`,
        ),
      ),
  );

  return server;
}

export type ServeMcpDeps = {
  store: PreviewStore;
  assetStore?: AssetStore;
  authenticateForResource: AuthenticateForResource;
  origin: string;
  body?: unknown;
};

function sendUnauthorized(res: ServerResponse, origin: string): void {
  res.statusCode = 401;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader(
    "WWW-Authenticate",
    `Bearer resource_metadata="${origin}/.well-known/oauth-protected-resource/api/mcp"`,
  );
  res.end(
    JSON.stringify({
      error:
        "Agent key required. Create one in the UI Lab gallery under Agent keys and send it as Authorization: Bearer <key>.",
    }),
  );
}

export async function serveMcpRequest(
  req: IncomingMessage,
  res: ServerResponse,
  deps: ServeMcpDeps,
): Promise<void> {
  const origin = deps.origin.replace(/\/+$/, "");
  const authorization =
    typeof req.headers.authorization === "string"
      ? req.headers.authorization
      : undefined;
  let user: AuthUser | null = null;
  try {
    user = await deps.authenticateForResource(
      authorization,
      `${origin}/api/mcp`,
    );
  } catch {
    user = null;
  }
  if (!user) {
    sendUnauthorized(res, origin);
    return;
  }

  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader(
    "Access-Control-Allow-Headers",
    "Authorization, Content-Type, Accept, Mcp-Session-Id, MCP-Protocol-Version",
  );
  res.setHeader(
    "Access-Control-Expose-Headers",
    "Mcp-Session-Id, MCP-Protocol-Version",
  );
  res.setHeader("Access-Control-Allow-Methods", "GET, POST, DELETE, OPTIONS");

  const server = createLabMcpServer({
    store: deps.store,
    assetStore: deps.assetStore,
    origin,
    user,
  });
  const transport = new StreamableHTTPServerTransport({
    sessionIdGenerator: undefined,
    enableJsonResponse: true,
  });
  await server.connect(transport);
  try {
    await transport.handleRequest(req, res, deps.body);
  } catch (error) {
    if (!res.headersSent) {
      res.statusCode = 500;
      res.setHeader("Content-Type", "application/json; charset=utf-8");
      res.end(
        JSON.stringify({
          error:
            error instanceof Error ? error.message : "Unexpected MCP error",
        }),
      );
    }
  } finally {
    await server.close().catch(() => undefined);
  }
}
