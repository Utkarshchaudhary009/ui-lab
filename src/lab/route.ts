export type Route =
  | { name: "gallery" }
  | { name: "preview"; id: string }
  | { name: "embed"; id: string }
  | { name: "not-found" };

const PREVIEW_ID_PATTERN = /^[a-z0-9][a-z0-9-]*$/;

export function parseRoute(pathname: string, hash = ""): Route {
  const normalizedPath = pathname.replace(/\/+$/, "") || "/";
  let clean = "";
  if (normalizedPath !== "/" && normalizedPath !== "/index.html") {
    clean = normalizedPath.startsWith("/")
      ? normalizedPath
      : `/${normalizedPath}`;
  } else {
    const hashPath = hash.replace(/^#/, "");
    if (hashPath && hashPath !== "/") {
      clean = hashPath.startsWith("/") ? hashPath : `/${hashPath}`;
    }
  }
  if (clean === "") {
    return { name: "gallery" };
  }
  const match = clean.match(/^\/(p|embed)\/([^/?#]+)\/?$/);
  if (!match) {
    return { name: "not-found" };
  }
  let id: string;
  try {
    id = decodeURIComponent(match[2] ?? "");
  } catch {
    return { name: "not-found" };
  }
  if (!PREVIEW_ID_PATTERN.test(id)) {
    return { name: "not-found" };
  }
  return match[1] === "embed" ? { name: "embed", id } : { name: "preview", id };
}

export function previewPath(id: string): string {
  return `/p/${encodeURIComponent(id)}`;
}

export function embedPath(id: string): string {
  return `/embed/${encodeURIComponent(id)}`;
}
