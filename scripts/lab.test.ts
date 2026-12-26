import { describe, expect, test } from "bun:test";
import { listSearchParams, splitArgs } from "./lab";

describe("splitArgs", () => {
  test("parses positionals and known flags", () => {
    expect(splitArgs(["new", "Hero", "section", "--tags", "a,b"])).toEqual({
      positional: ["new", "Hero", "section"],
      flags: new Map([["tags", "a,b"]]),
    });
  });

  test("parses publish flags with separate and equals values", () => {
    expect(
      splitArgs([
        "publish",
        "card.tsx",
        "--title",
        "Pricing card",
        "--id=card",
        "--tags=marketing,card",
        "--json",
      ]),
    ).toEqual({
      positional: ["publish", "card.tsx"],
      flags: new Map([
        ["title", "Pricing card"],
        ["id", "card"],
        ["tags", "marketing,card"],
        ["json", "true"],
      ]),
    });
  });

  test("rejects unknown and missing option values", () => {
    expect(() => splitArgs(["new", "Banner", "--nope", "hero"])).toThrow(
      "Unknown option: --nope",
    );
    expect(() => splitArgs(["list", "--jsno"])).toThrow(
      "Unknown option: --jsno",
    );
    expect(() => splitArgs(["publish", "card.tsx", "--title"])).toThrow(
      "--title needs a value",
    );
  });

  test("double dash ends option parsing", () => {
    expect(splitArgs(["new", "--", "--not-a-flag"])).toEqual({
      positional: ["new", "--not-a-flag"],
      flags: new Map(),
    });
  });

  test("builds remote list search and filter params", () => {
    const { positional, flags } = splitArgs([
      "list",
      "--search",
      "hero card",
      "--tag",
      "landing,hero",
      "--mine",
      "--json",
    ]);
    expect(positional).toEqual(["list"]);
    const params = listSearchParams(flags);
    expect(params.get("q")).toBe("hero card");
    expect(params.get("tag")).toBe("landing,hero");
    expect(params.get("mine")).toBe("true");
    expect(params.toString()).toBe("q=hero+card&tag=landing%2Chero&mine=true");
  });

  test("supports query and tags aliases for list", () => {
    const { flags } = splitArgs(["list", "--q", "form", "--tags", "auth"]);
    const params = listSearchParams(flags);
    expect(params.get("q")).toBe("form");
    expect(params.get("tag")).toBe("auth");
    expect(params.has("mine")).toBe(false);
  });

  test("parses repeatable library flags and shadcn theme flag", () => {
    const { positional, flags } = splitArgs([
      "publish",
      "modal.tsx",
      "--dep",
      "framer-motion@12",
      "--dep",
      "recharts",
      "--shadcn",
      "button",
      "--shadcn",
      "dialog",
      "--shadcn-theme",
      "--css",
      "theme.css",
      "--attach",
      "lib/utils.ts=./utils.ts",
    ]);
    expect(positional).toEqual(["publish", "modal.tsx"]);
    expect(flags.get("dep")).toBe("framer-motion@12,recharts");
    expect(flags.get("shadcn")).toBe("button,dialog");
    expect(flags.get("shadcn-theme")).toBe("true");
    expect(flags.get("css")).toBe("theme.css");
    expect(flags.get("attach")).toBe("lib/utils.ts=./utils.ts");
  });
});
