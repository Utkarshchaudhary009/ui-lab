import { describe, expect, test } from "bun:test";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import {
  LabError,
  type PreviewRecord,
  type PreviewSummary,
  slugForTitle,
  toSummary,
} from "../src/lab/core";
import type { AuthUser } from "./auth";
import type { PreviewStore } from "./github-store";
import { createLabMcpServer } from "./mcp";

function memoryStore(): PreviewStore {
  const records = new Map<string, PreviewRecord>();
  const store: PreviewStore = {
    async list() {
      return [...records.values()]
        .map(toSummary)
        .sort((a, b) => a.title.localeCompare(b.title));
    },
    async get(id) {
      const record = records.get(id);
      if (!record) {
        throw new LabError(`Preview not found: ${id}`, 404);
      }
      return record;
    },
    async create(input) {
      const title = String(input.title ?? "Preview");
      const id = typeof input.id === "string" ? input.id : slugForTitle(title);
      if (records.has(id)) {
        throw new LabError(`Preview already exists: ${id}`, 409);
      }
      const now = new Date().toISOString();
      const record: PreviewRecord = {
        id,
        title,
        tags:
          typeof input.tags === "string"
            ? input.tags.split(",").filter(Boolean)
            : Array.isArray(input.tags)
              ? (input.tags as string[])
              : [],
        source: typeof input.source === "string" ? input.source : "",
        createdAt: now,
        updatedAt: now,
      };
      if (typeof input.description === "string" && input.description) {
        record.description = input.description;
      }
      if (input.ownerId) {
        record.ownerId = input.ownerId;
      }
      records.set(id, record);
      return record;
    },
    async update(id, input) {
      const existing = records.get(id);
      if (!existing) {
        throw new LabError(`Preview not found: ${id}`, 404);
      }
      const next: PreviewRecord = {
        ...existing,
        title: input.title !== undefined ? String(input.title) : existing.title,
        source:
          input.source !== undefined ? String(input.source) : existing.source,
        updatedAt: new Date().toISOString(),
      };
      if (input.description !== undefined) {
        if (input.description === "") {
          delete next.description;
        } else {
          next.description = String(input.description);
        }
      }
      records.set(id, next);
      return next;
    },
    async remove(id) {
      const existing = records.get(id);
      if (!existing) {
        throw new LabError(`Preview not found: ${id}`, 404);
      }
      records.delete(id);
      return toSummary(existing) as PreviewSummary;
    },
  };
  return store;
}

const origin = "https://lab.example.com";
const user: AuthUser = {
  userId: "user_alpha",
  tokenType: "agent_key",
};

async function connect(store: PreviewStore) {
  const server = createLabMcpServer({ store, origin, user });
  const [clientTransport, serverTransport] =
    InMemoryTransport.createLinkedPair();
  const client = new Client({ name: "test-client", version: "1.0.0" });
  await Promise.all([
    server.connect(serverTransport),
    client.connect(clientTransport),
  ]);
  return {
    client,
    close: async () => {
      await client.close();
      await server.close();
    },
  };
}

function payload(result: Awaited<ReturnType<Client["callTool"]>>) {
  const content = result.content as Array<{ type: string; text?: string }>;
  const text = content.find((item) => item.type === "text")?.text ?? "";
  return JSON.parse(text) as Record<string, unknown>;
}

describe("UI Lab MCP server", () => {
  test("publishes, reads, updates, lists, opens, and deletes previews", async () => {
    const { client, close } = await connect(memoryStore());
    try {
      const tools = await client.listTools();
      expect(tools.tools.map((tool) => tool.name)).toEqual([
        "list_previews",
        "get_preview",
        "search_shadcn",
        "publish_preview",
        "update_preview",
        "delete_preview",
        "open_preview",
      ]);

      const created = await client.callTool({
        name: "publish_preview",
        arguments: {
          source: "export default function Preview() { return <div>Hi</div>; }",
          title: "Hero Card",
          description: "Top of page",
          tags: ["landing", "hero"],
        },
      });
      expect(created.isError).toBeFalsy();
      const preview = payload(created).preview as Record<string, unknown>;
      expect(preview).toMatchObject({
        id: "hero-card",
        title: "Hero Card",
        description: "Top of page",
        tags: ["landing", "hero"],
        url: `${origin}/p/hero-card`,
        canManage: true,
      });

      const opened = payload(
        await client.callTool({
          name: "open_preview",
          arguments: { id: "hero-card", mode: "embed" },
        }),
      );
      expect(opened).toEqual({
        id: "hero-card",
        title: "Hero Card",
        openUrl: `${origin}/embed/hero-card`,
        url: `${origin}/p/hero-card`,
        embedUrl: `${origin}/embed/hero-card`,
      });

      const updated = payload(
        await client.callTool({
          name: "publish_preview",
          arguments: {
            id: "hero-card",
            source: "export default function Preview() { return <p>V2</p>; }",
            title: "Hero v2",
          },
        }),
      );
      expect(updated.preview).toMatchObject({
        id: "hero-card",
        title: "Hero v2",
        source: "export default function Preview() { return <p>V2</p>; }",
      });

      const fetched = payload(
        await client.callTool({
          name: "get_preview",
          arguments: { id: "hero-card" },
        }),
      );
      expect((fetched.preview as Record<string, unknown>).title).toBe(
        "Hero v2",
      );

      const listed = payload(
        await client.callTool({ name: "list_previews", arguments: {} }),
      );
      expect(
        (listed.previews as Array<{ id: string }>).map((item) => item.id),
      ).toEqual(["hero-card"]);

      const patched = payload(
        await client.callTool({
          name: "update_preview",
          arguments: { id: "hero-card", description: "" },
        }),
      );
      expect(
        (patched.preview as Record<string, unknown>).description,
      ).toBeUndefined();

      await client.callTool({
        name: "delete_preview",
        arguments: { id: "hero-card" },
      });
      const afterDelete = await client.callTool({
        name: "get_preview",
        arguments: { id: "hero-card" },
      });
      expect(afterDelete.isError).toBe(true);
      expect(
        (afterDelete.content as Array<{ text?: string }>)[0]?.text,
      ).toContain("Preview not found");
    } finally {
      await close();
    }
  });

  test("searches and filters previews by query, tags, and ownership", async () => {
    const store = memoryStore();
    await store.create({
      id: "team-pricing",
      title: "Team pricing",
      tags: ["pricing"],
      ownerId: "user_beta",
      source: "export default function Preview() { return null; }",
    });
    await store.create({
      id: "public-landing",
      title: "Public landing",
      tags: ["landing", "sample"],
      source: "export default function Preview() { return null; }",
    });
    const { client, close } = await connect(store);
    try {
      await client.callTool({
        name: "publish_preview",
        arguments: {
          source: "export default function Preview() { return <h1>Hi</h1>; }",
          title: "Hero banner",
          description: "Landing page header",
          tags: ["landing", "hero"],
        },
      });

      const all = payload(
        await client.callTool({ name: "list_previews", arguments: {} }),
      );
      expect(
        (all.previews as Array<{ id: string }>).map((item) => item.id),
      ).toEqual(["hero-banner", "public-landing"]);

      const searched = payload(
        await client.callTool({
          name: "list_previews",
          arguments: { query: "landing header" },
        }),
      );
      expect(
        (searched.previews as Array<{ id: string }>).map((item) => item.id),
      ).toEqual(["hero-banner"]);

      const byDescription = payload(
        await client.callTool({
          name: "list_previews",
          arguments: { query: "landing" },
        }),
      );
      expect(
        (byDescription.previews as Array<{ id: string }>).map(
          (item) => item.id,
        ),
      ).toEqual(["hero-banner", "public-landing"]);

      const taggedArray = payload(
        await client.callTool({
          name: "list_previews",
          arguments: { tags: ["landing", "hero"] },
        }),
      );
      expect(
        (taggedArray.previews as Array<{ id: string }>).map((item) => item.id),
      ).toEqual(["hero-banner"]);

      const taggedString = payload(
        await client.callTool({
          name: "list_previews",
          arguments: { tags: "landing,sample" },
        }),
      );
      expect(
        (taggedString.previews as Array<{ id: string }>).map((item) => item.id),
      ).toEqual(["public-landing"]);

      const mine = payload(
        await client.callTool({
          name: "list_previews",
          arguments: { mine: true },
        }),
      );
      expect(
        (mine.previews as Array<{ id: string }>).map((item) => item.id),
      ).toEqual(["hero-banner"]);
    } finally {
      await close();
    }
  });

  test("returns tool errors for previews owned by someone else", async () => {
    const store = memoryStore();
    await store.create({
      id: "theirs",
      title: "Theirs",
      source: "export default function Preview() { return null; }",
      ownerId: "user_beta",
    });
    const { client, close } = await connect(store);
    try {
      const result = await client.callTool({
        name: "update_preview",
        arguments: { id: "theirs", title: "Mine" },
      });
      expect(result.isError).toBe(true);
      expect((result.content as Array<{ text?: string }>)[0]?.text).toBe(
        "You can only change previews you own",
      );
    } finally {
      await close();
    }
  });
});
