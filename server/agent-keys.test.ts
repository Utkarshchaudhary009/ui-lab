import { describe, expect, test } from "bun:test";
import { createHash } from "node:crypto";
import {
  createAgentKeyAuthenticate,
  createAgentKeyService,
  createMemoryAgentKeyStore,
  handleAgentKeysApi,
} from "./agent-keys";
import type { Authenticate, AuthUser } from "./auth";

const USER_A = "user_alpha";
const USER_B = "user_beta";
const TEST_HASH_SECRET = "test-hash-secret-0123456789";

describe("agent key service", () => {
  test("creates hashed per-user keys and revokes them", async () => {
    const store = createMemoryAgentKeyStore();
    const service = createAgentKeyService({
      store,
      hashSecret: TEST_HASH_SECRET,
      now: () => new Date("2026-12-24T12:00:00.000Z"),
    });

    const created = await service.create(USER_A, "  Cursor agent  ");
    expect(created.key).toEqual({
      id: expect.stringMatching(/^[a-f0-9]{16}$/),
      name: "Cursor agent",
      createdAt: "2026-12-24T12:00:00.000Z",
    });
    expect(created.token).toMatch(/^uilab_[a-f0-9]{16}_[A-Za-z0-9_-]{43}$/);
    expect(created.token).toContain(created.key.id);

    const rest = created.token.slice("uilab_".length);
    const separator = rest.indexOf("_");
    const secret = rest.slice(separator + 1);
    const record = await store.get(created.key.id);
    expect(record).toEqual({
      ...created.key,
      userId: USER_A,
      hash: expect.stringMatching(/^hmac-sha256:[a-f0-9]{64}$/),
    });
    expect(record?.hash).not.toContain(secret);

    expect(await service.list(USER_A)).toEqual([created.key]);
    expect(await service.list(USER_B)).toEqual([]);

    await expect(service.revoke(USER_B, created.key.id)).rejects.toMatchObject({
      message: "Agent key not found",
      status: 404,
    });
    expect(await store.get(created.key.id)).not.toBeNull();

    expect(await service.revoke(USER_A, created.key.id)).toEqual(created.key);
    expect(await store.get(created.key.id)).toBeNull();
    expect(await service.list(USER_A)).toEqual([]);

    const defaults = await service.create(USER_A, "");
    expect(defaults.key.name).toBe("Agent key");
    await expect(service.create(USER_A, "x".repeat(61))).rejects.toMatchObject({
      message: "Key name must be 60 characters or fewer",
      status: 400,
    });
  });
});

describe("agent key authentication", () => {
  test("authenticates a valid key and rejects bad, revoked, and malformed keys", async () => {
    const store = createMemoryAgentKeyStore();
    const service = createAgentKeyService({
      store,
      hashSecret: TEST_HASH_SECRET,
    });
    const authenticate = createAgentKeyAuthenticate(store, TEST_HASH_SECRET);

    const created = await service.create(USER_A, "Laptop");
    expect(await authenticate(`Bearer ${created.token}`)).toEqual({
      userId: USER_A,
      tokenType: "agent_key",
    });

    const rest = created.token.slice("uilab_".length);
    const separator = rest.indexOf("_");
    const id = rest.slice(0, separator);
    const secret = rest.slice(separator + 1);
    const last = secret.slice(-1);
    const tampered = `uilab_${id}_${secret.slice(0, -1)}${last === "A" ? "B" : "A"}`;
    expect(tampered).not.toBe(created.token);
    expect(await authenticate(`Bearer ${tampered}`)).toBeNull();
    expect(await authenticate(`Bearer ${created.token}`)).not.toBeNull();
    expect(
      await authenticate(`Bearer uilab_0000000000000000_${secret}`),
    ).toBeNull();
    expect(await authenticate("Bearer not-a-valid-token")).toBeNull();
    expect(await authenticate(`Bearer uilab_${id}_short`)).toBeNull();
    expect(await authenticate(undefined)).toBeNull();
    expect(await authenticate("Basic abc")).toBeNull();

    await service.revoke(USER_A, created.key.id);
    expect(await authenticate(`Bearer ${created.token}`)).toBeNull();

    const other = await service.create(USER_B, "Other");
    expect(await authenticate(`Bearer ${other.token}`)).toEqual({
      userId: USER_B,
      tokenType: "agent_key",
    });
  });

  test("binds hashes to the configured secret and requires it", async () => {
    expect(() =>
      createAgentKeyService({ store: createMemoryAgentKeyStore() }),
    ).toThrow("LAB_KEY_HASH_SECRET must be configured");
    expect(() =>
      createAgentKeyAuthenticate(createMemoryAgentKeyStore()),
    ).toThrow("LAB_KEY_HASH_SECRET must be configured");

    const store = createMemoryAgentKeyStore();
    const service = createAgentKeyService({
      store,
      hashSecret: TEST_HASH_SECRET,
    });
    const created = await service.create(USER_A, "Bound");

    expect(
      await createAgentKeyAuthenticate(
        store,
        TEST_HASH_SECRET,
      )(`Bearer ${created.token}`),
    ).toEqual({ userId: USER_A, tokenType: "agent_key" });
    expect(
      await createAgentKeyAuthenticate(
        store,
        "different-secret-987654321",
      )(`Bearer ${created.token}`),
    ).toBeNull();
  });

  test("accepts legacy SHA-256 hashes created before the hash secret", async () => {
    const store = createMemoryAgentKeyStore();
    const id = "0123456789abcdef";
    const secret = "a".repeat(43);
    await store.create({
      id,
      userId: USER_A,
      name: "Legacy key",
      createdAt: "2026-12-24T12:00:00.000Z",
      hash: createHash("sha256").update(secret).digest("hex"),
    });
    const authenticate = createAgentKeyAuthenticate(store, TEST_HASH_SECRET);
    expect(await authenticate(`Bearer uilab_${id}_${secret}`)).toEqual({
      userId: USER_A,
      tokenType: "agent_key",
    });
  });

  test("ignores records without a valid hash", async () => {
    const store = createMemoryAgentKeyStore();
    await store.create({
      id: "0123456789abcdef",
      userId: USER_A,
      name: "Legacy machine key",
      createdAt: "2026-12-24T12:00:00.000Z",
      hash: "",
    });
    const authenticate = createAgentKeyAuthenticate(store, TEST_HASH_SECRET);
    const token = `uilab_0123456789abcdef_${"a".repeat(43)}`;
    expect(await authenticate(`Bearer ${token}`)).toBeNull();
  });
});

describe("agent keys API", () => {
  const sessionAuth: Authenticate = async (
    authorization,
  ): Promise<AuthUser | null> => {
    if (authorization === "Bearer session_a") {
      return { userId: USER_A, tokenType: "session_token" };
    }
    if (authorization === "Bearer agent_key") {
      return { userId: USER_A, tokenType: "agent_key" };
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
    const service = createAgentKeyService({
      store: createMemoryAgentKeyStore(),
      hashSecret: TEST_HASH_SECRET,
    });
    expect(await call(service, "GET", "/api/lab/keys")).toEqual({
      status: 401,
      body: { error: "Sign in required" },
    });
    expect(
      await call(service, "GET", "/api/lab/keys", {
        authorization: "Bearer agent_key",
      }),
    ).toEqual({
      status: 403,
      body: { error: "Manage agent keys from the signed-in browser" },
    });

    const created = await call(service, "POST", "/api/lab/keys", {
      authorization: "Bearer session_a",
      body: { name: "Claude Code" },
    });
    expect(created.status).toBe(201);
    const createdBody = created.body as {
      key: { id: string; name: string; createdAt: string };
      token: string;
    };
    expect(createdBody.key).toEqual({
      id: expect.stringMatching(/^[a-f0-9]{16}$/),
      name: "Claude Code",
      createdAt: expect.any(String),
    });
    expect(createdBody.token).toMatch(/^uilab_/);

    expect(
      await call(service, "GET", "/api/lab/keys", {
        authorization: "Bearer session_a",
      }),
    ).toEqual({
      status: 200,
      body: { keys: [createdBody.key] },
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
      await call(service, "DELETE", `/api/lab/keys/${createdBody.key.id}`, {
        authorization: "Bearer session_a",
      }),
    ).toEqual({
      status: 200,
      body: { key: createdBody.key },
    });
    expect(
      await call(service, "DELETE", `/api/lab/keys/${createdBody.key.id}`, {
        authorization: "Bearer session_a",
      }),
    ).toEqual({
      status: 404,
      body: { error: "Agent key not found" },
    });
  });
});
