import { MongoClient } from "mongodb";
import {
  LabError,
  normalizeMessage,
  type PreviewRecord,
  type PreviewRevision,
  resolveRevisionRef,
  toRevisionSummary,
  toSummary,
  validateId,
} from "../src/lab/core.js";
import {
  applySavedFlag,
  baseIdForTitle,
  buildRevision,
  capRevisions,
  conflictId,
  finalizeCreate,
  type PreviewStore,
  planPrune,
  prepareCreate,
  updateRecordWithRevision,
  withBaselineRevision,
} from "./store-records.js";

export type PreviewDoc = PreviewRecord & { _id: string };
export type RevisionDoc = PreviewRevision & { _id: string };

export type PreviewCollection = {
  find(filter: Record<string, unknown>): { toArray(): Promise<PreviewDoc[]> };
  findOne(filter: { _id: string }): Promise<PreviewDoc | null>;
  insertOne(doc: PreviewDoc): Promise<{ acknowledged: boolean }>;
  replaceOne(
    filter: { _id: string },
    doc: PreviewDoc,
  ): Promise<{ matchedCount: number }>;
  findOneAndDelete(filter: { _id: string }): Promise<PreviewDoc | null>;
};

export type RevisionCollection = {
  find(filter: Record<string, unknown>): { toArray(): Promise<RevisionDoc[]> };
  insertOne(doc: RevisionDoc): Promise<{ acknowledged: boolean }>;
  deleteMany(
    filter: Record<string, unknown>,
  ): Promise<{ deletedCount: number }>;
};

export type MongoStoreConfig = {
  uri: string;
  dbName?: string;
  collectionName?: string;
  revisionsCollectionName?: string;
  collection?: PreviewCollection;
  revisionsCollection?: RevisionCollection;
};

let cachedClient: { uri: string; client: MongoClient } | undefined;

function defaultCollection(
  uri: string,
  dbName: string,
  collectionName: string,
): PreviewCollection {
  if (!cachedClient || cachedClient.uri !== uri) {
    cachedClient = {
      uri,
      client: new MongoClient(uri, {
        appName: "ui-lab",
        maxIdleTimeMS: 5000,
      }),
    };
  }
  return cachedClient.client
    .db(dbName)
    .collection<PreviewRecord>(collectionName) as unknown as PreviewCollection;
}

function defaultRevisionCollection(
  uri: string,
  dbName: string,
  collectionName: string,
): RevisionCollection {
  if (!cachedClient || cachedClient.uri !== uri) {
    cachedClient = {
      uri,
      client: new MongoClient(uri, {
        appName: "ui-lab",
        maxIdleTimeMS: 5000,
      }),
    };
  }
  return cachedClient.client
    .db(dbName)
    .collection<RevisionDoc>(collectionName) as unknown as RevisionCollection;
}

function memoryRevisionCollection(): RevisionCollection {
  const docs = new Map<string, RevisionDoc>();
  return {
    find: (filter) => ({
      toArray: async () =>
        [...docs.values()]
          .filter((doc) =>
            Object.entries(filter).every(
              ([key, value]) => doc[key as keyof RevisionDoc] === value,
            ),
          )
          .map((doc) => ({ ...doc })),
    }),
    insertOne: async (doc) => {
      if (docs.has(doc._id)) {
        throw Object.assign(new Error("duplicate"), { code: 11000 });
      }
      docs.set(doc._id, { ...doc });
      return { acknowledged: true };
    },
    deleteMany: async (filter) => {
      let deletedCount = 0;
      for (const [id, doc] of docs.entries()) {
        const match = Object.entries(filter).every(
          ([key, value]) => doc[key as keyof RevisionDoc] === value,
        );
        if (match) {
          docs.delete(id);
          deletedCount += 1;
        }
      }
      return { deletedCount };
    },
  };
}

function stripDoc(doc: PreviewDoc): PreviewRecord {
  const { _id: _ignored, ...record } = doc;
  return record;
}

function stripRevisionDoc(doc: RevisionDoc): PreviewRevision {
  const { _id: _ignored, ...revision } = doc;
  return revision;
}

function revisionDocId(previewId: string, version: number): string {
  return `${previewId}@${version}`;
}

function isDuplicateKeyError(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    (error as { code?: unknown }).code === 11000
  );
}

function storeError(error: unknown): LabError {
  if (error instanceof LabError) {
    return error;
  }
  const message = error instanceof Error ? error.message : "Unexpected error";
  return new LabError(`Preview store request failed: ${message}`, 502);
}

export function createMongoStore(config: MongoStoreConfig): PreviewStore {
  const dbName = config.dbName ?? "ui-lab";
  const collectionName = config.collectionName ?? "previews";
  const revisionsCollectionName =
    config.revisionsCollectionName ?? "preview_revisions";
  const collection =
    config.collection ?? defaultCollection(config.uri, dbName, collectionName);
  const revisionsCollection =
    config.revisionsCollection ??
    (config.collection
      ? memoryRevisionCollection()
      : defaultRevisionCollection(config.uri, dbName, revisionsCollectionName));

  async function insertDoc(doc: PreviewDoc): Promise<PreviewRecord> {
    await collection.insertOne(doc);
    return stripDoc(doc);
  }

  async function loadRevisionsFor(
    record: PreviewRecord,
  ): Promise<PreviewRevision[]> {
    const docs = await revisionsCollection
      .find({ previewId: record.id })
      .toArray();
    const revisions = docs
      .map(stripRevisionDoc)
      .sort((a, b) => a.version - b.version);
    return withBaselineRevision(record, revisions);
  }

  async function saveRevision(
    revision: PreviewRevision,
    options: { ignoreExisting?: boolean } = {},
  ): Promise<void> {
    const doc: RevisionDoc = {
      ...revision,
      _id: revisionDocId(revision.previewId, revision.version),
    };
    try {
      await revisionsCollection.insertOne(doc);
    } catch (error) {
      if (options.ignoreExisting && isDuplicateKeyError(error)) {
        return;
      }
      throw error;
    }
    const existing = await revisionsCollection
      .find({ previewId: revision.previewId })
      .toArray();
    const parsed = existing
      .map(stripRevisionDoc)
      .sort((a, b) => a.version - b.version);
    const keep = new Set(capRevisions(parsed).map((item) => item.version));
    for (const item of parsed) {
      if (!keep.has(item.version)) {
        await revisionsCollection.deleteMany({
          _id: revisionDocId(item.previewId, item.version),
        });
      }
    }
  }

  async function get(id: string): Promise<PreviewRecord> {
    validateId(id);
    try {
      const doc = await collection.findOne({ _id: id });
      if (!doc) {
        throw new LabError(`Preview not found: ${id}`, 404);
      }
      return stripDoc(doc);
    } catch (error) {
      throw storeError(error);
    }
  }

  async function update(
    id: string,
    input: Parameters<PreviewStore["update"]>[1],
  ): Promise<PreviewRecord> {
    validateId(id);
    for (let attempt = 0; attempt < 5; attempt += 1) {
      try {
        const doc = await collection.findOne({ _id: id });
        if (!doc) {
          throw new LabError(`Preview not found: ${id}`, 404);
        }
        const existing = stripDoc(doc);
        const { record, revision } = updateRecordWithRevision(
          existing,
          input,
          new Date().toISOString(),
        );
        if (revision) {
          const storedRevs = await revisionsCollection
            .find({ previewId: id })
            .toArray();
          if (storedRevs.length === 0) {
            await saveRevision(
              buildRevision(existing, existing.version ?? 1, {
                message: "Initial version",
                createdAt: existing.updatedAt || existing.createdAt,
                authorId: existing.ownerId,
              }),
              { ignoreExisting: true },
            );
          }
          await saveRevision(revision);
        }
        const result = await collection.replaceOne(
          { _id: id },
          { ...record, _id: id },
        );
        if (result.matchedCount === 0) {
          throw new LabError(`Preview not found: ${id}`, 404);
        }
        return record;
      } catch (error) {
        if (isDuplicateKeyError(error)) {
          continue;
        }
        throw storeError(error);
      }
    }
    throw new LabError("Preview was updated concurrently; try again", 409);
  }

  return {
    async list() {
      try {
        const docs = await collection.find({}).toArray();
        return docs
          .map((doc) => toSummary(stripDoc(doc)))
          .sort((a, b) => a.title.localeCompare(b.title));
      } catch (error) {
        throw storeError(error);
      }
    },

    get,

    async create(input) {
      const prepared = prepareCreate(input);
      const now = new Date().toISOString();
      const base = baseIdForTitle(prepared.title);

      for (let attempt = 0; attempt < 5; attempt += 1) {
        let id: string;
        if (prepared.explicitId) {
          const existing = await collection
            .findOne({ _id: prepared.explicitId })
            .catch((error: unknown) => {
              throw storeError(error);
            });
          if (existing) {
            throw new LabError(
              `Preview already exists: ${prepared.explicitId}`,
              409,
            );
          }
          id = prepared.explicitId;
        } else {
          const docs = await collection
            .find({})
            .toArray()
            .catch((error: unknown) => {
              throw storeError(error);
            });
          id = conflictId(
            docs.map((doc) => doc._id),
            base,
          );
        }
        const record = finalizeCreate(prepared, id, now);
        try {
          const created = await insertDoc({ ...record, _id: id });
          await saveRevision(
            buildRevision(created, created.version ?? 1, {
              message: prepared.message ?? "Initial version",
              authorId: created.ownerId,
              createdAt: now,
            }),
          );
          return created;
        } catch (error) {
          if (isDuplicateKeyError(error)) {
            if (prepared.explicitId) {
              throw new LabError(`Preview already exists: ${id}`, 409);
            }
            continue;
          }
          throw storeError(error);
        }
      }
      throw new LabError("Preview store was busy; try again", 409);
    },

    update,

    async remove(id) {
      validateId(id);
      try {
        const doc = await collection.findOneAndDelete({ _id: id });
        if (!doc) {
          throw new LabError(`Preview not found: ${id}`, 404);
        }
        await revisionsCollection.deleteMany({ previewId: id });
        return toSummary(stripDoc(doc));
      } catch (error) {
        throw storeError(error);
      }
    },

    async listRevisions(id) {
      const record = await get(id);
      try {
        const revisions = await loadRevisionsFor(record);
        return [...revisions]
          .sort((a, b) => b.version - a.version)
          .map(toRevisionSummary);
      } catch (error) {
        throw storeError(error);
      }
    },

    async getRevision(id, ref) {
      const record = await get(id);
      try {
        const revisions = await loadRevisionsFor(record);
        return resolveRevisionRef(ref, revisions, record.version ?? 1);
      } catch (error) {
        throw storeError(error);
      }
    },

    async restoreRevision(id, ref, options) {
      const record = await get(id);
      const revisions = await loadRevisionsFor(record).catch(
        (error: unknown) => {
          throw storeError(error);
        },
      );
      const target = resolveRevisionRef(ref, revisions, record.version ?? 1);
      const message =
        normalizeMessage(options?.message) ?? `Restore v${target.version}`;
      return update(id, {
        title: target.title,
        description: target.description ?? "",
        tags: target.tags,
        source: target.source,
        message,
        ownerId: options?.ownerId,
      });
    },

    async setSaved(id, saved) {
      const existing = await get(id);
      const next = applySavedFlag(existing, saved, new Date().toISOString());
      try {
        const result = await collection.replaceOne(
          { _id: id },
          { ...next, _id: id },
        );
        if (result.matchedCount === 0) {
          throw new LabError(`Preview not found: ${id}`, 404);
        }
        return next;
      } catch (error) {
        throw storeError(error);
      }
    },

    async prune(options) {
      try {
        const docs = await collection.find({}).toArray();
        const plan = planPrune(docs.map(stripDoc), options);
        if (!plan.dryRun) {
          for (const target of plan.targets) {
            await collection.findOneAndDelete({ _id: target.id });
            await revisionsCollection.deleteMany({ previewId: target.id });
          }
        }
        return {
          cutoff: plan.cutoff,
          olderThanDays: plan.olderThanDays,
          dryRun: plan.dryRun,
          deleted: plan.targets.map(toSummary),
        };
      } catch (error) {
        throw storeError(error);
      }
    },
  };
}
