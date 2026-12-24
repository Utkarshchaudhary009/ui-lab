import { describe, expect, test } from "bun:test";
import { splitArgs } from "./lab";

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
    expect(() => splitArgs(["new", "Banner", "--tag", "hero"])).toThrow(
      "Unknown option: --tag",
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
});
