import { describe, expect, test } from "bun:test";
import {
  LabError,
  type PreviewRecord,
  type PreviewSummary,
  slugForTitle,
  toSummary,
} from "../src/lab/core";
import { handleLabApi } from "./api";
import type { PreviewStore } from "./github-store";

function memoryStore(): PreviewStore {
  const records = new Map<string, PreviewRecord>();
  return {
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
            : [],
        source:
          typeof input.source === "string"
            ? input.source
            : `export default () => <div>${title}</div>;`,
        createdAt: now,
        updatedAt: now,
      };
      if (typeof input.description === "string" && input.description) {
        record.description = input.description;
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
      if (input.tags !== undefined) {
        next.tags =
          typeof input.tags === "string"
            ? input.tags.split(",").filter(Boolean)
            : Array.isArray(input.tags)
              ? (input.tags as string[])
              : [];
      }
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
      const summary: PreviewSummary = toSummary(existing);
      return summary;
    },
  };
}

const ORIGIN = "https://lab.example.com";
const TOKEN = "lab_secret";

async function api(
  store: PreviewStore,
  method: string,
  path: string,
  options: { body?: unknown; authorization?: string; token?: string } = {},
) {
  const token = "token" in options ? options.token : TOKEN;
  return handleLabApi(
    method,
    new URL(path, ORIGIN),
    options.body,
    options.authorization,
    {
      store,
      writeToken: token,
      origin: `${ORIGIN}/`,
    },
  );
}

describe("handleLabApi", () => {
  test("config reports whether writes need a token", async () => {
    const store = memoryStore();
    expect(await api(store, "GET", "/api/lab/config")).toEqual({
      status: 200,
      body: { requiresAuth: true },
    });
    expect(await api(store, "GET", "/api/lab/config", { token: "" })).toEqual({
      status: 200,
      body: { requiresAuth: false },
    });
    expect(await api(store, "POST", "/api/lab/config")).toEqual({
      status: 405,
      body: { error: "Method not allowed" },
    });
  });

  test("requires the write token for mutations", async () => {
    const store = memoryStore();
    expect(
      await api(store, "POST", "/api/lab/previews", {
        body: { title: "Hero" },
      }),
    ).toEqual({
      status: 401,
      body: { error: "Write token required" },
    });
    expect(
      await api(store, "POST", "/api/lab/previews", {
        body: { title: "Hero" },
        authorization: "Bearer wrong",
      }),
    ).toEqual({ status: 401, body: { error: "Write token required" } });

    const openStore = memoryStore();
    const open = await api(openStore, "POST", "/api/lab/previews", {
      token: "",
      body: { title: "Open" },
    });
    expect(open.status).toBe(201);
  });

  test("handles full CRUD with URLs and file paths", async () => {
    const store = memoryStore();
    const auth = { authorization: `Bearer ${TOKEN}` };

    const created = await api(store, "POST", "/api/lab/previews", {
      ...auth,
      body: {
        title: "Hero Banner",
        description: "Top of page",
        tags: "landing,hero",
        source: "export default () => <h1>Hi</h1>;",
      },
    });
    expect(created.status).toBe(201);
    const record = (created.body as { preview: Record<string, unknown> })
      .preview;
    expect(record).toMatchObject({
      id: "hero-banner",
      title: "Hero Banner",
      description: "Top of page",
      tags: ["landing", "hero"],
      file: "previews/hero-banner.tsx",
      url: `${ORIGIN}/p/hero-banner`,
    });

    expect(
      await api(store, "POST", "/api/lab/previews", {
        ...auth,
        body: { title: "Hero Banner" },
      }),
    ).toEqual({
      status: 409,
      body: { error: "Preview already exists: hero-banner" },
    });

    const listed = await api(store, "GET", "/api/lab/previews");
    expect(listed.status).toBe(200);
    expect(listed.body).toEqual({
      previews: [
        {
          id: "hero-banner",
          title: "Hero Banner",
          description: "Top of page",
          tags: ["landing", "hero"],
          file: "previews/hero-banner.tsx",
          updatedAt: (record as { updatedAt: string }).updatedAt,
          url: `${ORIGIN}/p/hero-banner`,
        },
      ],
    });

    const fetched = await api(store, "GET", "/api/lab/previews/hero-banner");
    expect(fetched.status).toBe(200);
    expect(
      (fetched.body as { preview: { source: string } }).preview.source,
    ).toBe("export default () => <h1>Hi</h1>;");

    expect(
      await api(store, "PUT", "/api/lab/previews/hero-banner", {
        body: { title: "Nope" },
      }),
    ).toEqual({ status: 401, body: { error: "Write token required" } });

    const updated = await api(store, "PUT", "/api/lab/previews/hero-banner", {
      ...auth,
      body: { title: "Hero v2", description: "", tags: "landing" },
    });
    expect(updated.status).toBe(200);
    expect(updated.body).toMatchObject({
      preview: {
        id: "hero-banner",
        title: "Hero v2",
        tags: ["landing"],
        url: `${ORIGIN}/p/hero-banner`,
      },
    });
    expect(
      (updated.body as { preview: Record<string, unknown> }).preview
        .description,
    ).toBeUndefined();

    const deleted = await api(
      store,
      "DELETE",
      "/api/lab/previews/hero-banner",
      auth,
    );
    expect(deleted.status).toBe(200);
    expect((deleted.body as { preview: { id: string } }).preview.id).toBe(
      "hero-banner",
    );

    const recreated = await api(store, "POST", "/api/lab/previews", {
      ...auth,
      body: { title: "Query Delete" },
    });
    expect(recreated.status).toBe(201);
    const queryDeleted = await api(
      store,
      "DELETE",
      "/api/lab/previews?id=query-delete",
      auth,
    );
    expect(queryDeleted.status).toBe(200);
    expect(await api(store, "GET", "/api/lab/previews/query-delete")).toEqual({
      status: 404,
      body: { error: "Preview not found: query-delete" },
    });
  });

  test("validates requests and returns route errors", async () => {
    const store = memoryStore();
    const auth = { authorization: `Bearer ${TOKEN}` };
    expect(await api(store, "GET", "/api/lab/previews/Bad_ID")).toEqual({
      status: 400,
      body: { error: 'Invalid preview id: "Bad_ID"' },
    });
    expect(await api(store, "GET", "/api/lab/previews/missing")).toEqual({
      status: 404,
      body: { error: "Preview not found: missing" },
    });
    expect(await api(store, "DELETE", "/api/lab/previews", auth)).toEqual({
      status: 400,
      body: { error: "Preview id is required" },
    });
    expect(
      await api(store, "POST", "/api/lab/previews", { ...auth, body: [] }),
    ).toEqual({
      status: 400,
      body: { error: "Request body must be a JSON object" },
    });
    expect(await api(store, "PATCH", "/api/lab/previews")).toEqual({
      status: 405,
      body: { error: "Method not allowed" },
    });
    expect(await api(store, "GET", "/api/nope")).toEqual({
      status: 404,
      body: { error: "Not found" },
    });
    expect(
      await api(store, "DELETE", "/api/lab/previews/missing", auth),
    ).toEqual({
      status: 404,
      body: { error: "Preview not found: missing" },
    });
  });
});
