import { describe, expect, test } from "bun:test";
import { splitArgs } from "./lab";

describe("splitArgs", () => {
  test("parses positionals and known flags", () => {
    expect(splitArgs(["new", "Hero", "section", "--tags", "a,b"])).toEqual({
      positional: ["new", "Hero", "section"],
      flags: new Map([["tags", "a,b"]]),
    });
  });

  test("rejects unknown options", () => {
    expect(() => splitArgs(["new", "Banner", "--tag", "hero"])).toThrow(
      "Unknown option: --tag",
    );
    expect(() => splitArgs(["list", "--jsno"])).toThrow(
      "Unknown option: --jsno",
    );
  });

  test("double dash ends option parsing", () => {
    expect(splitArgs(["new", "--", "--not-a-flag"])).toEqual({
      positional: ["new", "--not-a-flag"],
      flags: new Map(),
    });
  });
});
