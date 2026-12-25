import {
  createHash,
  createHmac,
  randomBytes,
  timingSafeEqual,
} from "node:crypto";
import { MongoClient } from "mongodb";
import { LabError } from "../src/lab/core.js";
import { type Authenticate, type AuthUser, bearerToken } from "./auth.js";

const TOKEN_PREFIX = "uilab_";
const HASH_PREFIX = "hmac-sha256:";
const MIN_HASH_SECRET_LENGTH = 16;

export type AgentKeyPublic = {
  id: string;
  name: string;
  createdAt: string;
};

export type AgentKeyRecord = AgentKeyPublic & {
  userId: string;
  hash: string;
};

export type AgentKeyStore = {
  list(userId: string): Promise<AgentKeyRecord[]>;
  get(id: string): Promise<AgentKeyRecord | null>;
  create(record: AgentKeyRecord): Promise<void>;
  remove(id: string): Promise<void>;
};

export type AgentKeyDoc = AgentKeyRecord & { _id: string };

export type AgentKeyCollection = {
  find(filter: Record<string, unknown>): {
    toArray(): Promise<AgentKeyDoc[]>;
  };
  findOne(filter: { _id: string }): Promise<AgentKeyDoc | null>;
  insertOne(doc: AgentKeyDoc): Promise<unknown>;
  deleteOne(filter: { _id: string }): Promise<{ deletedCount?: number }>;
};

let cachedClient: { uri: string; client: MongoClient } | undefined;

export function createMongoAgentKeyStore(config: {
  uri: string;
  dbName?: string;
  collectionName?: string;
  collection?: AgentKeyCollection;
}): AgentKeyStore {
  const dbName = config.dbName ?? "ui-lab";
  const collectionName = config.collectionName ?? "agent_keys";
  let collection = config.collection;
  if (!collection) {
    if (!cachedClient || cachedClient.uri !== config.uri) {
      cachedClient = {
        uri: config.uri,
        client: new MongoClient(config.uri, {
          appName: "ui-lab",
          maxIdleTimeMS: 5000,
        }),
      };
    }
    collection = cachedClient.client
      .db(dbName)
      .collection<AgentKeyRecord>(
        collectionName,
      ) as unknown as AgentKeyCollection;
  }
  const activeCollection = collection;
  return {
    async list(userId) {
      try {
        const docs = await activeCollection.find({ userId }).toArray();
        return docs
          .map(({ _id: _ignored, ...record }) => record)
          .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
      } catch (error) {
        throw storeError(error);
      }
    },
    async get(id) {
      try {
        const doc = await activeCollection.findOne({ _id: id });
        if (!doc) {
          return null;
        }
        const { _id: _ignored, ...record } = doc;
        return record;
      } catch (error) {
        throw storeError(error);
      }
    },
    async create(record) {
      try {
        await activeCollection.insertOne({ ...record, _id: record.id });
      } catch (error) {
        throw storeError(error);
      }
    },
    async remove(id) {
      try {
        await activeCollection.deleteOne({ _id: id });
      } catch (error) {
        throw storeError(error);
      }
    },
  };
}

export function createMemoryAgentKeyStore(): AgentKeyStore {
  const records = new Map<string, AgentKeyRecord>();
  return {
    async list(userId) {
      return [...records.values()]
        .filter((record) => record.userId === userId)
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    },
    async get(id) {
      return records.get(id) ?? null;
    },
    async create(record) {
      records.set(record.id, record);
    },
    async remove(id) {
      records.delete(id);
    },
  };
}

function storeError(error: unknown): LabError {
  if (error instanceof LabError) {
    return error;
  }
  const message = error instanceof Error ? error.message : "Unexpected error";
  return new LabError(`Agent key store request failed: ${message}`, 502);
}

export type AgentKeyService = {
  list(userId: string): Promise<AgentKeyPublic[]>;
  create(
    userId: string,
    name: unknown,
  ): Promise<{ key: AgentKeyPublic; token: string }>;
  revoke(userId: string, id: string): Promise<AgentKeyPublic>;
};

function publicKey(record: AgentKeyRecord): AgentKeyPublic {
  return { id: record.id, name: record.name, createdAt: record.createdAt };
}

function normalizeKeyName(input: unknown): string {
  if (input === undefined || input === null || input === "") {
    return "Agent key";
  }
  if (typeof input !== "string") {
    throw new LabError("Key name must be a string", 400);
  }
  const name = input.replace(/\s+/g, " ").trim();
  if (!name) {
    return "Agent key";
  }
  if (name.length > 60) {
    throw new LabError("Key name must be 60 characters or fewer", 400);
  }
  return name;
}

function requireHashSecret(value: string | undefined): string {
  const secret = value?.trim();
  if (!secret || secret.length < MIN_HASH_SECRET_LENGTH) {
    throw new LabError(
      `LAB_KEY_HASH_SECRET must be configured with at least ${MIN_HASH_SECRET_LENGTH} characters`,
      500,
    );
  }
  return secret;
}

function hmacHash(secret: string, hashSecret: string): string {
  return createHmac("sha256", hashSecret).update(secret).digest("hex");
}

function legacyHash(secret: string): string {
  return createHash("sha256").update(secret).digest("hex");
}

function hashesMatch(expectedHex: string, actualHex: string): boolean {
  if (
    !/^[a-f0-9]{64}$/.test(expectedHex) ||
    !/^[a-f0-9]{64}$/.test(actualHex)
  ) {
    return false;
  }
  const expected = Buffer.from(expectedHex, "hex");
  const actual = Buffer.from(actualHex, "hex");
  return expected.length === actual.length && timingSafeEqual(expected, actual);
}

function secretMatches(
  secret: string,
  storedHash: string,
  hashSecret: string,
): boolean {
  if (typeof storedHash !== "string") {
    return false;
  }
  if (storedHash.startsWith(HASH_PREFIX)) {
    return hashesMatch(
      storedHash.slice(HASH_PREFIX.length),
      hmacHash(secret, hashSecret),
    );
  }
  if (/^[a-f0-9]{64}$/.test(storedHash)) {
    return hashesMatch(storedHash, legacyHash(secret));
  }
  return false;
}

function parseToken(token: string): { id: string; secret: string } | null {
  if (!token.startsWith(TOKEN_PREFIX)) {
    return null;
  }
  const rest = token.slice(TOKEN_PREFIX.length);
  const separator = rest.indexOf("_");
  if (separator <= 0) {
    return null;
  }
  const id = rest.slice(0, separator);
  const secret = rest.slice(separator + 1);
  if (!/^[a-f0-9]{16}$/.test(id) || !/^[A-Za-z0-9_-]{20,}$/.test(secret)) {
    return null;
  }
  return { id, secret };
}

export function createAgentKeyService(options: {
  store: AgentKeyStore;
  hashSecret?: string;
  now?: () => Date;
}): AgentKeyService {
  const now = options.now ?? (() => new Date());
  const hashKey = requireHashSecret(options.hashSecret);
  return {
    async list(userId) {
      const records = await options.store.list(userId);
      return records.map(publicKey);
    },
    async create(userId, nameInput) {
      const name = normalizeKeyName(nameInput);
      const id = randomBytes(8).toString("hex");
      const secret = randomBytes(32).toString("base64url");
      const record: AgentKeyRecord = {
        id,
        userId,
        name,
        hash: `${HASH_PREFIX}${hmacHash(secret, hashKey)}`,
        createdAt: now().toISOString(),
      };
      await options.store.create(record);
      return {
        key: publicKey(record),
        token: `${TOKEN_PREFIX}${id}_${secret}`,
      };
    },
    async revoke(userId, id) {
      const record = await options.store.get(id);
      if (!record || record.userId !== userId) {
        throw new LabError("Agent key not found", 404);
      }
      await options.store.remove(record.id);
      return publicKey(record);
    },
  };
}

export function createAgentKeyAuthenticate(
  store: AgentKeyStore,
  hashSecret?: string,
): Authenticate {
  const hashKey = requireHashSecret(hashSecret);
  return async (authorization) => {
    const token = bearerToken(authorization);
    if (!token) {
      return null;
    }
    const parsed = parseToken(token);
    if (!parsed) {
      return null;
    }
    const record = await store.get(parsed.id);
    if (!record || !secretMatches(parsed.secret, record.hash, hashKey)) {
      return null;
    }
    const user: AuthUser = { userId: record.userId, tokenType: "agent_key" };
    return user;
  };
}

export type AgentKeysApiDeps = {
  authenticate: Authenticate;
  service: AgentKeyService;
  origin: string;
};

export type AgentKeysApiResponse = {
  status: number;
  body: unknown;
};

function requireSessionUser(user: AuthUser | null): AuthUser {
  if (!user) {
    throw new LabError("Sign in required", 401);
  }
  if (user.tokenType !== "session_token") {
    throw new LabError("Manage agent keys from the signed-in browser", 403);
  }
  return user;
}

export async function handleAgentKeysApi(
  method: string,
  url: URL,
  body: unknown,
  authorization: string | undefined,
  deps: AgentKeysApiDeps,
): Promise<AgentKeysApiResponse> {
  const pathname = url.pathname.replace(/\/+$/, "") || "/";
  try {
    const user = requireSessionUser(await deps.authenticate(authorization));

    if (pathname === "/api/lab/keys") {
      if (method === "GET") {
        return {
          status: 200,
          body: { keys: await deps.service.list(user.userId) },
        };
      }
      if (method === "POST") {
        if (
          body !== undefined &&
          body !== null &&
          (typeof body !== "object" || Array.isArray(body))
        ) {
          throw new LabError("Request body must be a JSON object", 400);
        }
        const name = (body as { name?: unknown } | undefined)?.name;
        const created = await deps.service.create(user.userId, name);
        return { status: 201, body: created };
      }
      throw new LabError("Method not allowed", 405);
    }

    const match = pathname.match(/^\/api\/lab\/keys\/([^/]+)$/);
    if (!match?.[1]) {
      throw new LabError("Not found", 404);
    }
    let id: string;
    try {
      id = decodeURIComponent(match[1]);
    } catch {
      throw new LabError("Invalid key id", 400);
    }
    if (method === "DELETE") {
      const revoked = await deps.service.revoke(user.userId, id);
      return { status: 200, body: { key: revoked } };
    }
    throw new LabError("Method not allowed", 405);
  } catch (error) {
    if (error instanceof LabError) {
      return { status: error.status, body: { error: error.message } };
    }
    const message = error instanceof Error ? error.message : "Unexpected error";
    return { status: 500, body: { error: message } };
  }
}
