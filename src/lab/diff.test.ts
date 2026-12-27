import { describe, expect, test } from "bun:test";
import { diffRevisions, unifiedDiff } from "./diff";

describe("unifiedDiff", () => {
  test("returns empty string when content matches", () => {
    expect(unifiedDiff("a\nb\n", "a\nb\n")).toBe("");
    expect(unifiedDiff("", "")).toBe("");
  });

  test("formats additions, deletions, and context", () => {
    const before = "line 1\nline 2\nline 3\nline 4\n";
    const after = "line 1\nline two\nline 3\nline 4\nline 5\n";
    const diff = unifiedDiff(before, after, {
      fromLabel: "v1",
      toLabel: "v2",
      context: 1,
    });
    expect(diff).toContain("--- v1");
    expect(diff).toContain("+++ v2");
    expect(diff).toContain("-line 2");
    expect(diff).toContain("+line two");
    expect(diff).toContain("+line 5");
  });

  test("includes metadata-only changes in diffRevisions", () => {
    const base = {
      version: 1,
      rev: "aaaa111",
      title: "Card",
      description: "Old desc",
      tags: ["ui"],
      source: "export default () => <div />;",
    };
    const next = {
      ...base,
      version: 2,
      rev: "bbbb222",
      title: "Card v2",
      tags: ["ui", "billing"],
    };
    const diff = diffRevisions("card", base, next);
    expect(diff).toContain("--- card@v1 (aaaa111) meta");
    expect(diff).toContain("-title: Card");
    expect(diff).toContain("+title: Card v2");
    expect(diff).toContain("-tags: ui");
    expect(diff).toContain("+tags: ui, billing");
    expect(diff).not.toContain("export default");
  });
});
