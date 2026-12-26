import type { IncomingMessage, ServerResponse } from "node:http";
import {
  generateProtectedResourceMetadata,
  generateServerCard,
} from "@clerk/mcp-tools/server";

export type DiscoveryKind =
  "openapi" | "poppy" | "protected-resource" | "server-card";

const REPO_URL = "https://github.com/Utkarshchaudhary009/ui-lab";

function sendJson(res: ServerResponse, status: number, body: unknown): void {
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.end(JSON.stringify(body));
}

export function discoveryKindForPath(pathname: string): DiscoveryKind | null {
  if (pathname === "/openapi.json") {
    return "openapi";
  }
  if (pathname === "/.well-known/poppy.json") {
    return "poppy";
  }
  if (
    pathname === "/.well-known/oauth-protected-resource" ||
    pathname === "/.well-known/oauth-protected-resource/api/mcp"
  ) {
    return "protected-resource";
  }
  if (
    pathname === "/.well-known/mcp/server-card.json" ||
    pathname === "/.well-known/mcp/server-card"
  ) {
    return "server-card";
  }
  return null;
}

export function openApiDocument(origin: string) {
  const base = origin.replace(/\/+$/, "");
  return {
    openapi: "3.1.0",
    info: {
      title: "UI Lab API",
      version: "1.0.0",
      description:
        "Publish, search, filter, inspect, update, and delete React TSX UI previews and open their live URLs. Reads are public. Writes need an agent key from the UI Lab gallery (Agent keys) passed as Authorization: Bearer <key>, or a Clerk session, MCP, or OAuth token. Previews default-export a React component, may export meta { title, description, tags, dependencies }, can import react, lucide-react, and any npm package (via esm.sh), and can include companion files (`@/...`), custom Tailwind v4 CSS, and shadcnTheme tokens. MCP endpoint: /api/mcp.",
    },
    servers: [{ url: base, description: "UI Lab deployment" }],
    tags: [{ name: "previews" }, { name: "keys" }, { name: "mcp" }],
    paths: {
      "/api/lab/config": {
        get: {
          operationId: "getConfig",
          tags: ["previews"],
          summary: "Check auth requirements",
          responses: {
            "200": {
              description: "Lab configuration",
              content: {
                "application/json": {
                  schema: {
                    type: "object",
                    required: ["requiresAuth"],
                    properties: {
                      requiresAuth: { type: "boolean" },
                      authProvider: { type: "string", enum: ["clerk", "none"] },
                    },
                  },
                },
              },
            },
          },
        },
      },
      "/api/lab/previews": {
        get: {
          operationId: "listPreviews",
          tags: ["previews"],
          summary: "List, search, and filter previews",
          description:
            "Returns public previews plus previews owned by the authenticated caller. Filter with `q`, `tag`/`tags`, and `mine`.",
          parameters: [
            {
              name: "q",
              in: "query",
              required: false,
              schema: { type: "string" },
              description:
                "Space-separated search terms; every term must match id, title, description, or tags (case-insensitive).",
            },
            {
              name: "tag",
              in: "query",
              required: false,
              schema: { type: "string" },
              description:
                "Only previews carrying this tag. Repeat the parameter or comma-separate to require all listed tags.",
            },
            {
              name: "tags",
              in: "query",
              required: false,
              schema: { type: "string" },
              description: "Comma-separated alias for `tag`.",
            },
            {
              name: "mine",
              in: "query",
              required: false,
              schema: { type: "boolean", default: false },
              description:
                "Only previews owned by the authenticated caller. Requires authentication.",
            },
          ],
          responses: {
            "200": {
              description: "Visible previews",
              content: {
                "application/json": {
                  schema: {
                    type: "object",
                    required: ["previews"],
                    properties: {
                      previews: {
                        type: "array",
                        items: { $ref: "#/components/schemas/PreviewSummary" },
                      },
                    },
                  },
                },
              },
            },
          },
        },
        post: {
          operationId: "createPreview",
          tags: ["previews"],
          summary: "Create a preview",
          security: [{ bearerAuth: [] }],
          requestBody: {
            required: true,
            content: {
              "application/json": {
                schema: { $ref: "#/components/schemas/PreviewCreate" },
              },
            },
          },
          responses: {
            "201": {
              description: "Created preview",
              content: {
                "application/json": {
                  schema: {
                    type: "object",
                    required: ["preview"],
                    properties: {
                      preview: { $ref: "#/components/schemas/Preview" },
                    },
                  },
                },
              },
            },
            "400": { $ref: "#/components/responses/BadRequest" },
            "401": { $ref: "#/components/responses/Unauthorized" },
            "409": {
              description: "A preview with that id or title already exists",
              content: {
                "application/json": {
                  schema: { $ref: "#/components/schemas/Error" },
                },
              },
            },
          },
        },
        delete: {
          operationId: "deletePreviewByQuery",
          tags: ["previews"],
          summary: "Delete a preview with ?id=<id>",
          security: [{ bearerAuth: [] }],
          parameters: [
            {
              name: "id",
              in: "query",
              required: true,
              schema: { type: "string" },
            },
          ],
          responses: {
            "200": { $ref: "#/components/responses/Deleted" },
            "401": { $ref: "#/components/responses/Unauthorized" },
            "403": { $ref: "#/components/responses/Forbidden" },
            "404": { $ref: "#/components/responses/NotFound" },
          },
        },
      },
      "/api/lab/previews/{id}": {
        parameters: [
          {
            name: "id",
            in: "path",
            required: true,
            schema: { type: "string" },
          },
        ],
        get: {
          operationId: "getPreview",
          tags: ["previews"],
          summary: "Get a preview including its TSX source",
          responses: {
            "200": {
              description: "Preview",
              content: {
                "application/json": {
                  schema: {
                    type: "object",
                    required: ["preview"],
                    properties: {
                      preview: { $ref: "#/components/schemas/Preview" },
                    },
                  },
                },
              },
            },
            "404": { $ref: "#/components/responses/NotFound" },
          },
        },
        put: {
          operationId: "updatePreview",
          tags: ["previews"],
          summary: "Update a preview you own",
          description:
            "Any omitted field stays unchanged. Send description as empty string to clear it.",
          security: [{ bearerAuth: [] }],
          requestBody: {
            required: true,
            content: {
              "application/json": {
                schema: { $ref: "#/components/schemas/PreviewUpdate" },
              },
            },
          },
          responses: {
            "200": {
              description: "Updated preview",
              content: {
                "application/json": {
                  schema: {
                    type: "object",
                    required: ["preview"],
                    properties: {
                      preview: { $ref: "#/components/schemas/Preview" },
                    },
                  },
                },
              },
            },
            "400": { $ref: "#/components/responses/BadRequest" },
            "401": { $ref: "#/components/responses/Unauthorized" },
            "403": { $ref: "#/components/responses/Forbidden" },
            "404": { $ref: "#/components/responses/NotFound" },
          },
        },
        delete: {
          operationId: "deletePreview",
          tags: ["previews"],
          summary: "Delete a preview you own",
          security: [{ bearerAuth: [] }],
          responses: {
            "200": { $ref: "#/components/responses/Deleted" },
            "401": { $ref: "#/components/responses/Unauthorized" },
            "403": { $ref: "#/components/responses/Forbidden" },
            "404": { $ref: "#/components/responses/NotFound" },
          },
        },
      },
      "/api/lab/keys": {
        get: {
          operationId: "listAgentKeys",
          tags: ["keys"],
          summary: "List your agent keys (browser session only)",
          security: [{ bearerAuth: [] }],
          responses: {
            "200": {
              description: "Your keys without secret values",
              content: {
                "application/json": {
                  schema: {
                    type: "object",
                    required: ["keys"],
                    properties: {
                      keys: {
                        type: "array",
                        items: { $ref: "#/components/schemas/AgentKey" },
                      },
                    },
                  },
                },
              },
            },
            "401": { $ref: "#/components/responses/Unauthorized" },
            "403": { $ref: "#/components/responses/Forbidden" },
          },
        },
        post: {
          operationId: "createAgentKey",
          tags: ["keys"],
          summary: "Create an agent key (browser session only)",
          description:
            "The returned token is shown once. Use it as UI_LAB_TOKEN for the CLI, HTTP API, and MCP.",
          security: [{ bearerAuth: [] }],
          requestBody: {
            required: false,
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  properties: { name: { type: "string", maxLength: 60 } },
                },
              },
            },
          },
          responses: {
            "201": {
              description: "Created key and one-time token",
              content: {
                "application/json": {
                  schema: {
                    type: "object",
                    required: ["key", "token"],
                    properties: {
                      key: { $ref: "#/components/schemas/AgentKey" },
                      token: { type: "string" },
                    },
                  },
                },
              },
            },
            "401": { $ref: "#/components/responses/Unauthorized" },
            "403": { $ref: "#/components/responses/Forbidden" },
          },
        },
      },
      "/api/lab/keys/{id}": {
        parameters: [
          {
            name: "id",
            in: "path",
            required: true,
            schema: { type: "string" },
          },
        ],
        delete: {
          operationId: "revokeAgentKey",
          tags: ["keys"],
          summary: "Revoke an agent key (browser session only)",
          security: [{ bearerAuth: [] }],
          responses: {
            "200": {
              description: "Revoked key",
              content: {
                "application/json": {
                  schema: {
                    type: "object",
                    required: ["key"],
                    properties: {
                      key: { $ref: "#/components/schemas/AgentKey" },
                    },
                  },
                },
              },
            },
            "401": { $ref: "#/components/responses/Unauthorized" },
            "403": { $ref: "#/components/responses/Forbidden" },
            "404": { $ref: "#/components/responses/NotFound" },
          },
        },
      },
      "/api/mcp": {
        post: {
          operationId: "mcp",
          tags: ["mcp"],
          summary: "MCP Streamable HTTP endpoint",
          description:
            "JSON-RPC MCP endpoint with tools list_previews, get_preview, publish_preview, update_preview, delete_preview, and open_preview. Auth with Authorization: Bearer <agent key>.",
          security: [{ bearerAuth: [] }],
          requestBody: {
            required: true,
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  properties: {
                    jsonrpc: { type: "string", const: "2.0" },
                    id: { oneOf: [{ type: "string" }, { type: "number" }] },
                    method: { type: "string" },
                    params: { type: "object" },
                  },
                  required: ["jsonrpc", "method"],
                },
              },
            },
          },
          responses: {
            "200": { description: "JSON-RPC response" },
            "401": { $ref: "#/components/responses/Unauthorized" },
          },
        },
      },
    },
    components: {
      securitySchemes: {
        bearerAuth: {
          type: "http",
          scheme: "bearer",
          description:
            "Agent key from UI Lab Agent keys (UI_LAB_TOKEN), or a Clerk OAuth access token.",
        },
      },
      schemas: {
        PreviewSummary: {
          type: "object",
          required: ["id", "title", "tags", "file", "url", "canManage"],
          properties: {
            id: { type: "string" },
            title: { type: "string" },
            description: { type: "string" },
            tags: { type: "array", items: { type: "string" } },
            file: { type: "string", example: "previews/pricing-card.tsx" },
            dependencies: {
              type: "object",
              additionalProperties: { type: "string" },
            },
            libraryCount: { type: "integer" },
            fileCount: { type: "integer" },
            shadcnTheme: { type: "boolean" },
            updatedAt: { type: "string", format: "date-time" },
            url: {
              type: "string",
              format: "uri",
              example: `${base}/p/pricing-card`,
            },
            canManage: { type: "boolean" },
          },
        },
        Preview: {
          allOf: [
            { $ref: "#/components/schemas/PreviewSummary" },
            {
              type: "object",
              required: ["source", "createdAt", "updatedAt"],
              properties: {
                source: { type: "string" },
                files: {
                  type: "object",
                  additionalProperties: { type: "string" },
                },
                css: { type: "string" },
                createdAt: { type: "string", format: "date-time" },
                updatedAt: { type: "string", format: "date-time" },
              },
            },
          ],
        },
        PreviewCreate: {
          type: "object",
          required: ["source"],
          properties: {
            id: {
              type: "string",
              description:
                "Optional stable id (lowercase letters, digits, hyphens). Required fields also accept title instead of source.",
            },
            title: { type: "string" },
            description: { type: "string" },
            tags: {
              oneOf: [
                { type: "array", items: { type: "string" } },
                { type: "string", description: "Comma-separated tags" },
              ],
            },
            source: {
              type: "string",
              description:
                "TSX source with a default-exported React component. May include export const meta = { title, description, tags, dependencies, shadcn, shadcnTheme, css }.",
            },
            dependencies: {
              oneOf: [
                {
                  type: "object",
                  additionalProperties: { type: "string" },
                },
                { type: "array", items: { type: "string" } },
                {
                  type: "string",
                  description: "Comma-separated package specs",
                },
              ],
              description: "Optional npm package versions.",
            },
            files: {
              type: "object",
              additionalProperties: { type: "string" },
              description: "Optional companion virtual files keyed by path.",
            },
            css: {
              type: "string",
              description: "Optional custom Tailwind v4 CSS.",
            },
            shadcnTheme: {
              type: "boolean",
              description: "Enable shadcn/ui Tailwind v4 theme variables.",
            },
          },
        },
        PreviewUpdate: {
          type: "object",
          properties: {
            title: { type: "string" },
            description: { type: "string" },
            tags: {
              oneOf: [
                { type: "array", items: { type: "string" } },
                { type: "string" },
              ],
            },
            source: { type: "string" },
            dependencies: {
              oneOf: [
                {
                  type: "object",
                  additionalProperties: { type: "string" },
                },
                { type: "array", items: { type: "string" } },
                { type: "string" },
              ],
            },
            files: {
              type: "object",
              additionalProperties: { type: "string" },
            },
            css: { type: "string" },
            shadcnTheme: { type: "boolean" },
          },
        },
        AgentKey: {
          type: "object",
          required: ["id", "name", "createdAt"],
          properties: {
            id: { type: "string" },
            name: { type: "string" },
            createdAt: { type: "string", format: "date-time" },
          },
        },
        Error: {
          type: "object",
          required: ["error"],
          properties: { error: { type: "string" } },
        },
      },
      responses: {
        BadRequest: {
          description: "Invalid request",
          content: {
            "application/json": {
              schema: { $ref: "#/components/schemas/Error" },
            },
          },
        },
        Unauthorized: {
          description: "Missing or invalid agent key",
          content: {
            "application/json": {
              schema: { $ref: "#/components/schemas/Error" },
            },
          },
        },
        Forbidden: {
          description: "You do not own this preview or cannot manage keys",
          content: {
            "application/json": {
              schema: { $ref: "#/components/schemas/Error" },
            },
          },
        },
        NotFound: {
          description: "Preview or key not found",
          content: {
            "application/json": {
              schema: { $ref: "#/components/schemas/Error" },
            },
          },
        },
        Deleted: {
          description: "Deleted preview",
          content: {
            "application/json": {
              schema: {
                type: "object",
                required: ["preview"],
                properties: {
                  preview: { $ref: "#/components/schemas/PreviewSummary" },
                },
              },
            },
          },
        },
      },
    },
  };
}

function protectedResourceMetadata(origin: string, publishableKey?: string) {
  const cleanOrigin = origin.replace(/\/+$/, "");
  const properties = {
    resource_name: "UI Lab MCP",
    resource_documentation: `${cleanOrigin}/openapi.json`,
    scopes_supported: ["openid", "profile", "email"],
  };
  if (publishableKey?.trim()) {
    try {
      return generateProtectedResourceMetadata({
        resourceUrl: `${cleanOrigin}/api/mcp`,
        publishableKey: publishableKey.trim(),
        properties,
      });
    } catch {}
  }
  return {
    resource: `${cleanOrigin}/api/mcp`,
    authorization_servers: [],
    bearer_methods_supported: ["header"],
    ...properties,
  };
}

function serverCard(origin: string) {
  const cleanOrigin = origin.replace(/\/+$/, "");
  try {
    return generateServerCard({
      name: "com.uilab/ui-lab",
      version: "1.0.0",
      description: "Publish React TSX UI previews and get live URLs instantly.",
      title: "UI Lab",
      resourceUrl: `${cleanOrigin}/api/mcp`,
      websiteUrl: cleanOrigin,
      repository: { url: REPO_URL, source: "github" },
    });
  } catch {
    return {
      name: "com.uilab/ui-lab",
      version: "1.0.0",
      description: "Publish React TSX UI previews and get live URLs instantly.",
      remotes: [{ type: "streamable-http", url: `${cleanOrigin}/api/mcp` }],
    };
  }
}

function poppyDocument(origin: string) {
  const cleanOrigin = origin.replace(/\/+$/, "");
  const host = new URL(cleanOrigin).hostname;
  return {
    protocol_version: "1.0",
    organization: { name: "UI Lab", domain: host },
    apis: [
      {
        type: "mcp",
        url: `${cleanOrigin}/api/mcp`,
        description:
          "Create, read, update, delete, and open UI previews. Authenticate with a UI Lab agent key.",
      },
      {
        type: "openapi",
        url: `${cleanOrigin}/openapi.json`,
        description:
          "REST API for managing previews and agent keys. Reads are public; writes need an agent key.",
      },
    ],
  };
}

export function discoveryDocument(
  kind: DiscoveryKind,
  origin: string,
  publishableKey?: string,
): unknown {
  if (kind === "openapi") {
    return openApiDocument(origin);
  }
  if (kind === "poppy") {
    return poppyDocument(origin);
  }
  if (kind === "protected-resource") {
    return protectedResourceMetadata(origin, publishableKey);
  }
  return serverCard(origin);
}

export async function serveDiscoveryRequest(
  req: IncomingMessage,
  res: ServerResponse,
): Promise<void> {
  const origin = originFromHeaders(req);
  const url = new URL(req.url ?? "/", origin);
  const method = (req.method ?? "GET").toUpperCase();
  if (method !== "GET" && method !== "HEAD") {
    sendJson(res, 405, { error: "Method not allowed" });
    return;
  }
  const queryKind = url.searchParams.get("kind");
  const kind =
    (queryKind as DiscoveryKind | null) ??
    discoveryKindForPath(url.pathname) ??
    discoveryKindForPath(`/${url.searchParams.get("source") ?? ""}`);
  if (!kind) {
    sendJson(res, 404, { error: "Not found" });
    return;
  }
  const body = discoveryDocument(
    kind,
    origin,
    process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY,
  );
  if (method === "HEAD") {
    res.statusCode = 200;
    res.setHeader("Content-Type", "application/json; charset=utf-8");
    res.end();
    return;
  }
  sendJson(res, 200, body);
}

function originFromHeaders(req: IncomingMessage): string {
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
