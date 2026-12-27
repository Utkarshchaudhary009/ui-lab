import { describe, expect, test } from "bun:test";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import {
  LabError,
  normalizeMessage,
  type PreviewRecord,
  type PreviewRevision,
  type PreviewSummary,
  resolveRevisionRef,
  slugForTitle,
  toRevisionSummary,
  toSummary,
} from "../src/lab/core";
import { createMemoryAssetStore } from "./asset-store";
import type { AuthUser } from "./auth";
import type { PreviewStore } from "./github-store";
import { createLabMcpServer } from "./mcp";
import {
  applySavedFlag,
  buildRevision,
  capRevisions,
  planPrune,
  updateRecordWithRevision,
  withBaselineRevision,
} from "./store-records";

function memoryStore(): PreviewStore {
  const records = new Map<string, PreviewRecord>();
  const revisions = new Map<string, PreviewRevision[]>();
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
      const saved = input.saved === true;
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
        version: 1,
        saved,
      };
      if (saved) {
        record.savedAt = now;
      }
      if (typeof input.description === "string" && input.description) {
        record.description = input.description;
      }
      if (input.ownerId) {
        record.ownerId = input.ownerId;
      }
      records.set(id, record);
      revisions.set(id, [
        buildRevision(record, 1, {
          message: normalizeMessage(input.message) ?? "Initial version",
          authorId: record.ownerId,
          createdAt: now,
        }),
      ]);
      return record;
    },
    async update(id, input) {
      const existing = records.get(id);
      if (!existing) {
        throw new LabError(`Preview not found: ${id}`, 404);
      }
      const { record, revision } = updateRecordWithRevision(
        existing,
        input,
        new Date().toISOString(),
      );
      records.set(id, record);
      if (revision) {
        const list = withBaselineRevision(existing, revisions.get(id) ?? []);
        revisions.set(id, capRevisions([...list, revision]));
      }
      return record;
    },
    async remove(id) {
      const existing = records.get(id);
      if (!existing) {
        throw new LabError(`Preview not found: ${id}`, 404);
      }
      records.delete(id);
      revisions.delete(id);
      return toSummary(existing) as PreviewSummary;
    },
    async listRevisions(id) {
      const record = await store.get(id);
      return withBaselineRevision(record, revisions.get(id) ?? [])
        .sort((a, b) => b.version - a.version)
        .map(toRevisionSummary);
    },
    async getRevision(id, ref) {
      const record = await store.get(id);
      const list = withBaselineRevision(record, revisions.get(id) ?? []);
      return resolveRevisionRef(ref, list, record.version ?? 1);
    },
    async restoreRevision(id, ref, options) {
      const target = await store.getRevision(id, ref);
      return store.update(id, {
        title: target.title,
        description: target.description ?? "",
        tags: target.tags,
        source: target.source,
        message:
          normalizeMessage(options?.message) ?? `Restore v${target.version}`,
        ownerId: options?.ownerId,
      });
    },
    async setSaved(id, saved) {
      const existing = await store.get(id);
      const next = applySavedFlag(existing, saved, new Date().toISOString());
      records.set(id, next);
      return next;
    },
    async prune(options) {
      const plan = planPrune([...records.values()], options);
      if (!plan.dryRun) {
        for (const target of plan.targets) {
          records.delete(target.id);
          revisions.delete(target.id);
        }
      }
      return {
        cutoff: plan.cutoff,
        olderThanDays: plan.olderThanDays,
        dryRun: plan.dryRun,
        deleted: plan.targets.map(toSummary),
      };
    },
  };
  return store;
}

const origin = "https://lab.example.com";
const user: AuthUser = {
  userId: "user_alpha",
  tokenType: "agent_key",
};

async function connect(
  store: PreviewStore,
  assetStore = createMemoryAssetStore(),
) {
  const server = createLabMcpServer({ store, assetStore, origin, user });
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
        "publish_preview",
        "update_preview",
        "delete_preview",
        "open_preview",
        "list_versions",
        "diff_preview",
        "restore_preview",
        "set_saved",
        "prune_previews",
        "list_assets",
        "upload_asset",
        "delete_asset",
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

  test("supports version history, diff, restore, save, and prune tools", async () => {
    const { client, close } = await connect(memoryStore());
    try {
      await client.callTool({
        name: "publish_preview",
        arguments: {
          id: "card",
          title: "Card",
          source: "export default () => <div>v1</div>;",
          message: "Initial",
        },
      });
      await client.callTool({
        name: "publish_preview",
        arguments: {
          id: "card",
          source: "export default () => <div>v2</div>;",
          message: "Second",
        },
      });
      const versions = payload(
        await client.callTool({
          name: "list_versions",
          arguments: { id: "card" },
        }),
      );
      expect(
        (versions.versions as Array<{ version: number }>).map((v) => v.version),
      ).toEqual([2, 1]);

      const diff = payload(
        await client.callTool({
          name: "diff_preview",
          arguments: { id: "card" },
        }),
      );
      expect(diff.changed).toBe(true);
      expect(String(diff.diff)).toContain(
        "+export default () => <div>v2</div>;",
      );

      const restored = payload(
        await client.callTool({
          name: "restore_preview",
          arguments: { id: "card", ref: "v1" },
        }),
      );
      expect((restored.preview as { version: number }).version).toBe(3);

      const saved = payload(
        await client.callTool({
          name: "set_saved",
          arguments: { id: "card", saved: true },
        }),
      );
      expect((saved.preview as { saved: boolean }).saved).toBe(true);

      const pruned = payload(
        await client.callTool({
          name: "prune_previews",
          arguments: { days: 30, dryRun: true },
        }),
      );
      expect(pruned.deleted).toEqual([]);
    } finally {
      await close();
    }
  });

  test("uploads, lists, deletes assets, and auto-deletes them with the preview", async () => {
    const store = memoryStore();
    const assetStore = createMemoryAssetStore();
    const { client, close } = await connect(store, assetStore);
    try {
      await client.callTool({
        name: "publish_preview",
        arguments: {
          id: "media-card",
          title: "Media Card",
          source: "export default () => <div>Media</div>;",
        },
      });
      const uploaded = payload(
        await client.callTool({
          name: "upload_asset",
          arguments: {
            id: "media-card",
            filename: "hero.png",
            dataBase64: Buffer.from([137, 80, 78, 71]).toString("base64"),
          },
        }),
      );
      const asset = uploaded.asset as { id: string; url: string };
      expect(asset.url).toBe(`/api/lab/previews/media-card/assets/${asset.id}`);

      const listed = payload(
        await client.callTool({
          name: "list_assets",
          arguments: { id: "media-card" },
        }),
      );
      expect((listed.assets as Array<{ id: string }>).length).toBe(1);

      const second = payload(
        await client.callTool({
          name: "upload_asset",
          arguments: {
            id: "media-card",
            filename: "notes.txt",
            dataBase64: Buffer.from("hello").toString("base64"),
          },
        }),
      );
      const secondAsset = second.asset as { id: string };
      await client.callTool({
        name: "delete_asset",
        arguments: { id: "media-card", assetId: secondAsset.id },
      });
      expect((await assetStore.list("media-card")).length).toBe(1);

      const deleted = payload(
        await client.callTool({
          name: "delete_preview",
          arguments: { id: "media-card" },
        }),
      );
      expect(deleted.deletedAssets).toBe(1);
      expect(await assetStore.list("media-card")).toEqual([]);
    } finally {
      await close();
    }
  });
});
