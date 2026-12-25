import { LabError, normalizeTags } from "./core.js";

export type SearchablePreview = {
  id: string;
  title: string;
  description?: string | undefined;
  tags: string[];
};

export type PreviewFilters = {
  query: string;
  tags: string[];
  mine: boolean;
};

export function parsePreviewFilters(
  searchParams: URLSearchParams,
): PreviewFilters {
  const query = (searchParams.get("q") ?? "").trim();
  const tags = normalizeTags(
    [...searchParams.getAll("tag"), ...searchParams.getAll("tags")].join(","),
  );
  const mineValue = searchParams.get("mine");
  let mine = false;
  if (mineValue !== null && mineValue.trim() !== "") {
    const value = mineValue.trim().toLowerCase();
    if (value === "true" || value === "1") {
      mine = true;
    } else if (value !== "false" && value !== "0") {
      throw new LabError("mine must be true or false", 400);
    }
  }
  return { query, tags, mine };
}

export function filterPreviewsByTags<T extends Pick<SearchablePreview, "tags">>(
  entries: T[],
  tags: string[],
): T[] {
  if (tags.length === 0) {
    return entries;
  }
  return entries.filter((entry) =>
    tags.every((tag) => entry.tags.includes(tag)),
  );
}

export function applyPreviewFilters<
  T extends SearchablePreview & { ownerId?: string | undefined },
>(
  entries: T[],
  filters: PreviewFilters,
  options: { userId?: string | null } = {},
): T[] {
  let result = entries;
  if (filters.mine) {
    if (!options.userId) {
      throw new LabError("Sign in required", 401);
    }
    result = result.filter((entry) => entry.ownerId === options.userId);
  }
  return filterPreviews(
    filterPreviewsByTags(result, filters.tags),
    filters.query,
  );
}

export function filterPreviews<T extends SearchablePreview>(
  entries: T[],
  query: string,
): T[] {
  const tokens = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (tokens.length === 0) {
    return entries;
  }
  return entries.filter((entry) => {
    const haystack = [
      entry.title,
      entry.id,
      entry.description ?? "",
      ...entry.tags,
    ]
      .join(" ")
      .toLowerCase();
    return tokens.every((token) => haystack.includes(token));
  });
}
