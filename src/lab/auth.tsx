import { ClerkProvider, useAuth } from "@clerk/react";
import {
  createContext,
  type ReactNode,
  useContext,
  useEffect,
  useMemo,
} from "react";
import { setAuthTokenGetter } from "./api";

export type LabAuthState = {
  isLoaded: boolean;
  isSignedIn: boolean;
  userId: string | null;
  getToken: () => Promise<string | null>;
};

const anonymousState: LabAuthState = {
  isLoaded: true,
  isSignedIn: false,
  userId: null,
  getToken: async () => null,
};

const AuthContext = createContext<LabAuthState>(anonymousState);

export function useLabAuth(): LabAuthState {
  return useContext(AuthContext);
}

function ClerkBridge({ children }: { children: ReactNode }) {
  const { isLoaded, isSignedIn, userId, getToken } = useAuth();
  if (isSignedIn) {
    setAuthTokenGetter(() => getToken());
  } else {
    setAuthTokenGetter(null);
  }

  useEffect(() => {
    return () => setAuthTokenGetter(null);
  }, []);

  const value = useMemo<LabAuthState>(
    () => ({
      isLoaded,
      isSignedIn: Boolean(isSignedIn),
      userId: userId ?? null,
      getToken: async () => getToken(),
    }),
    [isLoaded, isSignedIn, userId, getToken],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function LabAuthProvider({ children }: { children: ReactNode }) {
  const publishableKey =
    import.meta.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY?.trim();
  if (!publishableKey) {
    return (
      <AuthContext.Provider value={anonymousState}>
        {children}
      </AuthContext.Provider>
    );
  }
  return (
    <ClerkProvider
      publishableKey={publishableKey}
      afterSignOutUrl="/"
      appearance={{
        variables: {
          colorPrimary: "#4f46e5",
          colorBackground: "#ffffff",
          borderRadius: "0.5rem",
          fontFamily: "inherit",
        },
      }}
    >
      <ClerkBridge>{children}</ClerkBridge>
    </ClerkProvider>
  );
}
