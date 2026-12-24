import { useSyncExternalStore } from "react";
import { parseRoute, type Route } from "./route";

function subscribe(onChange: () => void): () => void {
  window.addEventListener("popstate", onChange);
  window.addEventListener("hashchange", onChange);
  return () => {
    window.removeEventListener("popstate", onChange);
    window.removeEventListener("hashchange", onChange);
  };
}

function getSnapshot(): string {
  return `${window.location.pathname}\u0000${window.location.hash}`;
}

function getServerSnapshot(): string {
  return "/\u0000";
}

export function useRoute(): Route {
  const snapshot = useSyncExternalStore(
    subscribe,
    getSnapshot,
    getServerSnapshot,
  );
  const separator = snapshot.indexOf("\u0000");
  const pathname = snapshot.slice(0, separator);
  const hash = snapshot.slice(separator + 1);
  return parseRoute(pathname, hash);
}
