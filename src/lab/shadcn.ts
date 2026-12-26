import { LabError } from "./errors.js";
import {
  BUILTIN_IMPORTS,
  normalizeVirtualPath,
  type PreviewDependencies,
  type PreviewFiles,
  packageNameFromSpecifier,
  parsePackageSpec,
  scanImports,
  validateRegistryUrl,
} from "./libraries.js";

export const DEFAULT_SHADCN_STYLE = "new-york-v4";
export const SHADCN_REGISTRY_BASE = `https://ui.shadcn.com/r/styles/${DEFAULT_SHADCN_STYLE}`;
export const SHADCN_INDEX_URL = "https://ui.shadcn.com/r/index.json";

const COMPONENT_NAME_PATTERN = /^[a-z0-9][a-z0-9-]*$/;
const MAX_REGISTRY_ITEMS = 20;

export type RegistryFile = {
  path: string;
  content?: string;
  type?: string;
  target?: string;
};

export type RegistryItem = {
  name: string;
  type?: string;
  title?: string;
  description?: string;
  dependencies?: string[];
  devDependencies?: string[];
  registryDependencies?: string[];
  files?: RegistryFile[];
};

export type CatalogEntry = {
  name: string;
  type: string;
  description?: string;
};

export type ResolvedRegistryBundle = {
  items: string[];
  files: PreviewFiles;
  dependencies: PreviewDependencies;
  shadcnTheme: true;
};

export const FALLBACK_SHADCN_CATALOG: readonly CatalogEntry[] = [
  {
    name: "accordion",
    type: "registry:ui",
    description: "Expandable sections",
  },
  { name: "alert", type: "registry:ui", description: "Callout message banner" },
  { name: "alert-dialog", type: "registry:ui", description: "Confirm dialog" },
  { name: "avatar", type: "registry:ui", description: "User image & fallback" },
  { name: "badge", type: "registry:ui", description: "Status label pill" },
  { name: "button", type: "registry:ui", description: "Button with variants" },
  { name: "card", type: "registry:ui", description: "Content container" },
  { name: "checkbox", type: "registry:ui", description: "Boolean toggle box" },
  { name: "dialog", type: "registry:ui", description: "Accessible modal" },
  { name: "dropdown-menu", type: "registry:ui", description: "Action menu" },
  { name: "input", type: "registry:ui", description: "Text input field" },
  { name: "label", type: "registry:ui", description: "Accessible form label" },
  {
    name: "popover",
    type: "registry:ui",
    description: "Floating content panel",
  },
  { name: "progress", type: "registry:ui", description: "Progress bar" },
  {
    name: "radio-group",
    type: "registry:ui",
    description: "Single-choice group",
  },
  {
    name: "scroll-area",
    type: "registry:ui",
    description: "Custom scrollable view",
  },
  { name: "select", type: "registry:ui", description: "Option picker" },
  { name: "separator", type: "registry:ui", description: "Visual divider" },
  { name: "sheet", type: "registry:ui", description: "Slide-over drawer" },
  { name: "skeleton", type: "registry:ui", description: "Loading placeholder" },
  { name: "slider", type: "registry:ui", description: "Range value control" },
  { name: "switch", type: "registry:ui", description: "On/off toggle switch" },
  { name: "table", type: "registry:ui", description: "Structured data table" },
  { name: "tabs", type: "registry:ui", description: "Tabbed content panels" },
  {
    name: "textarea",
    type: "registry:ui",
    description: "Multi-line text input",
  },
  { name: "tooltip", type: "registry:ui", description: "Hover hint overlay" },
];

export function isValidRegistryComponentName(name: string): boolean {
  return COMPONENT_NAME_PATTERN.test(name);
}

export function registryItemUrl(
  target: string,
  baseUrl: string = SHADCN_REGISTRY_BASE,
): string {
  const trimmed = target.trim();
  if (trimmed.startsWith("https://") || trimmed.startsWith("http://")) {
    return validateRegistryUrl(trimmed);
  }
  const slug = trimmed.toLowerCase();
  if (!isValidRegistryComponentName(slug)) {
    throw new LabError(
      `Invalid shadcn component name: ${JSON.stringify(target)}`,
      400,
    );
  }
  return `${baseUrl.replace(/\/+$/, "")}/${slug}.json`;
}

export function normalizeRegistryFilePath(file: RegistryFile): string {
  const candidate = (file.target ?? file.path).trim().replace(/\\/g, "/");
  const stripped = candidate
    .replace(/^(?:\.\/|\/)+/, "")
    .replace(/^src\//, "")
    .replace(/^registry\/[^/]+\//, "");
  if (stripped.startsWith("ui/")) {
    return normalizeVirtualPath(`components/${stripped}`);
  }
  return normalizeVirtualPath(stripped);
}

export function rewriteRegistryImports(source: string): string {
  return source
    .replace(/@\/registry\/[^/"']+\/ui\//g, "@/components/ui/")
    .replace(/@\/registry\/[^/"']+\/lib\//g, "@/lib/")
    .replace(/@\/registry\/[^/"']+\/hooks\//g, "@/hooks/")
    .replace(/@\/registry\/[^/"']+\/components\//g, "@/components/");
}

export function registryTargetFromAlias(specifier: string): string | null {
  const normalized = rewriteRegistryImports(specifier.trim());
  const uiMatch = normalized.match(
    /^@\/components\/ui\/([a-z0-9-]+)(?:\.[jt]sx?)?$/,
  );
  if (uiMatch?.[1] && isValidRegistryComponentName(uiMatch[1])) {
    return uiMatch[1];
  }
  const libMatch = normalized.match(/^@\/lib\/([a-z0-9-]+)(?:\.[jt]s)?$/);
  if (libMatch?.[1] === "utils") {
    return "utils";
  }
  const hookMatch = normalized.match(/^@\/hooks\/([a-z0-9-]+)(?:\.[jt]s)?$/);
  if (hookMatch?.[1] && isValidRegistryComponentName(hookMatch[1])) {
    return hookMatch[1];
  }
  return null;
}

function parseRegistryItem(raw: unknown, sourceUrl: string): RegistryItem {
  if (typeof raw !== "object" || raw === null) {
    throw new LabError(`Invalid registry item from ${sourceUrl}`, 502);
  }
  const data = raw as Record<string, unknown>;
  const name = typeof data.name === "string" ? data.name.trim() : "";
  if (!name) {
    throw new LabError(`Registry item missing name: ${sourceUrl}`, 502);
  }
  const files: RegistryFile[] = [];
  if (Array.isArray(data.files)) {
    for (const entry of data.files) {
      if (typeof entry !== "object" || entry === null) {
        continue;
      }
      const file = entry as Record<string, unknown>;
      if (typeof file.path !== "string") {
        continue;
      }
      files.push({
        path: file.path,
        content: typeof file.content === "string" ? file.content : undefined,
        type: typeof file.type === "string" ? file.type : undefined,
        target: typeof file.target === "string" ? file.target : undefined,
      });
    }
  }
  return {
    name,
    type: typeof data.type === "string" ? data.type : undefined,
    title: typeof data.title === "string" ? data.title : undefined,
    description:
      typeof data.description === "string" ? data.description : undefined,
    dependencies: Array.isArray(data.dependencies)
      ? data.dependencies.filter(
          (item): item is string => typeof item === "string",
        )
      : undefined,
    devDependencies: Array.isArray(data.devDependencies)
      ? data.devDependencies.filter(
          (item): item is string => typeof item === "string",
        )
      : undefined,
    registryDependencies: Array.isArray(data.registryDependencies)
      ? data.registryDependencies.filter(
          (item): item is string => typeof item === "string",
        )
      : undefined,
    files,
  };
}

export type ResolveRegistryOptions = {
  fetchImpl?: typeof fetch;
  baseUrl?: string;
  maxItems?: number;
  existingFiles?: PreviewFiles;
  assertPublicUrl?: (url: string) => Promise<void>;
};

async function fetchRegistryJson(
  doFetch: typeof fetch,
  initialUrl: string,
  target: string,
  assertPublicUrl?: (url: string) => Promise<void>,
): Promise<Response> {
  let currentUrl = registryItemUrl(initialUrl);
  for (let hop = 0; hop <= 3; hop += 1) {
    if (assertPublicUrl) {
      await assertPublicUrl(currentUrl);
    }
    let response: Response;
    try {
      response = await doFetch(currentUrl, {
        headers: { Accept: "application/json" },
        redirect: "manual",
      });
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : String(cause);
      throw new LabError(
        `Could not reach registry ${currentUrl}: ${message}`,
        502,
      );
    }
    if (response.status >= 300 && response.status < 400) {
      const location = response.headers.get("location");
      if (!location || hop === 3) {
        throw new LabError(`Registry redirect refused for "${target}"`, 502);
      }
      currentUrl = registryItemUrl(new URL(location, currentUrl).toString());
      continue;
    }
    return response;
  }
  throw new LabError(`Too many redirects for "${target}"`, 502);
}

export async function resolveRegistryItems(
  targets: string[],
  options: ResolveRegistryOptions = {},
): Promise<ResolvedRegistryBundle> {
  const doFetch = options.fetchImpl ?? fetch;
  const baseUrl = options.baseUrl ?? SHADCN_REGISTRY_BASE;
  const maxItems = options.maxItems ?? MAX_REGISTRY_ITEMS;
  const assertPublicUrl = options.assertPublicUrl;
  const files: PreviewFiles = { ...(options.existingFiles ?? {}) };
  const dependencies: PreviewDependencies = {};
  const visitedUrls = new Set<string>();
  const resolvedNames: string[] = [];
  const queue = targets.map((target) => target.trim()).filter(Boolean);

  while (queue.length > 0) {
    const target = queue.shift();
    if (!target) {
      continue;
    }
    const url = registryItemUrl(target, baseUrl);
    if (visitedUrls.has(url)) {
      continue;
    }
    if (visitedUrls.size >= maxItems) {
      throw new LabError(`Registry resolution exceeded ${maxItems} items`, 400);
    }
    visitedUrls.add(url);

    const response = await fetchRegistryJson(
      doFetch,
      url,
      target,
      assertPublicUrl,
    );
    if (!response.ok) {
      throw new LabError(
        response.status === 404
          ? `shadcn component "${target}" was not found in the registry`
          : `Registry request failed (${response.status}) for "${target}"`,
        response.status === 404 ? 404 : 502,
      );
    }
    const payload = await response.json().catch(() => null);
    const item = parseRegistryItem(payload, url);
    resolvedNames.push(item.name);

    for (const rawDep of item.dependencies ?? []) {
      try {
        const parsed = parsePackageSpec(rawDep);
        if (!BUILTIN_IMPORTS.has(parsed.name)) {
          dependencies[parsed.name] =
            dependencies[parsed.name] ?? parsed.version;
        }
      } catch {}
    }

    for (const regDep of item.registryDependencies ?? []) {
      const depUrl = registryItemUrl(regDep, baseUrl);
      if (!visitedUrls.has(depUrl)) {
        queue.push(regDep);
      }
    }

    for (const file of item.files ?? []) {
      if (file.content === undefined) {
        continue;
      }
      const virtualPath = normalizeRegistryFilePath(file);
      const rewritten = rewriteRegistryImports(file.content);
      files[virtualPath] = rewritten;

      for (const specifier of scanImports(rewritten)) {
        if (BUILTIN_IMPORTS.has(specifier)) {
          continue;
        }
        const nestedTarget = registryTargetFromAlias(specifier);
        if (nestedTarget) {
          const expectedFile =
            nestedTarget === "utils"
              ? "lib/utils.ts"
              : `components/ui/${nestedTarget}.tsx`;
          if (!Object.hasOwn(files, expectedFile)) {
            queue.push(nestedTarget);
          }
          continue;
        }
        const pkg = packageNameFromSpecifier(specifier);
        if (pkg && !BUILTIN_IMPORTS.has(pkg)) {
          dependencies[pkg] = dependencies[pkg] ?? "latest";
        }
      }
    }
  }

  const sortedDeps: PreviewDependencies = {};
  for (const key of Object.keys(dependencies).sort()) {
    const value = dependencies[key];
    if (value !== undefined) {
      sortedDeps[key] = value;
    }
  }
  const sortedFiles: PreviewFiles = {};
  for (const key of Object.keys(files).sort()) {
    const value = files[key];
    if (value !== undefined) {
      sortedFiles[key] = value;
    }
  }

  return {
    items: resolvedNames,
    files: sortedFiles,
    dependencies: sortedDeps,
    shadcnTheme: true,
  };
}

export async function fetchShadcnCatalog(
  fetchImpl: typeof fetch = fetch,
): Promise<CatalogEntry[]> {
  try {
    const response = await fetchImpl(SHADCN_INDEX_URL, {
      headers: { Accept: "application/json" },
    });
    if (!response.ok) {
      return [...FALLBACK_SHADCN_CATALOG];
    }
    const raw = await response.json();
    if (!Array.isArray(raw)) {
      return [...FALLBACK_SHADCN_CATALOG];
    }
    const items: CatalogEntry[] = [];
    const seen = new Set<string>();
    for (const entry of raw) {
      if (typeof entry !== "object" || entry === null) {
        continue;
      }
      const item = entry as Record<string, unknown>;
      const name = typeof item.name === "string" ? item.name.trim() : "";
      const type = typeof item.type === "string" ? item.type : "";
      if (
        !name ||
        !isValidRegistryComponentName(name) ||
        seen.has(name) ||
        (type && type !== "registry:ui")
      ) {
        continue;
      }
      seen.add(name);
      items.push({
        name,
        type: type || "registry:ui",
        description:
          typeof item.description === "string" ? item.description : undefined,
      });
    }
    return items.length > 0
      ? items.sort((a, b) => a.name.localeCompare(b.name))
      : [...FALLBACK_SHADCN_CATALOG];
  } catch {
    return [...FALLBACK_SHADCN_CATALOG];
  }
}
