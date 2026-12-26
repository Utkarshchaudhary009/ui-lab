import { type CatalogEntry, fetchShadcnCatalog } from "./shadcn";

export type NpmSearchResult = {
  name: string;
  version: string;
  description: string;
};

let catalogPromise: Promise<CatalogEntry[]> | null = null;

export function loadShadcnCatalog(): Promise<CatalogEntry[]> {
  catalogPromise ??= fetchShadcnCatalog();
  return catalogPromise;
}

export async function searchNpmPackages(
  query: string,
  signal?: AbortSignal,
): Promise<NpmSearchResult[]> {
  const trimmed = query.trim();
  if (trimmed.length < 2) {
    return [];
  }
  const url = `https://registry.npmjs.org/-/v1/search?text=${encodeURIComponent(trimmed)}&size=8`;
  try {
    const response = await fetch(url, { signal });
    if (!response.ok) {
      return [];
    }
    const payload = (await response.json()) as {
      objects?: Array<{
        package?: {
          name?: string;
          version?: string;
          description?: string;
        };
      }>;
    };
    const results: NpmSearchResult[] = [];
    for (const entry of payload.objects ?? []) {
      const pkg = entry.package;
      if (!pkg?.name || !pkg.version) {
        continue;
      }
      results.push({
        name: pkg.name,
        version: pkg.version,
        description: pkg.description ?? "",
      });
    }
    return results;
  } catch {
    return [];
  }
}
