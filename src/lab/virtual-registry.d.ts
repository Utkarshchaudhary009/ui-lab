declare module "virtual:lab-previews" {
  import type { PreviewModule } from "./preview-types";

  export type PreviewRecord = {
    id: string;
    title: string;
    description: string | null;
    tags: string[];
    load: () => Promise<PreviewModule>;
  };

  export const previews: PreviewRecord[];
}
