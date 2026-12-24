import type { ComponentType } from "react";

export type PreviewMeta = {
  title?: string;
  description?: string;
  tags?: string[];
};

export type PreviewModule = {
  default: ComponentType;
  meta?: PreviewMeta;
};
