import { describe, expect, test } from "bun:test";
import {
  discoveryDocument,
  discoveryKindForPath,
  openApiDocument,
} from "./discovery";

const origin = "https://lab.example.com";

describe("discovery documents", () => {
  test("maps well-known paths", () => {
    expect(discoveryKindForPath("/.well-known/poppy.json")).toBe("poppy");
    expect(discoveryKindForPath("/.well-known/oauth-protected-resource")).toBe(
      "protected-resource",
    );
    expect(
      discoveryKindForPath("/.well-known/oauth-protected-resource/api/mcp"),
    ).toBe("protected-resource");
    expect(discoveryKindForPath("/.well-known/mcp/server-card.json")).toBe(
      "server-card",
    );
    expect(discoveryKindForPath("/openapi.json")).toBe("openapi");
    expect(discoveryKindForPath("/api/mcp")).toBeNull();
  });

  test("openapi spec covers previews, keys, and MCP", () => {
    const spec = openApiDocument(`${origin}/`) as {
      servers: Array<{ url: string }>;
      paths: Record<string, unknown>;
      components: {
        securitySchemes: Record<string, unknown>;
        schemas: Record<string, unknown>;
      };
    };
    expect(spec.servers).toEqual([expect.objectContaining({ url: origin })]);
    expect(Object.keys(spec.paths)).toEqual(
      expect.arrayContaining([
        "/api/lab/previews",
        "/api/lab/previews/{id}",
        "/api/lab/previews/{id}/versions",
        "/api/lab/previews/{id}/versions/{ref}",
        "/api/lab/previews/{id}/diff",
        "/api/lab/previews/{id}/restore",
        "/api/lab/previews/{id}/save",
        "/api/lab/previews/{id}/unsave",
        "/api/lab/previews/{id}/assets",
        "/api/lab/previews/{id}/assets/{assetId}",
        "/api/lab/prune",
        "/api/lab/keys",
        "/api/lab/keys/{id}",
        "/api/mcp",
      ]),
    );
    expect(spec.components.securitySchemes.bearerAuth).toMatchObject({
      type: "http",
      scheme: "bearer",
    });
    const create = JSON.stringify(spec.paths["/api/lab/previews"]);
    expect(create).toContain("bearerAuth");
    const list = spec.paths["/api/lab/previews"] as {
      get: { parameters: Array<{ name: string }> };
    };
    expect(list.get.parameters.map((parameter) => parameter.name)).toEqual([
      "q",
      "tag",
      "tags",
      "mine",
      "saved",
    ]);
  });

  test("poppy lists MCP and OpenAPI endpoints", () => {
    const doc = discoveryDocument("poppy", origin) as {
      protocol_version: string;
      organization: { name: string; domain: string };
      apis: Array<{ type: string; url: string; description: string }>;
    };
    expect(doc.protocol_version).toBe("1.0");
    expect(doc.organization).toEqual({
      name: "UI Lab",
      domain: "lab.example.com",
    });
    expect(doc.apis).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ type: "mcp", url: `${origin}/api/mcp` }),
        expect.objectContaining({
          type: "openapi",
          url: `${origin}/openapi.json`,
        }),
      ]),
    );
  });

  test("server card points at the MCP endpoint", () => {
    const card = discoveryDocument("server-card", origin) as {
      name: string;
      remotes: Array<{ type: string; url: string }>;
    };
    expect(card.name).toBe("com.uilab/ui-lab");
    expect(card.remotes).toEqual([
      { type: "streamable-http", url: `${origin}/api/mcp` },
    ]);
  });

  test("protected resource metadata uses Clerk or a safe fallback", () => {
    const fallback = discoveryDocument("protected-resource", origin) as {
      resource: string;
      bearer_methods_supported: string[];
    };
    expect(fallback.resource).toBe(`${origin}/api/mcp`);
    expect(fallback.bearer_methods_supported).toEqual(["header"]);

    const withKey = discoveryDocument(
      "protected-resource",
      origin,
      "pk_test_ZXhhbXBsZS5jbGVyay5hY2NvdW50cy5kZXYk",
    ) as {
      resource: string;
      authorization_servers: string[];
    };
    expect(withKey.resource).toBe(`${origin}/api/mcp`);
    expect(withKey.authorization_servers[0]).toStartWith("https://");
  });
});
