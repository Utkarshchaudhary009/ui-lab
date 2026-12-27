import { describe, expect, test } from "bun:test";
import { LabError } from "../src/lab/core";
import {
  createMongoStore,
  type PreviewCollection,
  type PreviewDoc,
  type RevisionCollection,
  type RevisionDoc,
} from "./mongo-store";

function fakeCollection(options: { duplicateOnce?: boolean } = {}) {
  const docs = new Map<string, PreviewDoc>();
  let duplicateOnce = options.duplicateOnce ?? false;
  let insertCalls = 0;
  const collection: PreviewCollection = {
    find: () => ({
      toArray: async () => [...docs.values()].map((doc) => ({ ...doc })),
    }),
    findOne: async ({ _id }) => {
      const doc = docs.get(_id);
      return doc ? { ...doc } : null;
    },
    insertOne: async (doc) => {
      insertCalls += 1;
      if (duplicateOnce) {
        duplicateOnce = false;
        throw Object.assign(new Error("duplicate"), { code: 11000 });
      }
      if (docs.has(doc._id)) {
        throw Object.assign(new Error("duplicate"), { code: 11000 });
      }
      docs.set(doc._id, { ...doc });
      return { acknowledged: true };
    },
    replaceOne: async ({ _id }, doc) => {
      if (!docs.has(_id)) {
        return { matchedCount: 0 };
      }
      docs.set(_id, { ...doc });
      return { matchedCount: 1 };
    },
    findOneAndDelete: async ({ _id }) => {
      const doc = docs.get(_id);
      if (!doc) {
        return null;
      }
      docs.delete(_id);
      return { ...doc };
    },
  };
  return {
    store: createMongoStore({ uri: "mongodb://unused", collection }),
    docs,
    insertCalls: () => insertCalls,
  };
}

const SOURCE = `export const meta = {
  title: "Pricing card",
  description: "Plans",
  tags: ["marketing", "card"],
};

export default function Pricing() {
  return <div className="p-6">Pricing</div>;
}
`;

describe("createMongoStore", () => {
  test("starts empty and stores records in the collection", async () => {
    const fake = fakeCollection();
    expect(await fake.store.list()).toEqual([]);
    await expect(fake.store.get("missing")).rejects.toThrow(
      "Preview not found",
    );

    const created = await fake.store.create({ source: SOURCE });
    expect(created.id).toBe("pricing-card");
    expect(created.title).toBe("Pricing card");
    expect(created.description).toBe("Plans");
    expect(created.tags).toEqual(["marketing", "card"]);
    expect(created.createdAt).toBe(created.updatedAt);
    expect(fake.docs.has("pricing-card")).toBe(true);

    const listed = await fake.store.list();
    expect(listed).toEqual([
      {
        id: "pricing-card",
        title: "Pricing card",
        description: "Plans",
        tags: ["marketing", "card"],
        file: "previews/pricing-card.tsx",
        updatedAt: created.updatedAt,
        version: 1,
        saved: false,
      },
    ]);
    expect(await fake.store.get("pricing-card")).toEqual(created);
  });

  test("creates unique ids, explicit ids, and templates", async () => {
    const fake = fakeCollection();
    const first = await fake.store.create({
      title: "Pricing Card",
      tags: "a,b",
    });
    const second = await fake.store.create({ title: "Pricing Card" });
    expect(first.id).toBe("pricing-card");
    expect(first.source).toContain('title: "Pricing Card"');
    expect(second.id).toBe("pricing-card-2");

    const explicit = await fake.store.create({
      id: "hero",
      title: "Hero Banner",
      description: "Top of page",
      tags: ["landing"],
    });
    expect(explicit.id).toBe("hero");
    expect(explicit.source).toContain('description: "Top of page"');

    await expect(
      fake.store.create({ id: "hero", title: "Again" }),
    ).rejects.toThrow("Preview already exists: hero");
    await expect(fake.store.create({ title: "" })).rejects.toThrow(
      "Title is required",
    );
    await expect(
      fake.store.create({ source: "export default () => <div />;" }),
    ).rejects.toThrow("Title is required");
    await expect(
      fake.store.create({ id: "Bad_ID", title: "Bad" }),
    ).rejects.toThrow("Invalid preview id");
  });

  test("updates source, metadata, title in source, and clears description", async () => {
    const fake = fakeCollection();
    const created = await fake.store.create({ source: SOURCE });
    const nextSource = SOURCE.replace("Pricing</div>", "Plans</div>").replace(
      '"Pricing card"',
      '"Pricing v2"',
    );
    const updated = await fake.store.update(created.id, {
      source: nextSource,
      tags: ["billing"],
      description: "New description",
    });
    expect(updated.title).toBe("Pricing v2");
    expect(updated.tags).toEqual(["billing"]);
    expect(updated.description).toBe("New description");
    expect(updated.createdAt).toBe(created.createdAt);

    const renamed = await fake.store.update(created.id, {
      title: "Renamed Card",
    });
    expect(renamed.title).toBe("Renamed Card");
    expect(renamed.source).toContain('title: "Renamed Card"');

    const cleared = await fake.store.update(created.id, { description: "" });
    expect(cleared.description).toBeUndefined();
    expect("description" in (fake.docs.get(created.id) as PreviewDoc)).toBe(
      false,
    );

    await expect(
      fake.store.update("missing", { title: "Nope" }),
    ).rejects.toThrow("Preview not found");
  });

  test("deletes records and retries a duplicate insert", async () => {
    const fake = fakeCollection({ duplicateOnce: true });
    const created = await fake.store.create({ title: "Race Card" });
    expect(created.id).toBe("race-card");
    expect(fake.insertCalls()).toBe(2);

    const removed = await fake.store.remove(created.id);
    expect(removed.id).toBe(created.id);
    expect(await fake.store.list()).toEqual([]);
    await expect(fake.store.remove(created.id)).rejects.toThrow(
      "Preview not found",
    );
  });

  test("maps driver failures to LabError", async () => {
    const collection: PreviewCollection = {
      find: () => ({
        toArray: async () => {
          throw new Error("connection refused");
        },
      }),
      findOne: async () => null,
      insertOne: async () => ({ acknowledged: true }),
      replaceOne: async () => ({ matchedCount: 0 }),
      findOneAndDelete: async () => null,
    };
    const store = createMongoStore({
      uri: "mongodb://unused",
      collection,
    });
    const error = await store.list().catch((cause: unknown) => cause);
    expect(error).toBeInstanceOf(LabError);
    expect((error as LabError).status).toBe(502);
    expect((error as LabError).message).toContain("connection refused");
  });

  test("stores revisions, restores old versions, saves, and prunes expired unsaved docs", async () => {
    const fake = fakeCollection();
    const created = await fake.store.create({
      id: "hero",
      title: "Hero",
      source: "export default () => <h1>v1</h1>;",
      message: "Initial",
    });
    expect(created.version).toBe(1);
    expect(created.saved).toBe(false);

    const updated = await fake.store.update("hero", {
      source: "export default () => <h1>v2</h1>;",
      message: "Second",
    });
    expect(updated.version).toBe(2);

    const revisions = await fake.store.listRevisions("hero");
    expect(revisions.map((r) => r.version)).toEqual([2, 1]);
    expect(revisions[0]?.message).toBe("Second");

    const restored = await fake.store.restoreRevision("hero", "HEAD~1");
    expect(restored.version).toBe(3);
    expect(restored.source).toContain("v1");

    const saved = await fake.store.setSaved("hero", true);
    expect(saved.saved).toBe(true);
    expect(saved.savedAt).toBeTruthy();

    await fake.store.create({ id: "stale", title: "Stale" });
    const staleDoc = fake.docs.get("stale");
    if (staleDoc) {
      staleDoc.updatedAt = "2025-01-01T00:00:00.000Z";
    }
    const heroDoc = fake.docs.get("hero");
    if (heroDoc) {
      heroDoc.updatedAt = "2025-01-01T00:00:00.000Z";
    }

    const pruned = await fake.store.prune({
      olderThanDays: 30,
      now: new Date("2026-12-27T00:00:00.000Z"),
    });
    expect(pruned.deleted.map((item) => item.id)).toEqual(["stale"]);
    expect(fake.docs.has("stale")).toBe(false);
    expect(fake.docs.has("hero")).toBe(true);
  });

  test("rejects conflicting revision writes with 409 instead of swallowing them", async () => {
    const previewDocs = new Map<string, PreviewDoc>();
    const collection: PreviewCollection = {
      find: () => ({
        toArray: async () =>
          [...previewDocs.values()].map((doc) => ({ ...doc })),
      }),
      findOne: async ({ _id }) => {
        const doc = previewDocs.get(_id);
        return doc ? { ...doc } : null;
      },
      insertOne: async (doc) => {
        previewDocs.set(doc._id, { ...doc });
        return { acknowledged: true };
      },
      replaceOne: async ({ _id }, doc) => {
        if (!previewDocs.has(_id)) {
          return { matchedCount: 0 };
        }
        previewDocs.set(_id, { ...doc });
        return { matchedCount: 1 };
      },
      findOneAndDelete: async ({ _id }) => {
        const doc = previewDocs.get(_id);
        if (!doc) {
          return null;
        }
        previewDocs.delete(_id);
        return { ...doc };
      },
    };
    const revDocs = new Map<string, RevisionDoc>();
    const revisionsCollection: RevisionCollection = {
      find: (filter) => ({
        toArray: async () =>
          [...revDocs.values()].filter((doc) =>
            Object.entries(filter).every(
              ([k, v]) => doc[k as keyof RevisionDoc] === v,
            ),
          ),
      }),
      insertOne: async (doc) => {
        if (doc.version === 2) {
          throw Object.assign(new Error("duplicate revision"), { code: 11000 });
        }
        revDocs.set(doc._id, { ...doc });
        return { acknowledged: true };
      },
      deleteMany: async () => ({ deletedCount: 0 }),
    };
    const store = createMongoStore({
      uri: "mongodb://unused",
      collection,
      revisionsCollection,
    });
    await store.create({
      id: "race",
      title: "Race",
      source: "export default () => <div>v1</div>;",
    });
    const error = await store
      .update("race", { source: "export default () => <div>v2</div>;" })
      .catch((cause: unknown) => cause);
    expect(error).toBeInstanceOf(LabError);
    expect((error as LabError).status).toBe(409);
    expect((await store.get("race")).source).toContain("v1");
  });
});
