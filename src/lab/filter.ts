export type SearchablePreview = {
  id: string;
  title: string;
  description?: string | undefined;
  tags: string[];
};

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
