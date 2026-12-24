import { previews as records } from "virtual:lab-previews";
import type { PreviewModule } from "./preview-types";

export type PreviewEntry = {
  id: string;
  title: string;
  description: string | undefined;
  tags: string[];
  load: () => Promise<PreviewModule>;
};

export const previews: PreviewEntry[] = records.map((record) => ({
  ...record,
  description: record.description ?? undefined,
}));

export function getPreview(id: string): PreviewEntry | undefined {
  return previews.find((preview) => preview.id === id);
}
