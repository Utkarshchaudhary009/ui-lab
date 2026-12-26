import type { ComponentType } from "react";

export type PreviewMeta = {
  title?: string;
  description?: string;
  tags?: string[];
  dependencies?: Record<string, string>;
  shadcn?: string[];
  shadcnTheme?: boolean;
  css?: string;
};

export type PreviewModule = {
  default: ComponentType;
  meta?: PreviewMeta;
};
