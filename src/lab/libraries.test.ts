import { describe, expect, test } from "bun:test";
import {
  collectPreviewImports,
  extractSourceCss,
  extractSourceDependencies,
  extractSourceShadcn,
  extractSourceShadcnTheme,
  hasExternalRuntime,
  isBlockedIp,
  normalizeCss,
  normalizeDependencies,
  normalizeFiles,
  normalizeVirtualPath,
  packageNameFromSpecifier,
  parsePackageSpec,
  resolvedPackageMap,
  resolveVirtualModulePath,
  scanImports,
  shouldUseShadcnTheme,
  validateRegistryUrl,
} from "./libraries";

describe("libraries validation", () => {
  test("parses scoped and unscoped package specs", () => {
    expect(parsePackageSpec("recharts")).toEqual({
      name: "recharts",
      version: "latest",
    });
    expect(parsePackageSpec("framer-motion@^12.4.0")).toEqual({
      name: "framer-motion",
      version: "^12.4.0",
    });
    expect(parsePackageSpec("@radix-ui/react-dialog@1.1.6")).toEqual({
      name: "@radix-ui/react-dialog",
      version: "1.1.6",
    });
    expect(() => parsePackageSpec("https://evil.test/pkg.js")).toThrow();
    expect(() => parsePackageSpec("../escape")).toThrow();
    expect(() => parsePackageSpec("recharts@1.0;alert(1)")).toThrow();
  });

  test("extracts base package names including subpath imports", () => {
    expect(packageNameFromSpecifier("framer-motion")).toBe("framer-motion");
    expect(packageNameFromSpecifier("motion/react")).toBe("motion");
    expect(packageNameFromSpecifier("@radix-ui/react-dialog")).toBe(
      "@radix-ui/react-dialog",
    );
    expect(packageNameFromSpecifier("@tanstack/react-table/core")).toBe(
      "@tanstack/react-table",
    );
    expect(packageNameFromSpecifier("./button")).toBeNull();
    expect(packageNameFromSpecifier("@/components/ui/button")).toBeNull();
    expect(packageNameFromSpecifier("https://esm.sh/react")).toBeNull();
  });

  test("normalizes dependencies and strips builtins", () => {
    expect(
      normalizeDependencies({
        recharts: "^2.15.0",
        react: "19.0.0",
        "lucide-react": "latest",
        clsx: "",
      }),
    ).toEqual({
      clsx: "latest",
      recharts: "^2.15.0",
    });
    expect(normalizeDependencies("framer-motion@12, clsx")).toEqual({
      clsx: "latest",
      "framer-motion": "12",
    });
    expect(normalizeDependencies(["react"])).toBeUndefined();
  });

  test("validates virtual file paths and css", () => {
    expect(normalizeVirtualPath("./components/ui/button.tsx")).toBe(
      "components/ui/button.tsx",
    );
    expect(normalizeVirtualPath("@/lib/utils.ts")).toBe("lib/utils.ts");
    expect(() => normalizeVirtualPath("../secrets.ts")).toThrow();
    expect(() => normalizeVirtualPath("script.sh")).toThrow();
    expect(
      normalizeFiles({ "components/ui/button.tsx": "export {};" }),
    ).toEqual({
      "components/ui/button.tsx": "export {};",
    });
    expect(normalizeCss("  :root { --radius: 0.5rem; }  ")).toBe(
      ":root { --radius: 0.5rem; }",
    );
    expect(normalizeCss("   ")).toBeUndefined();
  });

  test("requires https public registry URLs without credentials", () => {
    expect(
      validateRegistryUrl(
        "https://ui.shadcn.com/r/styles/new-york-v4/card.json",
      ),
    ).toBe("https://ui.shadcn.com/r/styles/new-york-v4/card.json");
    expect(() =>
      validateRegistryUrl("http://ui.shadcn.com/card.json"),
    ).toThrow();
    expect(() =>
      validateRegistryUrl("https://user:pass@example.com/card.json"),
    ).toThrow();
    expect(() =>
      validateRegistryUrl("https://127.0.0.1/secret.json"),
    ).toThrow();
    expect(() =>
      validateRegistryUrl("https://169.254.169.254/latest/meta-data"),
    ).toThrow();
    expect(() => validateRegistryUrl("https://localhost/item.json")).toThrow();
    expect(() => validateRegistryUrl("https://[::1]/item.json")).toThrow();
    expect(() => validateRegistryUrl("https://10.0.0.5/item.json")).toThrow();
  });
});

describe("import scanning and runtime detection", () => {
  test("ignores TypeScript type-only imports and comments", () => {
    const source = `
      // import { Fake } from "fake-comment-pkg";
      import type { VariantProps } from "class-variance-authority";
      import { useState } from "react";
      import { motion } from "framer-motion";
      import { Button } from "@/components/ui/button";
      export type X = VariantProps<any>;
      export default () => <Button>{String(Boolean(useState && motion))}</Button>;
    `;
    expect(scanImports(source)).toEqual([
      "react",
      "framer-motion",
      "@/components/ui/button",
    ]);
  });

  test("detects missing virtual files and shadcn theme heuristics", () => {
    const source = `
      import { Button } from "@/components/ui/button";
      import { motion } from "framer-motion";
      export const meta = {
        title: "Test",
        dependencies: { "framer-motion": "12" },
      };
      export default () => <Button>{String(Boolean(motion))}</Button>;
    `;
    expect(extractSourceDependencies(source)).toEqual({
      "framer-motion": "12",
    });
    expect(collectPreviewImports(source)).toEqual({
      packages: ["framer-motion"],
      aliases: ["@/components/ui/button"],
      missingFiles: ["@/components/ui/button"],
    });
    expect(hasExternalRuntime({ source })).toBe(true);
    expect(shouldUseShadcnTheme({ source })).toBe(true);
    expect(resolvedPackageMap({ source })).toEqual({ "framer-motion": "12" });
  });

  test("keeps built-in previews on local fast path", () => {
    const source = `
      import { useState } from "react";
      import { Check } from "lucide-react";
      export default () => <Check className={String(useState)} />;
    `;
    expect(hasExternalRuntime({ source })).toBe(false);
    expect(shouldUseShadcnTheme({ source })).toBe(false);
  });

  test("resolves relative and registry alias paths inside virtual files", () => {
    const files = {
      "components/ui/button.tsx": "export const Button = () => null;",
      "lib/utils.ts": "export const cn = () => '';",
    };
    expect(
      resolveVirtualModulePath("components/ui/dialog.tsx", "./button", files),
    ).toBe("components/ui/button.tsx");
    expect(
      resolveVirtualModulePath(
        "components/ui/dialog.tsx",
        "@/registry/new-york-v4/ui/button",
        files,
      ),
    ).toBe("components/ui/button.tsx");
    expect(resolveVirtualModulePath("preview.tsx", "@/lib/utils", files)).toBe(
      "lib/utils.ts",
    );
  });

  test("extracts dependencies, shadcn, shadcnTheme, and css directly from meta", () => {
    const source = `
      export const meta = {
        title: "File-first card",
        tags: ["shadcn"],
        dependencies: {
          "framer-motion": "^12.0.0",
          "recharts": "latest",
        },
        shadcn: ["button", "dialog"],
        shadcnTheme: true,
        css: \`
          :root {
            --primary: oklch(0.55 0.22 264);
          }
        \`,
      };
      export default () => <div />;
    `;
    expect(extractSourceDependencies(source)).toEqual({
      "framer-motion": "^12.0.0",
      recharts: "latest",
    });
    expect(extractSourceShadcn(source)).toEqual(["button", "dialog"]);
    expect(extractSourceShadcnTheme(source)).toBe(true);
    expect(extractSourceCss(source)).toContain(
      "--primary: oklch(0.55 0.22 264)",
    );
  });

  test("blocks private, loopback, mapped IPv4, hex mapped IPv4, CGNAT, and IPv6 ULA addresses", () => {
    expect(isBlockedIp("127.0.0.1")).toBe(true);
    expect(isBlockedIp("::ffff:127.0.0.1")).toBe(true);
    expect(isBlockedIp("::ffff:7f00:1")).toBe(true);
    expect(isBlockedIp("::127.0.0.1")).toBe(true);
    expect(isBlockedIp("100.64.0.1")).toBe(true);
    expect(isBlockedIp("fd12:3456::1")).toBe(true);
    expect(isBlockedIp("10.2.3.4")).toBe(true);
    expect(isBlockedIp("93.184.216.34")).toBe(false);
  });

  test("parses unquoted keys in meta.dependencies and ignores imports inside strings", () => {
    const source = `
      export const meta = {
        title: "Unquoted deps",
        dependencies: {
          recharts: "^2.15.0",
          "framer-motion": "12",
        },
      };
      const example = 'ok;import { Fake } from "fake-pkg";';
      export default () => <pre>{example}</pre>;
    `;
    expect(extractSourceDependencies(source)).toEqual({
      "framer-motion": "12",
      recharts: "^2.15.0",
    });
    expect(scanImports(source)).toEqual([]);
    expect(scanImports('import x from "pkg\\u002fsub";')).toEqual(["pkg/sub"]);
  });
});
