import { MongoClient } from "mongodb";
import {
  LabError,
  type PreviewRecord,
  toSummary,
  validateId,
} from "../src/lab/core.js";
import {
  baseIdForTitle,
  conflictId,
  finalizeCreate,
  type PreviewStore,
  prepareCreate,
  updateRecordFor,
} from "./store-records.js";

export type PreviewDoc = PreviewRecord & { _id: string };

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

export type MongoStoreConfig = {
  uri: string;
  dbName?: string;
  collectionName?: string;
  collection?: PreviewCollection;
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

function stripDoc(doc: PreviewDoc): PreviewRecord {
  const { _id: _ignored, ...record } = doc;
  return record;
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
  const collection =
    config.collection ?? defaultCollection(config.uri, dbName, collectionName);

  async function insertDoc(doc: PreviewDoc): Promise<PreviewRecord> {
    await collection.insertOne(doc);
    return stripDoc(doc);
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

    async get(id) {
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
    },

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
          return await insertDoc({ ...record, _id: id });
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

    async update(id, input) {
      validateId(id);
      try {
        const doc = await collection.findOne({ _id: id });
        if (!doc) {
          throw new LabError(`Preview not found: ${id}`, 404);
        }
        const record = updateRecordFor(
          stripDoc(doc),
          input,
          new Date().toISOString(),
        );
        const result = await collection.replaceOne(
          { _id: id },
          { ...record, _id: id },
        );
        if (result.matchedCount === 0) {
          throw new LabError(`Preview not found: ${id}`, 404);
        }
        return record;
      } catch (error) {
        throw storeError(error);
      }
    },

    async remove(id) {
      validateId(id);
      try {
        const doc = await collection.findOneAndDelete({ _id: id });
        if (!doc) {
          throw new LabError(`Preview not found: ${id}`, 404);
        }
        return toSummary(stripDoc(doc));
      } catch (error) {
        throw storeError(error);
      }
    },
  };
}
