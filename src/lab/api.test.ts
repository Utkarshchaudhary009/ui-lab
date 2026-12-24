import { afterEach, describe, expect, test } from "bun:test";
import { ApiError, fetchPreviews, getWriteToken, setWriteToken } from "./api";

const originalFetch = globalThis.fetch;

function mockBrowser(token: string | null) {
  const values = new Map<string, string>();
  if (token !== null) {
    values.set("ui-lab-write-token", token);
  }
  globalThis.window = {
    localStorage: {
      getItem: (key: string) => values.get(key) ?? null,
      setItem: (key: string, value: string) => values.set(key, value),
      removeItem: (key: string) => values.delete(key),
    },
  } as unknown as Window & typeof globalThis;
}

function mockUnauthorized() {
  globalThis.fetch = (async () =>
    new Response(JSON.stringify({ error: "Unauthorized" }), {
      status: 401,
    })) as unknown as typeof fetch;
}

afterEach(() => {
  globalThis.fetch = originalFetch;
  delete (globalThis as { window?: Window }).window;
});

describe("lab api auth", () => {
  test("stores and clears the write token", () => {
    mockBrowser(null);
    expect(getWriteToken()).toBe("");
    setWriteToken("  lab_abc  ");
    expect(getWriteToken()).toBe("lab_abc");
    setWriteToken("   ");
    expect(getWriteToken()).toBe("");
  });

  test("asks for a token when a write fails without one", async () => {
    mockBrowser(null);
    mockUnauthorized();
    const error = await fetchPreviews().catch((cause: unknown) => cause);
    expect(error).toBeInstanceOf(ApiError);
    expect((error as ApiError).message).toBe(
      "Write token required. Add your token in the gallery header.",
    );
    expect((error as ApiError).status).toBe(401);
  });

  test("asks to fix a rejected token instead of asking for one", async () => {
    mockBrowser("lab_wrong");
    mockUnauthorized();
    const error = await fetchPreviews().catch((cause: unknown) => cause);
    expect((error as ApiError).message).toBe(
      "That write token was rejected. Update or remove it in the gallery header.",
    );
    expect((error as ApiError).message).not.toContain("lab_wrong");
  });
});
