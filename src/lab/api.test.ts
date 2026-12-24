import { afterEach, describe, expect, test } from "bun:test";
import { ApiError, fetchPreviews, setAuthTokenGetter } from "./api";

const originalFetch = globalThis.fetch;

function mockUnauthorized() {
  globalThis.fetch = (async () =>
    new Response(JSON.stringify({ error: "Unauthorized" }), {
      status: 401,
    })) as unknown as typeof fetch;
}

afterEach(() => {
  globalThis.fetch = originalFetch;
  setAuthTokenGetter(null);
});

describe("lab api auth", () => {
  test("sends the token from the getter and trims it", async () => {
    const headers: Headers[] = [];
    setAuthTokenGetter(async () => "  lab_abc  ");
    globalThis.fetch = (async (_url: unknown, init?: RequestInit) => {
      headers.push(new Headers(init?.headers));
      return new Response(JSON.stringify({ previews: [] }), { status: 200 });
    }) as unknown as typeof fetch;
    await fetchPreviews();
    expect(headers[0]?.get("Authorization")).toBe("Bearer lab_abc");
  });

  test("asks to sign in when a write fails without a token", async () => {
    setAuthTokenGetter(null);
    mockUnauthorized();
    const error = await fetchPreviews().catch((cause: unknown) => cause);
    expect(error).toBeInstanceOf(ApiError);
    expect((error as ApiError).message).toBe(
      "Sign in to create or change previews.",
    );
    expect((error as ApiError).status).toBe(401);
  });

  test("asks to sign in again when a token is rejected", async () => {
    setAuthTokenGetter(async () => "lab_wrong");
    mockUnauthorized();
    const error = await fetchPreviews().catch((cause: unknown) => cause);
    expect((error as ApiError).message).toBe(
      "Your session expired. Sign in again and retry.",
    );
    expect((error as ApiError).message).not.toContain("lab_wrong");
  });
});
