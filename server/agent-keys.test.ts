import { describe, expect, test } from "bun:test";
import { LabError } from "../src/lab/core";
import {
  type AgentKeyMachines,
  allowlistedAuthenticate,
  allowlistedAuthenticateForResource,
  createAgentKeyService,
  createMemoryAgentKeyStore,
  handleAgentKeysApi,
} from "./agent-keys";
import type { Authenticate, AuthUser } from "./auth";

function fakeMachines() {
  let counter = 0;
  const machines = new Map<
    string,
    {
      id: string;
      secretKey: string;
      name: string;
      claims?: Record<string, unknown>;
    }
  >();
  const api: AgentKeyMachines = {
    async create(name) {
      counter += 1;
      const id = `mch_${counter}`;
      const secretKey = `ak_${counter}`;
      machines.set(id, { id, secretKey, name });
      return { id, secretKey };
    },
    async remove(id) {
      machines.delete(id);
    },
    async createToken(machineId, secretKey, claims) {
      const machine = machines.get(machineId);
      if (!machine || machine.secretKey !== secretKey) {
        throw new LabError("Bad machine secret", 401);
      }
      machine.claims = claims;
      return `mt_${machineId}`;
    },
  };
  return { api, machines };
}

const USER_A = "user_alpha";
const USER_B = "user_beta";

describe("agent key service", () => {
  test("creates, lists, and revokes per-user machine tokens", async () => {
    const { api: machines, machines: machineMap } = fakeMachines();
    const service = createAgentKeyService({
      store: createMemoryAgentKeyStore(),
      machines,
      now: () => new Date("2026-12-24T12:00:00.000Z"),
    });

    const created = await service.create(USER_A, "  Cursor agent  ");
    expect(created).toEqual({
      key: {
        id: "mch_1",
        name: "Cursor agent",
        createdAt: "2026-12-24T12:00:00.000Z",
      },
      token: "mt_mch_1",
    });
    expect(machineMap.get("mch_1")).toEqual({
      id: "mch_1",
      secretKey: "ak_1",
      name: `ui-lab:${USER_A}:Cursor agent`,
      claims: { userId: USER_A, app: "ui-lab" },
    });

    expect(await service.list(USER_A)).toEqual([created.key]);
    expect(await service.list(USER_B)).toEqual([]);

    await expect(service.revoke(USER_B, "mch_1")).rejects.toMatchObject({
      message: "Agent key not found",
      status: 404,
    });
    expect(machineMap.has("mch_1")).toBe(true);

    expect(await service.revoke(USER_A, "mch_1")).toEqual(created.key);
    expect(machineMap.has("mch_1")).toBe(false);
    expect(await service.list(USER_A)).toEqual([]);

    const defaults = await service.create(USER_A, "");
    expect(defaults.key.name).toBe("Agent key");
    await expect(service.create(USER_A, "x".repeat(61))).rejects.toMatchObject({
      message: "Key name must be 60 characters or fewer",
      status: 400,
    });
  });

  test("cleans up the machine when minting or storing fails", async () => {
    const { api: machines, machines: machineMap } = fakeMachines();
    const service = createAgentKeyService({
      store: createMemoryAgentKeyStore(),
      machines: {
        ...machines,
        async createToken() {
          throw new LabError("mint failed", 502);
        },
      },
    });
    await expect(service.create(USER_A, "Broken")).rejects.toMatchObject({
      message: "mint failed",
      status: 502,
    });
    expect(machineMap.size).toBe(0);
  });

  test("treats an already-deleted machine as revoked", async () => {
    const { api: machines, machines: machineMap } = fakeMachines();
    const service = createAgentKeyService({
      store: createMemoryAgentKeyStore(),
      machines,
    });
    const created = await service.create(USER_A, "Gone");
    machineMap.delete(created.key.id);
    await expect(service.revoke(USER_A, created.key.id)).resolves.toEqual(
      created.key,
    );
  });
});

describe("agent keys API", () => {
  const sessionAuth: Authenticate = async (
    authorization,
  ): Promise<AuthUser | null> => {
    if (authorization === "Bearer session_a") {
      return { userId: USER_A, tokenType: "session_token" };
    }
    if (authorization === "Bearer m2m_a") {
      return { userId: USER_A, tokenType: "m2m_token" };
    }
    return null;
  };

  async function call(
    service: ReturnType<typeof createAgentKeyService>,
    method: string,
    path: string,
    options: { body?: unknown; authorization?: string } = {},
  ) {
    return handleAgentKeysApi(
      method,
      new URL(path, "https://lab.example.com"),
      options.body,
      options.authorization,
      {
        authenticate: sessionAuth,
        service,
        origin: "https://lab.example.com",
      },
    );
  }

  test("requires a browser session and manages keys", async () => {
    const { api: machines } = fakeMachines();
    const service = createAgentKeyService({
      store: createMemoryAgentKeyStore(),
      machines,
    });
    expect(await call(service, "GET", "/api/lab/keys")).toEqual({
      status: 401,
      body: { error: "Sign in required" },
    });
    expect(
      await call(service, "GET", "/api/lab/keys", {
        authorization: "Bearer m2m_a",
      }),
    ).toEqual({
      status: 403,
      body: { error: "Manage agent keys from the signed-in browser" },
    });

    const created = await call(service, "POST", "/api/lab/keys", {
      authorization: "Bearer session_a",
      body: { name: "Claude Code" },
    });
    expect(created).toEqual({
      status: 201,
      body: {
        key: {
          id: "mch_1",
          name: "Claude Code",
          createdAt: expect.any(String),
        },
        token: "mt_mch_1",
      },
    });
    expect(
      await call(service, "GET", "/api/lab/keys", {
        authorization: "Bearer session_a",
      }),
    ).toEqual({
      status: 200,
      body: {
        keys: [
          {
            id: "mch_1",
            name: "Claude Code",
            createdAt: expect.any(String),
          },
        ],
      },
    });
    expect(
      await call(service, "POST", "/api/lab/keys", {
        authorization: "Bearer session_a",
        body: [],
      }),
    ).toEqual({
      status: 400,
      body: { error: "Request body must be a JSON object" },
    });
    expect(
      await call(service, "DELETE", "/api/lab/keys/mch_1", {
        authorization: "Bearer session_a",
      }),
    ).toEqual({
      status: 200,
      body: {
        key: {
          id: "mch_1",
          name: "Claude Code",
          createdAt: expect.any(String),
        },
      },
    });
    expect(
      await call(service, "DELETE", "/api/lab/keys/mch_1", {
        authorization: "Bearer session_a",
      }),
    ).toEqual({
      status: 404,
      body: { error: "Agent key not found" },
    });
  });
});

describe("agent key allowlist", () => {
  test("rejects machine tokens after the key is revoked", async () => {
    const { api: machines } = fakeMachines();
    const store = createMemoryAgentKeyStore();
    const service = createAgentKeyService({ store, machines });
    const authenticate: Authenticate = async (authorization) =>
      authorization === "Bearer machine_token"
        ? {
            userId: USER_A,
            tokenType: "m2m_token",
            machineId: "mch_1",
          }
        : authorization === "Bearer session_a"
          ? { userId: USER_A, tokenType: "session_token" }
          : null;
    const guarded = allowlistedAuthenticate(authenticate, store);
    const guardedForResource = allowlistedAuthenticateForResource(
      authenticate,
      store,
    );

    expect(await guarded("Bearer session_a")).toEqual({
      userId: USER_A,
      tokenType: "session_token",
    });
    expect(await guarded("Bearer machine_token")).toBeNull();

    const created = await service.create(USER_A, "Agent");
    expect(await guarded("Bearer machine_token")).toEqual({
      userId: USER_A,
      tokenType: "m2m_token",
      machineId: "mch_1",
    });
    expect(
      await guardedForResource(
        "Bearer machine_token",
        "https://lab.example.com/api/mcp",
      ),
    ).toEqual({
      userId: USER_A,
      tokenType: "m2m_token",
      machineId: "mch_1",
    });

    await service.revoke(USER_A, created.key.id);
    expect(await guarded("Bearer machine_token")).toBeNull();
    expect(
      await guardedForResource(
        "Bearer machine_token",
        "https://lab.example.com/api/mcp",
      ),
    ).toBeNull();
  });

  test("rejects machine tokens without a matching owner", async () => {
    const store = createMemoryAgentKeyStore();
    await store.create({
      id: "mch_2",
      userId: USER_B,
      name: "Other",
      createdAt: "2026-12-24T12:00:00.000Z",
    });
    const guarded = allowlistedAuthenticate(
      async () => ({
        userId: USER_A,
        tokenType: "m2m_token",
        machineId: "mch_2",
      }),
      store,
    );
    expect(await guarded("Bearer token")).toBeNull();
  });
});
