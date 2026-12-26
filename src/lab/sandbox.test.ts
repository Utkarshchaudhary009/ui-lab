import { describe, expect, test } from "bun:test";
import {
  buildSandboxHtml,
  compileSandboxPlan,
  escapeInlineJson,
  esmUrlFor,
} from "./sandbox";

describe("sandbox builder", () => {
  test("externalizes React peers on esm.sh URLs for single React instance", () => {
    expect(esmUrlFor("react")).toBe("https://esm.sh/react@19.3.1");
    expect(esmUrlFor("framer-motion", "^12.0.0")).toContain(
      "https://esm.sh/framer-motion@%5E12.0.0?external=react,react-dom,react-dom/client,react/jsx-runtime,lucide-react",
    );
    expect(esmUrlFor("motion/react", "12")).toContain(
      "https://esm.sh/motion@12/react?external=react,react-dom",
    );
    expect(esmUrlFor("recharts", "latest")).toBe(
      "https://esm.sh/recharts?external=react,react-dom,react-dom/client,react/jsx-runtime,lucide-react",
    );
  });

  test("compiles preview and virtual files into an importmap plan", () => {
    const plan = compileSandboxPlan({
      id: "demo",
      source: `
        import { motion } from "framer-motion";
        import { Button } from "@/components/ui/button";
        export default () => <Button>{String(Boolean(motion))}</Button>;
      `,
      dependencies: { "framer-motion": "12.0.0" },
      files: {
        "components/ui/button.tsx": `
          import { cva } from "class-variance-authority";
          import { cn } from "cn";
          export const Button = ({ children }: any) => <button className={cn(cva("px-3")())}>{children}</button>;
        `,
      },
    });

    expect(plan.compileError).toBeUndefined();
    expect(plan.usesShadcnTheme).toBe(true);
    expect(plan.externalSpecifiers).toEqual([
      "class-variance-authority",
      "cn",
      "framer-motion",
    ]);
    expect(plan.importMap["framer-motion"]).toContain("framer-motion@12.0.0");
    expect(plan.importMap["class-variance-authority"]).toContain(
      "https://esm.sh/class-variance-authority",
    );
    expect(plan.importMap.cn).toContain("https://esm.sh/cn");
    expect(plan.compiledFiles["preview.tsx"]).toBeDefined();
    expect(plan.compiledFiles["components/ui/button.tsx"]).toBeDefined();
  });

  test("escapes script-closing sequences inside embedded JSON and HTML", () => {
    expect(escapeInlineJson({ html: "</script><img src=x>" })).not.toContain(
      "</script>",
    );
    const html = buildSandboxHtml({
      id: "xss-check",
      source: `export default () => <div>{"</script>"}</div>;`,
      css: ".a { color: red; } </style><script>alert(1)</script>",
      dark: true,
    });
    expect(html).toContain('<html lang="en" class="dark">');
    expect(html).toContain('<script type="importmap">');
    expect(html).toContain("\\u003c/script>");
    expect(html).not.toContain("</script><script>");
    expect(html).not.toContain("</style><script>alert(1)");
  });
});
