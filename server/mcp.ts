import type { IncomingMessage, ServerResponse } from "node:http";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { z } from "zod";
import {
  collectPreviewImports,
  extractSourceMeta,
  normalizeDependencies,
  normalizeFiles,
  type PreviewDependencies,
  type PreviewFiles,
} from "../src/lab/core.js";
import {
  fetchShadcnCatalog,
  registryTargetFromAlias,
  resolveRegistryItems,
} from "../src/lab/shadcn.js";
import { type ApiResponse, handleLabApi } from "./api.js";
import type {
  Authenticate,
  AuthenticateForResource,
  AuthUser,
} from "./auth.js";
import type { PreviewStore } from "./github-store.js";
import { pinnedRegistryFetch } from "./registry-fetch.js";

function collectShadcnTargets(
  source: string | undefined,
  explicit: string | string[] | undefined,
  existingFiles: PreviewFiles | undefined,
): string[] {
  const fromArg = Array.isArray(explicit)
    ? explicit
    : typeof explicit === "string"
      ? explicit.split(",")
      : [];
  const meta = source ? extractSourceMeta(source) : undefined;
  const fromMeta = meta?.shadcn ?? [];
  const fromImports = source
    ? collectPreviewImports(source, existingFiles)
        .missingFiles.map((spec) => registryTargetFromAlias(spec))
        .filter((item): item is string => Boolean(item))
    : [];
  return [
    ...new Set(
      [...fromArg, ...fromMeta, ...fromImports]
        .map((item) => item.trim())
        .filter(Boolean),
    ),
  ];
}

const SERVER_INSTRUCTIONS =
  "UI Lab publishes React UI previews and returns live URLs. Declare everything directly inside the TSX file: bare npm imports (loaded via esm.sh with a single React instance), `@/components/ui/*` shadcn imports (auto-resolved), and optional `export const meta = { title, description, tags, dependencies, shadcn, shadcnTheme, css }`. Call `publish_preview` with `{ source }` and reply with the returned `url`. You can also pass explicit `dependencies`, `files`, `css`, `shadcnTheme`, or `shadcn` overrides, and browse shadcn components with `search_shadcn`.";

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
    "search_shadcn",
    {
      title: "Search shadcn/ui components",
      description:
        "Search or list shadcn/ui registry components you can pass in `shadcn` to `publish_preview` or `update_preview`.",
      inputSchema: {
        query: z
          .string()
          .optional()
          .describe("Optional substring filter for component names"),
      },
      annotations: { readOnlyHint: true, openWorldHint: true },
    },
    async ({ query }) => {
      const catalog = await fetchShadcnCatalog();
      const needle = query?.trim().toLowerCase() ?? "";
      const components = needle
        ? catalog.filter(
            (item) =>
              item.name.toLowerCase().includes(needle) ||
              item.description?.toLowerCase().includes(needle),
          )
        : catalog;
      return okResult({ components });
    },
  );

  server.registerTool(
    "publish_preview",
    {
      title: "Publish preview",
      description:
        "Create a preview or update it when `id` matches an existing preview. Provide TSX source default-exporting a React component. Optionally include npm `dependencies`, companion `files`, custom `css`, `shadcnTheme`, or `shadcn` component names/registry URLs to auto-install. Returns the preview with `url` and `file`; reply to the user with that URL.",
      inputSchema: {
        source: z
          .string()
          .min(1)
          .describe(
            "TSX source with a default-exported React component; may include export const meta = { title, description, tags, dependencies }",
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
        dependencies: z
          .union([
            z.record(z.string(), z.string()),
            z.array(z.string()),
            z.string(),
          ])
          .optional()
          .describe(
            "Optional npm dependencies map ({ recharts: '^2.15.0' }) or list (['framer-motion@12'])",
          ),
        files: z
          .record(z.string(), z.string())
          .optional()
          .describe(
            "Optional companion virtual files keyed by path (e.g. 'components/ui/button.tsx', 'lib/utils.ts')",
          ),
        css: z
          .string()
          .optional()
          .describe(
            "Optional Tailwind v4 / custom CSS injected into the preview",
          ),
        shadcnTheme: z
          .boolean()
          .optional()
          .describe(
            "Enable shadcn/ui Tailwind v4 theme variables (:root, .dark, @theme inline)",
          ),
        shadcn: z
          .union([z.string(), z.array(z.string())])
          .optional()
          .describe(
            "shadcn/ui component names (e.g. ['button', 'dialog']) or HTTPS registry item URLs to auto-resolve and attach",
          ),
      },
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: true,
      },
    },
    async (args) => {
      try {
        const id = args.id?.trim();
        let existingFiles: PreviewFiles | undefined;
        let existingDeps: PreviewDependencies | undefined;
        if (id) {
          const existingRes = await callApi(
            "GET",
            `/api/lab/previews/${encodeURIComponent(id)}`,
          );
          if (existingRes.status === 200) {
            const existing = (
              existingRes.body as {
                preview: {
                  files?: PreviewFiles;
                  dependencies?: PreviewDependencies;
                };
              }
            ).preview;
            existingFiles = existing.files;
            existingDeps = existing.dependencies;
          }
        }
        const inputDeps = normalizeDependencies(args.dependencies);
        const inputFiles = normalizeFiles(args.files);
        const sourceDeps = extractSourceMeta(args.source).dependencies;
        let mergedDeps: PreviewDependencies | undefined =
          inputDeps ?? sourceDeps ?? existingDeps;
        let mergedFiles: PreviewFiles | undefined = inputFiles ?? existingFiles;
        let shadcnTheme = args.shadcnTheme;
        const cleanTargets = collectShadcnTargets(
          args.source,
          args.shadcn,
          mergedFiles,
        );
        if (cleanTargets.length > 0) {
          const bundle = await resolveRegistryItems(cleanTargets, {
            existingFiles: mergedFiles,
            fetchImpl: pinnedRegistryFetch as typeof fetch,
          });
          mergedFiles = { ...bundle.files, ...(mergedFiles ?? {}) };
          mergedDeps = { ...bundle.dependencies, ...(mergedDeps ?? {}) };
          shadcnTheme = shadcnTheme ?? bundle.shadcnTheme;
        }
        const payload = {
          source: args.source,
          title: args.title,
          description: args.description,
          tags: args.tags,
          dependencies: mergedDeps,
          files: mergedFiles,
          css: args.css,
          shadcnTheme,
          id: id || undefined,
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
      } catch (error) {
        return {
          isError: true,
          content: [
            {
              type: "text",
              text: error instanceof Error ? error.message : String(error),
            },
          ],
        };
      }
    },
  );

  server.registerTool(
    "update_preview",
    {
      title: "Update preview",
      description:
        "Update fields of an existing preview you own. Omitted fields stay unchanged; pass empty strings/objects to clear them. Pass `shadcn` to merge shadcn/ui components into the preview.",
      inputSchema: {
        id: z.string().min(1).describe("Preview id"),
        title: z.string().optional(),
        description: z.string().optional(),
        tags: z.union([z.string(), z.array(z.string())]).optional(),
        source: z.string().optional(),
        dependencies: z
          .union([
            z.record(z.string(), z.string()),
            z.array(z.string()),
            z.string(),
          ])
          .optional(),
        files: z.record(z.string(), z.string()).optional(),
        css: z.string().optional(),
        shadcnTheme: z.boolean().optional(),
        shadcn: z.union([z.string(), z.array(z.string())]).optional(),
      },
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: true,
      },
    },
    async ({ id, shadcn, ...rest }) => {
      try {
        let payload: Record<string, unknown> = { ...rest };
        const needsExisting =
          shadcn !== undefined ||
          (rest.source !== undefined &&
            collectShadcnTargets(
              rest.source,
              undefined,
              normalizeFiles(rest.files),
            ).length > 0);
        if (needsExisting) {
          const existingRes = await callApi(
            "GET",
            `/api/lab/previews/${encodeURIComponent(id)}`,
          );
          if (existingRes.status >= 400) {
            return errorResult(existingRes);
          }
          const existing = (
            existingRes.body as {
              preview: {
                files?: PreviewFiles;
                dependencies?: PreviewDependencies;
              };
            }
          ).preview;
          const nextFilesInput = normalizeFiles(rest.files);
          const nextDepsInput = normalizeDependencies(rest.dependencies);
          const combinedFiles = {
            ...(existing.files ?? {}),
            ...(nextFilesInput ?? {}),
          };
          const cleanTargets = collectShadcnTargets(
            rest.source,
            shadcn,
            combinedFiles,
          );
          if (cleanTargets.length > 0) {
            const bundle = await resolveRegistryItems(cleanTargets, {
              existingFiles: combinedFiles,
              fetchImpl: pinnedRegistryFetch as typeof fetch,
            });
            payload = {
              ...payload,
              files:
                rest.files !== undefined
                  ? { ...bundle.files, ...(nextFilesInput ?? {}) }
                  : { ...combinedFiles, ...bundle.files },
              dependencies:
                rest.dependencies !== undefined
                  ? { ...bundle.dependencies, ...(nextDepsInput ?? {}) }
                  : {
                      ...bundle.dependencies,
                      ...(existing.dependencies ?? {}),
                    },
              shadcnTheme: rest.shadcnTheme ?? true,
            };
          }
        }
        return resultFor(
          await callApi(
            "PUT",
            `/api/lab/previews/${encodeURIComponent(id)}`,
            payload,
          ),
        );
      } catch (error) {
        return {
          isError: true,
          content: [
            {
              type: "text",
              text: error instanceof Error ? error.message : String(error),
            },
          ],
        };
      }
    },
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

  return server;
}

export type ServeMcpDeps = {
  store: PreviewStore;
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

  const server = createLabMcpServer({ store: deps.store, origin, user });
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
