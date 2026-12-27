import { createHash, randomBytes } from "node:crypto";
import { GridFSBucket, MongoClient } from "mongodb";
import {
  type AssetStorageBackend,
  LabError,
  MAX_ASSET_BYTES,
  MAX_ASSETS_PER_PREVIEW,
  makeAssetId,
  normalizeAssetFilename,
  normalizeContentType,
  type PreviewAsset,
  validateAssetId,
  validateId,
} from "../src/lab/core.js";

export type AssetUploadInput = {
  previewId: string;
  filename: string;
  contentType?: string;
  data: Uint8Array;
  ownerId?: string;
};

export type AssetDownload = {
  asset: PreviewAsset;
  data: Uint8Array;
};

export type AssetStore = {
  backend: AssetStorageBackend;
  list(previewId: string): Promise<PreviewAsset[]>;
  get(previewId: string, assetId: string): Promise<AssetDownload>;
  upload(input: AssetUploadInput): Promise<PreviewAsset>;
  remove(previewId: string, assetId: string): Promise<PreviewAsset>;
  removeAllForPreview(previewId: string): Promise<number>;
};

export type MongoAssetStoreConfig = {
  uri: string;
  dbName?: string;
  bucketName?: string;
};

let cachedClient: { uri: string; client: MongoClient } | undefined;

function getMongoClient(uri: string): MongoClient {
  if (!cachedClient || cachedClient.uri !== uri) {
    cachedClient = {
      uri,
      client: new MongoClient(uri, {
        appName: "ui-lab",
        maxIdleTimeMS: 5000,
      }),
    };
  }
  return cachedClient.client;
}

function storeError(error: unknown): LabError {
  if (error instanceof LabError) {
    return error;
  }
  const message = error instanceof Error ? error.message : "Unexpected error";
  return new LabError(`Asset store request failed: ${message}`, 502);
}

export function prepareAssetUpload(input: AssetUploadInput): {
  previewId: string;
  id: string;
  filename: string;
  contentType: string;
  size: number;
  sha256: string;
  createdAt: string;
  ownerId?: string;
  data: Uint8Array;
} {
  const previewId = validateId(input.previewId);
  const filename = normalizeAssetFilename(input.filename);
  const contentType = normalizeContentType(input.contentType, filename);
  const data = input.data;
  if (data.byteLength === 0) {
    throw new LabError("Uploaded file is empty", 400);
  }
  if (data.byteLength > MAX_ASSET_BYTES) {
    throw new LabError(
      `File must be ${Math.floor(MAX_ASSET_BYTES / 1_000_000)} MB or smaller`,
      413,
    );
  }
  const sha256 = createHash("sha256").update(data).digest("hex");
  const id = makeAssetId(filename, randomBytes(4).toString("hex"));
  const prepared: {
    previewId: string;
    id: string;
    filename: string;
    contentType: string;
    size: number;
    sha256: string;
    createdAt: string;
    ownerId?: string;
    data: Uint8Array;
  } = {
    previewId,
    id,
    filename,
    contentType,
    size: data.byteLength,
    sha256,
    createdAt: new Date().toISOString(),
    data,
  };
  if (input.ownerId) {
    prepared.ownerId = input.ownerId;
  }
  return prepared;
}

function assertCapacity(existingCount: number): void {
  if (existingCount >= MAX_ASSETS_PER_PREVIEW) {
    throw new LabError(
      `A preview can have at most ${MAX_ASSETS_PER_PREVIEW} files`,
      400,
    );
  }
}

function sortAssets(assets: PreviewAsset[]): PreviewAsset[] {
  return [...assets].sort((a, b) => a.createdAt.localeCompare(b.createdAt));
}

function metaDocId(previewId: string, assetId: string): string {
  return `${previewId}/${assetId}`;
}

export function createMemoryAssetStore(): AssetStore {
  const records = new Map<string, { asset: PreviewAsset; data: Uint8Array }>();

  return {
    backend: "memory",

    async list(previewId) {
      validateId(previewId);
      const out: PreviewAsset[] = [];
      for (const entry of records.values()) {
        if (entry.asset.previewId === previewId) {
          out.push({ ...entry.asset });
        }
      }
      return sortAssets(out);
    },

    async get(previewId, assetId) {
      validateId(previewId);
      validateAssetId(assetId);
      const entry = records.get(metaDocId(previewId, assetId));
      if (!entry) {
        throw new LabError(`Asset not found: ${assetId}`, 404);
      }
      return {
        asset: { ...entry.asset },
        data: new Uint8Array(entry.data),
      };
    },

    async upload(input) {
      const prepared = prepareAssetUpload(input);
      let count = 0;
      for (const entry of records.values()) {
        if (entry.asset.previewId === prepared.previewId) {
          count += 1;
        }
      }
      assertCapacity(count);
      const storageKey = metaDocId(prepared.previewId, prepared.id);
      const asset: PreviewAsset = {
        id: prepared.id,
        previewId: prepared.previewId,
        filename: prepared.filename,
        contentType: prepared.contentType,
        size: prepared.size,
        sha256: prepared.sha256,
        storage: "memory",
        storageKey,
        createdAt: prepared.createdAt,
        ...(prepared.ownerId ? { ownerId: prepared.ownerId } : {}),
      };
      records.set(storageKey, {
        asset,
        data: new Uint8Array(prepared.data),
      });
      return { ...asset };
    },

    async remove(previewId, assetId) {
      validateId(previewId);
      validateAssetId(assetId);
      const key = metaDocId(previewId, assetId);
      const entry = records.get(key);
      if (!entry) {
        throw new LabError(`Asset not found: ${assetId}`, 404);
      }
      records.delete(key);
      return { ...entry.asset };
    },

    async removeAllForPreview(previewId) {
      validateId(previewId);
      let count = 0;
      for (const [key, entry] of records.entries()) {
        if (entry.asset.previewId === previewId) {
          records.delete(key);
          count += 1;
        }
      }
      return count;
    },
  };
}

type GridFsFileDoc = {
  _id: unknown;
  filename: string;
  length: number;
  uploadDate?: Date;
  metadata?: {
    previewId?: string;
    assetId?: string;
    filename?: string;
    contentType?: string;
    sha256?: string;
    createdAt?: string;
    ownerId?: string;
  };
};

function gridFsDocToAsset(doc: GridFsFileDoc): PreviewAsset | null {
  const meta = doc.metadata;
  if (!meta?.previewId || !meta.assetId || !meta.filename || !meta.sha256) {
    return null;
  }
  const asset: PreviewAsset = {
    id: meta.assetId,
    previewId: meta.previewId,
    filename: meta.filename,
    contentType: meta.contentType ?? "application/octet-stream",
    size: doc.length,
    sha256: meta.sha256,
    storage: "mongo",
    storageKey: String(doc._id),
    createdAt:
      meta.createdAt ??
      (doc.uploadDate
        ? doc.uploadDate.toISOString()
        : new Date().toISOString()),
  };
  if (meta.ownerId) {
    asset.ownerId = meta.ownerId;
  }
  return asset;
}

async function readStreamToBytes(
  stream: NodeJS.ReadableStream,
): Promise<Uint8Array> {
  const chunks: Buffer[] = [];
  for await (const chunk of stream) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  }
  return new Uint8Array(Buffer.concat(chunks));
}

export function createMongoAssetStore(
  config: MongoAssetStoreConfig,
): AssetStore {
  const dbName = config.dbName ?? "ui-lab";
  const bucketName = config.bucketName ?? "preview_assets";

  function bucket(): GridFSBucket {
    const db = getMongoClient(config.uri).db(dbName);
    return new GridFSBucket(db, { bucketName });
  }

  return {
    backend: "mongo",

    async list(previewId) {
      validateId(previewId);
      try {
        const docs = (await bucket()
          .find({ "metadata.previewId": previewId })
          .toArray()) as unknown as GridFsFileDoc[];
        const assets = docs
          .map(gridFsDocToAsset)
          .filter((item): item is PreviewAsset => item !== null);
        return sortAssets(assets);
      } catch (error) {
        throw storeError(error);
      }
    },

    async get(previewId, assetId) {
      validateId(previewId);
      validateAssetId(assetId);
      try {
        const grid = bucket();
        const docs = (await grid
          .find({
            "metadata.previewId": previewId,
            "metadata.assetId": assetId,
          })
          .toArray()) as unknown as GridFsFileDoc[];
        const doc = docs[0];
        const asset = doc ? gridFsDocToAsset(doc) : null;
        if (!doc || !asset) {
          throw new LabError(`Asset not found: ${assetId}`, 404);
        }
        const stream = grid.openDownloadStream(
          doc._id as Parameters<GridFSBucket["openDownloadStream"]>[0],
        );
        const data = await readStreamToBytes(stream);
        return { asset, data };
      } catch (error) {
        throw storeError(error);
      }
    },

    async upload(input) {
      const prepared = prepareAssetUpload(input);
      try {
        const grid = bucket();
        const existing = await grid
          .find({ "metadata.previewId": prepared.previewId })
          .toArray();
        assertCapacity(existing.length);
        const uploadStream = grid.openUploadStream(prepared.filename, {
          metadata: {
            previewId: prepared.previewId,
            assetId: prepared.id,
            filename: prepared.filename,
            contentType: prepared.contentType,
            sha256: prepared.sha256,
            createdAt: prepared.createdAt,
            ...(prepared.ownerId ? { ownerId: prepared.ownerId } : {}),
          },
        });
        await new Promise<void>((resolve, reject) => {
          uploadStream.once("error", reject);
          uploadStream.once("finish", () => resolve());
          uploadStream.end(Buffer.from(prepared.data));
        });
        const asset: PreviewAsset = {
          id: prepared.id,
          previewId: prepared.previewId,
          filename: prepared.filename,
          contentType: prepared.contentType,
          size: prepared.size,
          sha256: prepared.sha256,
          storage: "mongo",
          storageKey: String(uploadStream.id),
          createdAt: prepared.createdAt,
          ...(prepared.ownerId ? { ownerId: prepared.ownerId } : {}),
        };
        return asset;
      } catch (error) {
        throw storeError(error);
      }
    },

    async remove(previewId, assetId) {
      validateId(previewId);
      validateAssetId(assetId);
      try {
        const grid = bucket();
        const docs = (await grid
          .find({
            "metadata.previewId": previewId,
            "metadata.assetId": assetId,
          })
          .toArray()) as unknown as GridFsFileDoc[];
        const doc = docs[0];
        const asset = doc ? gridFsDocToAsset(doc) : null;
        if (!doc || !asset) {
          throw new LabError(`Asset not found: ${assetId}`, 404);
        }
        await grid.delete(doc._id as Parameters<GridFSBucket["delete"]>[0]);
        return asset;
      } catch (error) {
        throw storeError(error);
      }
    },

    async removeAllForPreview(previewId) {
      validateId(previewId);
      try {
        const grid = bucket();
        const docs = (await grid
          .find({ "metadata.previewId": previewId })
          .toArray()) as unknown as GridFsFileDoc[];
        for (const doc of docs) {
          await grid.delete(doc._id as Parameters<GridFSBucket["delete"]>[0]);
        }
        return docs.length;
      } catch (error) {
        throw storeError(error);
      }
    },
  };
}
