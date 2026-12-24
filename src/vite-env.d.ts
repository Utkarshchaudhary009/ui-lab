/// <reference types="vite/client" />

declare module "@tailwindcss/browser";

interface ImportMetaEnv {
  readonly NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY?: string;
}
