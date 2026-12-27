import { describe, expect, test } from "bun:test";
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
import { handleLabApi } from "./api";
import { createMemoryAssetStore } from "./asset-store";
import type { Authenticate, AuthUser } from "./auth";
import type { PreviewStore } from "./github-store";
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
            : [],
        source:
          typeof input.source === "string"
            ? input.source
            : `export default () => <div>${title}</div>;`,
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
      const summary: PreviewSummary = toSummary(existing);
      return summary;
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
          version: 1,
          saved: false,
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
            version: 1,
            saved: false,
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

  test("tracks versions, diffs, restores, saves, and prunes expired unsaved previews", async () => {
    const store = memoryStore();
    const authA = as(USER_A);
    const authB = as(USER_B);

    const created = await api(store, "POST", "/api/lab/previews", {
      ...authA,
      body: {
        title: "Card",
        source: "export default () => <div>v1</div>;",
        message: "Initial card",
      },
    });
    expect(created.status).toBe(201);
    expect(
      (created.body as { preview: { version: number; saved: boolean } })
        .preview,
    ).toMatchObject({ version: 1, saved: false });

    const updated = await api(store, "PUT", "/api/lab/previews/card", {
      ...authA,
      body: {
        source: "export default () => <div>v2</div>;",
        message: "Bump text",
      },
    });
    expect(updated.status).toBe(200);
    expect(
      (updated.body as { preview: { version: number } }).preview.version,
    ).toBe(2);

    const history = await api(store, "GET", "/api/lab/previews/card/versions");
    expect(history.status).toBe(200);
    const versions = (
      history.body as {
        currentVersion: number;
        versions: Array<{ version: number; message?: string; rev: string }>;
      }
    ).versions;
    expect(versions.map((v) => v.version)).toEqual([2, 1]);
    expect(versions[0]?.message).toBe("Bump text");
    expect(versions[1]?.message).toBe("Initial card");

    const v1 = await api(
      store,
      "GET",
      "/api/lab/previews/card/versions/HEAD~1",
    );
    expect(v1.status).toBe(200);
    expect(
      (v1.body as { revision: { source: string } }).revision.source,
    ).toContain("v1");

    const diff = await api(store, "GET", "/api/lab/previews/card/diff");
    expect(diff.status).toBe(200);
    expect((diff.body as { changed: boolean; diff: string }).changed).toBe(
      true,
    );
    expect((diff.body as { diff: string }).diff).toContain(
      "-export default () => <div>v1</div>;",
    );
    expect((diff.body as { diff: string }).diff).toContain(
      "+export default () => <div>v2</div>;",
    );

    const forbiddenRestore = await api(
      store,
      "POST",
      "/api/lab/previews/card/restore",
      { ...authB, body: { ref: "v1" } },
    );
    expect(forbiddenRestore.status).toBe(403);

    const restored = await api(
      store,
      "POST",
      "/api/lab/previews/card/restore",
      {
        ...authA,
        body: { ref: "v1" },
      },
    );
    expect(restored.status).toBe(200);
    expect(
      (restored.body as { preview: { version: number; source: string } })
        .preview,
    ).toMatchObject({
      version: 3,
      source: "export default () => <div>v1</div>;",
    });

    const savedRes = await api(
      store,
      "POST",
      "/api/lab/previews/card/save",
      authA,
    );
    expect(savedRes.status).toBe(200);
    expect(
      (savedRes.body as { preview: { saved: boolean } }).preview.saved,
    ).toBe(true);

    const onlySaved = await api(
      store,
      "GET",
      "/api/lab/previews?saved=true",
      authA,
    );
    expect(previewIds(onlySaved.body)).toEqual(["card"]);
    const onlyUnsaved = await api(
      store,
      "GET",
      "/api/lab/previews?saved=false",
      authA,
    );
    expect(previewIds(onlyUnsaved.body)).toEqual([]);

    const oldDate = new Date(Date.now() - 40 * 86_400_000).toISOString();
    await store.create({
      id: "old-unsaved",
      title: "Old unsaved",
      ownerId: USER_A,
    });
    const oldUnsaved = await store.get("old-unsaved");
    oldUnsaved.updatedAt = oldDate;
    const savedCard = await store.get("card");
    savedCard.updatedAt = oldDate;
    await store.create({
      id: "other-old",
      title: "Other old",
      ownerId: USER_B,
    });
    const otherOld = await store.get("other-old");
    otherOld.updatedAt = oldDate;

    const dryRun = await api(store, "POST", "/api/lab/prune", {
      ...authA,
      body: { days: 30, dryRun: true },
    });
    expect(dryRun.status).toBe(200);
    expect(
      (dryRun.body as { deleted: Array<{ id: string }> }).deleted.map(
        (d) => d.id,
      ),
    ).toEqual(["old-unsaved"]);
    expect((await store.get("old-unsaved")).id).toBe("old-unsaved");

    const pruned = await api(store, "POST", "/api/lab/prune", {
      ...authA,
      body: { days: 30 },
    });
    expect(pruned.status).toBe(200);
    expect(
      (pruned.body as { deleted: Array<{ id: string }> }).deleted.map(
        (d) => d.id,
      ),
    ).toEqual(["old-unsaved"]);
    expect((await store.get("card")).saved).toBe(true);
    expect((await store.get("other-old")).id).toBe("other-old");
    await expect(store.get("old-unsaved")).rejects.toThrow("Preview not found");
  });

  test("uploads, serves, and auto-deletes linked assets on preview delete and prune", async () => {
    const store = memoryStore();
    const assetStore = createMemoryAssetStore();
    const authA: Authenticate = async () => ({
      userId: USER_A,
      tokenType: "session_token",
    });
    const authB: Authenticate = async () => ({
      userId: USER_B,
      tokenType: "session_token",
    });

    await handleLabApi(
      "POST",
      new URL("https://lab.example/api/lab/previews"),
      { id: "hero", title: "Hero" },
      undefined,
      { store, assetStore, authenticate: authA, origin: "https://lab.example" },
    );

    const pngBytes = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);
    const uploadRes = await handleLabApi(
      "POST",
      new URL("https://lab.example/api/lab/previews/hero/assets"),
      {
        filename: "banner.png",
        dataBase64: Buffer.from(pngBytes).toString("base64"),
      },
      undefined,
      { store, assetStore, authenticate: authA, origin: "https://lab.example" },
    );
    expect(uploadRes.status).toBe(201);
    const banner = (
      uploadRes.body as {
        asset: { id: string; url: string; contentType: string };
      }
    ).asset;
    expect(banner.contentType).toBe("image/png");
    expect(banner.url).toBe(`/api/lab/previews/hero/assets/${banner.id}`);

    const htmlRes = await handleLabApi(
      "POST",
      new URL("https://lab.example/api/lab/previews/hero/assets"),
      {
        filename: "page.html",
        contentType: "text/html",
        data: new Uint8Array(Buffer.from("<script>alert(1)</script>")),
      },
      undefined,
      { store, assetStore, authenticate: authA, origin: "https://lab.example" },
    );
    expect(htmlRes.status).toBe(201);
    const htmlAsset = (htmlRes.body as { asset: { id: string } }).asset;

    const forbidden = await handleLabApi(
      "DELETE",
      new URL(`https://lab.example/api/lab/previews/hero/assets/${banner.id}`),
      undefined,
      undefined,
      { store, assetStore, authenticate: authB, origin: "https://lab.example" },
    );
    expect(forbidden.status).toBe(403);

    const listRes = await handleLabApi(
      "GET",
      new URL("https://lab.example/api/lab/previews/hero/assets"),
      undefined,
      undefined,
      { store, assetStore, authenticate: authA, origin: "https://lab.example" },
    );
    expect(listRes.status).toBe(200);
    expect(
      (listRes.body as { assets: Array<{ id: string }> }).assets.length,
    ).toBe(2);

    const getRes = await handleLabApi(
      "GET",
      new URL(`https://lab.example${banner.url}`),
      undefined,
      undefined,
      { store, assetStore, origin: "https://lab.example" },
    );
    expect(getRes.status).toBe(200);
    expect(Array.from(getRes.rawBody ?? [])).toEqual(Array.from(pngBytes));
    expect(getRes.headers?.["Content-Type"]).toBe("image/png");
    expect(getRes.headers?.["X-Content-Type-Options"]).toBe("nosniff");
    expect(getRes.headers?.["Content-Security-Policy"]).toContain("sandbox");
    expect(getRes.headers?.["Content-Disposition"]).toContain("inline");

    const getHtmlRes = await handleLabApi(
      "GET",
      new URL(
        `https://lab.example/api/lab/previews/hero/assets/${htmlAsset.id}`,
      ),
      undefined,
      undefined,
      { store, assetStore, origin: "https://lab.example" },
    );
    expect(getHtmlRes.headers?.["Content-Disposition"]).toContain("attachment");

    const unicodeRes = await handleLabApi(
      "POST",
      new URL("https://lab.example/api/lab/previews/hero/assets"),
      {
        filename: "写真-🚀.png",
        dataBase64: Buffer.from(pngBytes).toString("base64"),
      },
      undefined,
      { store, assetStore, authenticate: authA, origin: "https://lab.example" },
    );
    expect(unicodeRes.status).toBe(201);
    const unicodeAsset = (unicodeRes.body as { asset: { id: string } }).asset;
    const getUnicodeRes = await handleLabApi(
      "GET",
      new URL(
        `https://lab.example/api/lab/previews/hero/assets/${unicodeAsset.id}`,
      ),
      undefined,
      undefined,
      { store, assetStore, origin: "https://lab.example" },
    );
    const disposition = getUnicodeRes.headers?.["Content-Disposition"] ?? "";
    expect(disposition).toMatch(/^[\x20-\x7E]+$/);
    expect(disposition).toContain("filename*=UTF-8''");
    expect(disposition).toContain(encodeURIComponent("写真-🚀.png"));

    const delAssetRes = await handleLabApi(
      "DELETE",
      new URL(
        `https://lab.example/api/lab/previews/hero/assets/${htmlAsset.id}`,
      ),
      undefined,
      undefined,
      { store, assetStore, authenticate: authA, origin: "https://lab.example" },
    );
    expect(delAssetRes.status).toBe(200);
    expect((await assetStore.list("hero")).length).toBe(2);

    const delPreviewRes = await handleLabApi(
      "DELETE",
      new URL("https://lab.example/api/lab/previews/hero"),
      undefined,
      undefined,
      { store, assetStore, authenticate: authA, origin: "https://lab.example" },
    );
    expect(delPreviewRes.status).toBe(200);
    expect(
      (delPreviewRes.body as { deletedAssets: number }).deletedAssets,
    ).toBe(2);
    expect(await assetStore.list("hero")).toEqual([]);

    await handleLabApi(
      "POST",
      new URL("https://lab.example/api/lab/previews"),
      { id: "stale", title: "Stale" },
      undefined,
      { store, assetStore, authenticate: authA, origin: "https://lab.example" },
    );
    const stale = await store.get("stale");
    stale.updatedAt = new Date(Date.now() - 45 * 86_400_000).toISOString();
    await assetStore.upload({
      previewId: "stale",
      filename: "temp.png",
      data: pngBytes,
      ownerId: USER_A,
    });
    expect((await assetStore.list("stale")).length).toBe(1);

    const dryRunRes = await handleLabApi(
      "POST",
      new URL("https://lab.example/api/lab/prune"),
      { days: 30, dryRun: true },
      undefined,
      { store, assetStore, authenticate: authA, origin: "https://lab.example" },
    );
    expect(dryRunRes.status).toBe(200);
    expect((await assetStore.list("stale")).length).toBe(1);

    const pruneRes = await handleLabApi(
      "POST",
      new URL("https://lab.example/api/lab/prune"),
      { days: 30 },
      undefined,
      { store, assetStore, authenticate: authA, origin: "https://lab.example" },
    );
    expect(pruneRes.status).toBe(200);
    expect(await assetStore.list("stale")).toEqual([]);
  });
});
