import type { ComponentType } from "react";
import * as React from "react";
import type { PreviewMeta, PreviewModule } from "./preview-types";

function isComponent(value: unknown): value is ComponentType {
  return (
    typeof value === "function" || (typeof value === "object" && value !== null)
  );
}

export async function compilePreview(source: string): Promise<PreviewModule> {
  const [{ transform }, lucideReact] = await Promise.all([
    import("sucrase"),
    import("lucide-react"),
  ]);
  const modules: Record<string, unknown> = {
    react: React,
    "lucide-react": lucideReact,
  };
  const requireModule = (id: string): unknown => {
    if (Object.hasOwn(modules, id)) {
      return modules[id];
    }
    throw new Error(
      `Unsupported import "${id}". Previews can import react and lucide-react.`,
    );
  };
  let code: string;
  try {
    code = transform(source, {
      transforms: ["typescript", "jsx", "imports"],
      jsxRuntime: "classic",
      production: true,
      jsxPragma: "React.createElement",
      jsxFragmentPragma: "React.Fragment",
    }).code;
  } catch (cause) {
    const message = cause instanceof Error ? cause.message : String(cause);
    throw new Error(`Could not compile preview: ${message}`);
  }

  const module = { exports: {} as { default?: unknown; meta?: unknown } };
  const evaluator = new Function(
    "require",
    "module",
    "exports",
    "React",
    code,
  ) as (
    require: (id: string) => unknown,
    module: { exports: { default?: unknown; meta?: unknown } },
    exports: unknown,
    react: typeof React,
  ) => void;
  evaluator(requireModule, module, module.exports, React);

  const component = module.exports.default;
  if (!isComponent(component)) {
    throw new Error("Preview must default-export a React component function.");
  }
  const rawMeta = module.exports.meta;
  const meta: PreviewMeta | undefined =
    typeof rawMeta === "object" && rawMeta !== null
      ? (rawMeta as PreviewMeta)
      : undefined;
  return { default: component, meta };
}
