import { describe, expect, test } from "bun:test";
import {
  LabError,
  type PreviewRecord,
  type PreviewSummary,
  slugForTitle,
  toSummary,
} from "../src/lab/core";
import { handleLabApi } from "./api";
import type { Authenticate, AuthUser } from "./auth";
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
      const ownerId = existing.ownerId ?? input.ownerId;
      if (ownerId) {
        next.ownerId = ownerId;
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
const USER_A = "user_alpha";
const USER_B = "user_beta";

const fakeAuth: Authenticate = async (
  authorization,
): Promise<AuthUser | null> => {
  const token = authorization?.match(/^Bearer\s+(.+)$/i)?.[1];
  if (token === USER_A || token === USER_B) {
    return { userId: token, tokenType: "session_token" };
  }
  return null;
};

async function api(
  store: PreviewStore,
  method: string,
  path: string,
  options: {
    body?: unknown;
    authorization?: string;
    authenticate?: Authenticate;
  } = {},
) {
  const authenticate =
    "authenticate" in options ? options.authenticate : fakeAuth;
  return handleLabApi(
    method,
    new URL(path, ORIGIN),
    options.body,
    options.authorization,
    {
      store,
      authenticate,
      origin: `${ORIGIN}/`,
    },
  );
}

const as = (userId: string) => ({ authorization: `Bearer ${userId}` });

function previewIds(body: unknown): string[] {
  return (body as { previews: Array<{ id: string }> }).previews.map(
    (preview) => preview.id,
  );
}

describe("handleLabApi", () => {
  test("config reports the auth provider", async () => {
    const store = memoryStore();
    expect(await api(store, "GET", "/api/lab/config")).toEqual({
      status: 200,
      body: { requiresAuth: true, authProvider: "clerk" },
    });
    expect(
      await api(store, "GET", "/api/lab/config", { authenticate: undefined }),
    ).toEqual({
      status: 200,
      body: { requiresAuth: false, authProvider: "none" },
    });
    expect(await api(store, "POST", "/api/lab/config")).toEqual({
      status: 405,
      body: { error: "Method not allowed" },
    });
  });

  test("requires sign-in for mutations", async () => {
    const store = memoryStore();
    expect(
      await api(store, "POST", "/api/lab/previews", {
        body: { title: "Hero" },
      }),
    ).toEqual({
      status: 401,
      body: { error: "Sign in required" },
    });
    expect(
      await api(store, "POST", "/api/lab/previews", {
        body: { title: "Hero" },
        authorization: "Bearer wrong",
      }),
    ).toEqual({ status: 401, body: { error: "Sign in required" } });

    const created = await api(store, "POST", "/api/lab/previews", {
      ...as(USER_A),
      body: { title: "Hero" },
    });
    expect(created.status).toBe(201);
    expect(
      (created.body as { preview: Record<string, unknown> }).preview.ownerId,
    ).toBeUndefined();
  });

  test("handles full CRUD with URLs, ownership, and file paths", async () => {
    const store = memoryStore();
    const auth = as(USER_A);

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
      canManage: true,
    });
    expect(record.ownerId).toBeUndefined();

    expect(
      await api(store, "POST", "/api/lab/previews", {
        ...auth,
        body: { title: "Hero Banner" },
      }),
    ).toEqual({
      status: 409,
      body: { error: "Preview already exists: hero-banner" },
    });

    const listed = await api(store, "GET", "/api/lab/previews", auth);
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
          canManage: true,
        },
      ],
    });

    expect(await api(store, "GET", "/api/lab/previews")).toEqual({
      status: 200,
      body: { previews: [] },
    });
    expect(await api(store, "GET", "/api/lab/previews", as(USER_B))).toEqual({
      status: 200,
      body: { previews: [] },
    });

    const fetched = await api(store, "GET", "/api/lab/previews/hero-banner");
    expect(fetched.status).toBe(200);
    expect(
      (fetched.body as { preview: { source: string } }).preview.source,
    ).toBe("export default () => <h1>Hi</h1>;");
    expect(
      (fetched.body as { preview: { canManage: boolean } }).preview.canManage,
    ).toBe(false);

    expect(
      await api(store, "PUT", "/api/lab/previews/hero-banner", {
        body: { title: "Nope" },
      }),
    ).toEqual({ status: 401, body: { error: "Sign in required" } });

    expect(
      await api(store, "PUT", "/api/lab/previews/hero-banner", {
        ...as(USER_B),
        body: { title: "Hijack" },
      }),
    ).toEqual({
      status: 403,
      body: { error: "You can only change previews you own" },
    });
    expect(
      await api(store, "DELETE", "/api/lab/previews/hero-banner", as(USER_B)),
    ).toEqual({
      status: 403,
      body: { error: "You can only change previews you own" },
    });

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
        canManage: true,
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

  test("searches and filters previews by query, tags, and ownership", async () => {
    const store = memoryStore();
    const authA = as(USER_A);
    await api(store, "POST", "/api/lab/previews", {
      ...authA,
      body: {
        title: "Hero banner",
        description: "Landing page header",
        tags: "landing,hero",
      },
    });
    await api(store, "POST", "/api/lab/previews", {
      ...authA,
      body: {
        title: "Pricing card",
        description: "Monthly plans",
        tags: "pricing,card",
      },
    });
    await api(store, "POST", "/api/lab/previews", {
      ...as(USER_B),
      body: {
        title: "Sign in form",
        description: "Email login",
        tags: "auth,form",
      },
    });
    await store.create({ title: "Public sample", tags: "landing,sample" });

    expect(
      previewIds((await api(store, "GET", "/api/lab/previews", authA)).body),
    ).toEqual(["hero-banner", "pricing-card", "public-sample"]);

    expect(
      previewIds(
        (await api(store, "GET", "/api/lab/previews?q=hero", authA)).body,
      ),
    ).toEqual(["hero-banner"]);
    expect(
      previewIds(
        (await api(store, "GET", "/api/lab/previews?q=monthly", authA)).body,
      ),
    ).toEqual(["pricing-card"]);
    expect(
      previewIds(
        (await api(store, "GET", "/api/lab/previews?q=landing", authA)).body,
      ),
    ).toEqual(["hero-banner", "public-sample"]);
    expect(
      previewIds(
        (await api(store, "GET", "/api/lab/previews?q=landing+hero", authA))
          .body,
      ),
    ).toEqual(["hero-banner"]);

    expect(
      previewIds(
        (await api(store, "GET", "/api/lab/previews?tag=landing", authA)).body,
      ),
    ).toEqual(["hero-banner", "public-sample"]);
    expect(
      previewIds(
        (await api(store, "GET", "/api/lab/previews?tag=landing,hero", authA))
          .body,
      ),
    ).toEqual(["hero-banner"]);
    expect(
      previewIds(
        (
          await api(
            store,
            "GET",
            "/api/lab/previews?tag=pricing&tag=card",
            authA,
          )
        ).body,
      ),
    ).toEqual(["pricing-card"]);
    expect(
      previewIds(
        (
          await api(
            store,
            "GET",
            "/api/lab/previews?tags=landing&q=sample",
            authA,
          )
        ).body,
      ),
    ).toEqual(["public-sample"]);

    expect(
      previewIds(
        (await api(store, "GET", "/api/lab/previews?mine=true", authA)).body,
      ),
    ).toEqual(["hero-banner", "pricing-card"]);
    expect(
      previewIds(
        (await api(store, "GET", "/api/lab/previews?mine=false", authA)).body,
      ),
    ).toEqual(["hero-banner", "pricing-card", "public-sample"]);
    expect(await api(store, "GET", "/api/lab/previews?mine=true")).toEqual({
      status: 401,
      body: { error: "Sign in required" },
    });
    expect(
      await api(store, "GET", "/api/lab/previews?mine=maybe", authA),
    ).toEqual({
      status: 400,
      body: { error: "mine must be true or false" },
    });
  });

  test("keeps public samples visible and claims them on edit", async () => {
    const store = memoryStore();
    await store.create({ title: "Sample card" });
    await store.create({ title: "Private card", ownerId: USER_A });

    expect(await api(store, "GET", "/api/lab/previews")).toEqual({
      status: 200,
      body: {
        previews: [
          {
            id: "sample-card",
            title: "Sample card",
            tags: [],
            file: "previews/sample-card.tsx",
            updatedAt: expect.any(String),
            url: `${ORIGIN}/p/sample-card`,
            canManage: false,
          },
        ],
      },
    });

    const asBeta = await api(store, "GET", "/api/lab/previews", as(USER_B));
    expect(asBeta.status).toBe(200);
    expect(
      (asBeta.body as { previews: Array<{ id: string; canManage: boolean }> })
        .previews,
    ).toEqual([
      expect.objectContaining({ id: "sample-card", canManage: true }),
    ]);

    const claimed = await api(store, "PUT", "/api/lab/previews/sample-card", {
      ...as(USER_B),
      body: { title: "Beta card" },
    });
    expect(claimed.status).toBe(200);
    expect(
      (claimed.body as { preview: { canManage: boolean } }).preview.canManage,
    ).toBe(true);

    expect(
      await api(store, "DELETE", "/api/lab/previews/sample-card", as(USER_A)),
    ).toEqual({
      status: 403,
      body: { error: "You can only change previews you own" },
    });
    expect((await store.get("sample-card")).ownerId).toBe(USER_B);
  });

  test("validates requests and returns route errors", async () => {
    const store = memoryStore();
    const auth = as(USER_A);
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
