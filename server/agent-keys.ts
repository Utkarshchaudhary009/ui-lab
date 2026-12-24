import { type ClerkClient, createClerkClient } from "@clerk/backend";
import { MongoClient } from "mongodb";
import { LabError } from "../src/lab/core.js";
import type {
  Authenticate,
  AuthenticateForResource,
  AuthUser,
} from "./auth.js";

export type AgentKeyPublic = {
  id: string;
  name: string;
  createdAt: string;
};

export type AgentKeyRecord = AgentKeyPublic & {
  userId: string;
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

export type AgentKeyMachines = {
  create(name: string): Promise<{ id: string; secretKey?: string }>;
  remove(id: string): Promise<void>;
  createToken(
    machineId: string,
    secretKey: string,
    claims: Record<string, unknown>,
  ): Promise<string>;
};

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

function isNotFound(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "status" in error &&
    (error as { status?: unknown }).status === 404
  );
}

export function createAgentKeyService(options: {
  store: AgentKeyStore;
  machines: AgentKeyMachines;
  now?: () => Date;
}): AgentKeyService {
  const now = options.now ?? (() => new Date());
  return {
    async list(userId) {
      const records = await options.store.list(userId);
      return records.map(publicKey);
    },
    async create(userId, nameInput) {
      const name = normalizeKeyName(nameInput);
      const machine = await options.machines.create(`ui-lab:${userId}:${name}`);
      if (!machine.secretKey) {
        throw new LabError("Could not create an agent key", 502);
      }
      let token: string;
      try {
        token = await options.machines.createToken(
          machine.id,
          machine.secretKey,
          {
            userId,
            app: "ui-lab",
          },
        );
      } catch (error) {
        await options.machines.remove(machine.id).catch(() => undefined);
        throw error;
      }
      const record: AgentKeyRecord = {
        id: machine.id,
        userId,
        name,
        createdAt: now().toISOString(),
      };
      try {
        await options.store.create(record);
      } catch (error) {
        await options.machines.remove(machine.id).catch(() => undefined);
        throw error;
      }
      return { key: publicKey(record), token };
    },
    async revoke(userId, id) {
      const record = await options.store.get(id);
      if (!record || record.userId !== userId) {
        throw new LabError("Agent key not found", 404);
      }
      try {
        await options.machines.remove(record.id);
      } catch (error) {
        if (!isNotFound(error)) {
          throw error;
        }
      }
      await options.store.remove(record.id);
      return publicKey(record);
    },
  };
}

async function activeUser(
  user: AuthUser | null,
  store: AgentKeyStore,
): Promise<AuthUser | null> {
  if (!user) {
    return null;
  }
  if (user.tokenType !== "m2m_token") {
    return user;
  }
  if (!user.machineId) {
    return null;
  }
  const record = await store.get(user.machineId);
  if (!record || record.userId !== user.userId) {
    return null;
  }
  return user;
}

export function allowlistedAuthenticate(
  authenticate: Authenticate,
  store: AgentKeyStore,
): Authenticate {
  return async (authorization) =>
    activeUser(await authenticate(authorization), store);
}

export function allowlistedAuthenticateForResource(
  authenticateForResource: AuthenticateForResource,
  store: AgentKeyStore,
): AuthenticateForResource {
  return async (authorization, resourceUrl) =>
    activeUser(
      await authenticateForResource(authorization, resourceUrl),
      store,
    );
}

export function createClerkAgentKeyMachines(
  clerk: ClerkClient,
  publishableKey?: string,
): AgentKeyMachines {
  return {
    async create(name) {
      const machine = await clerk.machines.create({
        name,
        defaultTokenTtl: 60 * 60 * 24 * 365,
      });
      return { id: machine.id, secretKey: machine.secretKey };
    },
    async remove(id) {
      await clerk.machines.delete(id);
    },
    async createToken(machineId, secretKey, claims) {
      const machineClerk = createClerkClient({
        secretKey,
        publishableKey,
      });
      const token = await machineClerk.m2m.createToken({
        machineSecretKey: secretKey,
        tokenFormat: "opaque",
        secondsUntilExpiration: null,
        claims,
      });
      if (!token.token) {
        throw new LabError(
          `Could not mint token for machine ${machineId}`,
          502,
        );
      }
      return token.token;
    },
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
