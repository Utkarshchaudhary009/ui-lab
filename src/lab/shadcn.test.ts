import { describe, expect, test } from "bun:test";
import {
  FALLBACK_SHADCN_CATALOG,
  fetchShadcnCatalog,
  normalizeRegistryFilePath,
  registryItemUrl,
  registryTargetFromAlias,
  resolveRegistryItems,
  rewriteRegistryImports,
} from "./shadcn";

const DIALOG_FIXTURE = {
  name: "dialog",
  dependencies: ["cn", "radix-ui"],
  files: [
    {
      path: "registry/new-york-v4/ui/dialog.tsx",
      type: "registry:ui",
      content: `import * as React from "react";
import { cn } from "cn";
import { XIcon } from "lucide-react";
import { Dialog as DialogPrimitive } from "radix-ui";
import { Button } from "@/registry/new-york-v4/ui/button";

export function Dialog() {
  return <DialogPrimitive.Root><Button><XIcon className={cn("h-4")} /></Button></DialogPrimitive.Root>;
}
`,
    },
  ],
};

const BUTTON_FIXTURE = {
  name: "button",
  dependencies: ["cn", "radix-ui"],
  files: [
    {
      path: "registry/new-york-v4/ui/button.tsx",
      type: "registry:ui",
      content: `import { cva } from "class-variance-authority";
import { cn } from "cn";
import { Slot } from "radix-ui";

export const buttonVariants = cva("inline-flex");
export function Button(props: any) {
  return <Slot.Root className={cn(buttonVariants())} {...props} />;
}
`,
    },
  ],
};

describe("shadcn registry resolver", () => {
  test("normalizes registry file paths and rewrites style aliases", () => {
    expect(
      normalizeRegistryFilePath({
        path: "registry/new-york-v4/ui/button.tsx",
      }),
    ).toBe("components/ui/button.tsx");
    expect(
      normalizeRegistryFilePath({
        path: "registry/new-york-v4/lib/utils.ts",
      }),
    ).toBe("lib/utils.ts");
    expect(
      normalizeRegistryFilePath({
        path: "ui/badge.tsx",
      }),
    ).toBe("components/ui/badge.tsx");
    expect(
      rewriteRegistryImports(
        'import { Button } from "@/registry/new-york-v4/ui/button";',
      ),
    ).toBe('import { Button } from "@/components/ui/button";');
    expect(registryTargetFromAlias("@/components/ui/dialog")).toBe("dialog");
    expect(registryTargetFromAlias("@/registry/new-york-v4/ui/button")).toBe(
      "button",
    );
    expect(registryTargetFromAlias("@/lib/utils")).toBe("utils");
    expect(registryTargetFromAlias("recharts")).toBeNull();
  });

  test("recursively resolves undeclared source imports and npm dependencies", async () => {
    const requested: string[] = [];
    const mockFetch = (async (input: string | URL | Request) => {
      const url = String(input);
      requested.push(url);
      if (url.endsWith("/dialog.json")) {
        return new Response(JSON.stringify(DIALOG_FIXTURE), { status: 200 });
      }
      if (url.endsWith("/button.json")) {
        return new Response(JSON.stringify(BUTTON_FIXTURE), { status: 200 });
      }
      return new Response("not found", { status: 404 });
    }) as typeof fetch;

    const bundle = await resolveRegistryItems(["dialog"], {
      fetchImpl: mockFetch,
    });

    expect(bundle.items).toEqual(["dialog", "button"]);
    expect(requested).toEqual([
      registryItemUrl("dialog"),
      registryItemUrl("button"),
    ]);
    expect(Object.keys(bundle.files)).toEqual([
      "components/ui/button.tsx",
      "components/ui/dialog.tsx",
    ]);
    expect(bundle.files["components/ui/dialog.tsx"]).toContain(
      '"@/components/ui/button"',
    );
    expect(bundle.dependencies).toEqual({
      "class-variance-authority": "latest",
      cn: "latest",
      "radix-ui": "latest",
    });
    expect(bundle.shadcnTheme).toBe(true);
  });

  test("rejects invalid component names, non-https URLs, and private redirects", async () => {
    expect(() => registryItemUrl("../etc/passwd")).toThrow();
    expect(() => registryItemUrl("http://example.com/item.json")).toThrow();
    const redirectFetch = (async () =>
      new Response(null, {
        status: 302,
        headers: { location: "https://127.0.0.1/secret.json" },
      })) as unknown as typeof fetch;
    await expect(
      resolveRegistryItems(["https://example.com/item.json"], {
        fetchImpl: redirectFetch,
      }),
    ).rejects.toThrow("Registry host is not allowed");

    await expect(
      resolveRegistryItems(["https://rebind.example.com/item.json"], {
        fetchImpl: (async () =>
          new Response("{}", { status: 200 })) as unknown as typeof fetch,
        assertPublicUrl: async () => {
          throw new Error("Registry host resolves to a blocked IP");
        },
      }),
    ).rejects.toThrow("blocked IP");
  });

  test("falls back to curated catalog when registry index fails", async () => {
    const mockFetch = (async () =>
      new Response("boom", { status: 503 })) as unknown as typeof fetch;
    const catalog = await fetchShadcnCatalog(mockFetch);
    expect(catalog.length).toBe(FALLBACK_SHADCN_CATALOG.length);
    expect(catalog.some((item) => item.name === "button")).toBe(true);
  });
});
