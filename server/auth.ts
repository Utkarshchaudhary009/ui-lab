import { createClerkClient } from "@clerk/backend";

export type AuthUser = {
  userId: string;
  tokenType: "session_token" | "m2m_token" | "oauth_token" | "api_key";
  machineId?: string;
};

export type Authenticate = (
  authorization: string | undefined,
) => Promise<AuthUser | null>;

export type AuthenticateForResource = (
  authorization: string | undefined,
  resourceUrl: string,
) => Promise<AuthUser | null>;

export type ClerkAuthConfig = {
  secretKey?: string;
  publishableKey?: string;
  origin: string;
};

export function bearerToken(authorization: string | undefined): string | null {
  if (!authorization) {
    return null;
  }
  const match = authorization.match(/^Bearer\s+(.+)$/i);
  const token = match?.[1]?.trim();
  return token ? token : null;
}

export function createClerkAuth(config: ClerkAuthConfig): {
  configured: boolean;
  authenticate: Authenticate;
  authenticateForResource: AuthenticateForResource;
} {
  const secretKey = config.secretKey?.trim();
  const publishableKey = config.publishableKey?.trim();
  if (!secretKey) {
    return {
      configured: false,
      authenticate: async () => null,
      authenticateForResource: async () => null,
    };
  }

  const clerk = createClerkClient({ secretKey, publishableKey });
  const origin = config.origin.replace(/\/+$/, "");

  function requestFor(authorization: string): Request {
    return new Request(`${origin}/api/lab`, {
      headers: { Authorization: authorization },
    });
  }

  function userFromAuth(auth: unknown): AuthUser | null {
    if (typeof auth !== "object" || auth === null) {
      return null;
    }
    const value = auth as {
      isAuthenticated?: boolean;
      tokenType?: string;
      userId?: string | null;
      machineId?: unknown;
      subject?: unknown;
      claims?: Record<string, unknown> | null;
    };
    if (!value.isAuthenticated || !value.tokenType) {
      return null;
    }
    if (value.tokenType === "session_token") {
      return value.userId
        ? { userId: value.userId, tokenType: "session_token" }
        : null;
    }
    if (value.tokenType === "m2m_token") {
      const claims = value.claims;
      const userId =
        typeof claims?.userId === "string" && claims.userId.startsWith("user_")
          ? claims.userId
          : null;
      if (!userId || (claims?.app && claims.app !== "ui-lab")) {
        return null;
      }
      const machineId =
        typeof value.machineId === "string"
          ? value.machineId
          : typeof value.subject === "string"
            ? value.subject
            : undefined;
      return machineId ? { userId, tokenType: "m2m_token", machineId } : null;
    }
    if (value.tokenType === "oauth_token") {
      return value.userId
        ? { userId: value.userId, tokenType: "oauth_token" }
        : null;
    }
    if (value.tokenType === "api_key") {
      return value.userId
        ? { userId: value.userId, tokenType: "api_key" }
        : null;
    }
    return null;
  }

  async function verify(
    authorization: string | undefined,
    options: Parameters<typeof clerk.authenticateRequest>[1],
  ): Promise<AuthUser | null> {
    if (!bearerToken(authorization)) {
      return null;
    }
    try {
      const state = await clerk.authenticateRequest(
        requestFor(authorization as string),
        options,
      );
      return userFromAuth(state.toAuth());
    } catch {
      return null;
    }
  }

  const authenticate: Authenticate = (authorization) =>
    verify(authorization, {
      acceptsToken: ["session_token", "m2m_token", "api_key"],
    });

  const authenticateForResource: AuthenticateForResource = async (
    authorization,
    resourceUrl,
  ) => {
    const user = await authenticate(authorization);
    if (user) {
      return user;
    }
    return verify(authorization, {
      acceptsToken: "oauth_token",
      audience: resourceUrl,
    });
  };

  return {
    configured: true,
    authenticate,
    authenticateForResource,
  };
}
