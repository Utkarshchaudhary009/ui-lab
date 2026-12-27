import { describe, expect, test } from "bun:test";
import {
  computeRevisionHash,
  isExpiredUnsaved,
  normalizeMessage,
  normalizeRetentionDays,
  type PreviewRevision,
  resolveRevisionRef,
} from "./core";

function rev(version: number, hash: string): PreviewRevision {
  return {
    previewId: "card",
    version,
    rev: hash,
    title: `Card v${version}`,
    tags: [],
    source: `export default () => <div>${version}</div>;`,
    createdAt: "2026-12-01T00:00:00.000Z",
  };
}

describe("versioning and retention helpers", () => {
  test("computes deterministic 7-char hex revision hashes", () => {
    const a = computeRevisionHash({
      previewId: "card",
      version: 1,
      title: "Card",
      tags: ["ui"],
      source: "export default () => <div />;",
    });
    const b = computeRevisionHash({
      previewId: "card",
      version: 1,
      title: "Card",
      tags: ["ui"],
      source: "export default () => <div />;",
    });
    const c = computeRevisionHash({
      previewId: "card",
      version: 2,
      title: "Card",
      tags: ["ui"],
      source: "export default () => <div />;",
    });
    expect(a).toMatch(/^[a-f0-9]{7}$/);
    expect(a).toBe(b);
    expect(a).not.toBe(c);
  });

  test("resolves HEAD, relative refs, version numbers, and hash prefixes", () => {
    const revisions = [rev(1, "aaaa111"), rev(2, "aaaa222"), rev(3, "bbbb333")];
    expect(resolveRevisionRef("HEAD", revisions, 3).version).toBe(3);
    expect(resolveRevisionRef("head^", revisions, 3).version).toBe(2);
    expect(resolveRevisionRef("HEAD~2", revisions, 3).version).toBe(1);
    expect(resolveRevisionRef("v2", revisions, 3).version).toBe(2);
    expect(resolveRevisionRef("1", revisions, 3).version).toBe(1);
    expect(resolveRevisionRef("bbbb", revisions, 3).version).toBe(3);
    expect(resolveRevisionRef("aaaa2", revisions, 3).version).toBe(2);
    expect(() => resolveRevisionRef("aaaa", revisions, 3)).toThrow(
      "Ambiguous revision ref",
    );
    expect(() => resolveRevisionRef("HEAD~9", revisions, 3)).toThrow(
      "Revision not found",
    );
    expect(() => resolveRevisionRef("bad!ref", revisions, 3)).toThrow(
      "Invalid revision ref",
    );
  });

  test("expires only unsaved previews older than retention days", () => {
    const nowMs = Date.parse("2026-12-31T00:00:00.000Z");
    expect(
      isExpiredUnsaved(
        { saved: false, updatedAt: "2026-12-01T00:00:00.000Z" },
        nowMs,
        30,
      ),
    ).toBe(true);
    expect(
      isExpiredUnsaved(
        { saved: false, updatedAt: "2026-12-02T00:00:00.000Z" },
        nowMs,
        30,
      ),
    ).toBe(false);
    expect(
      isExpiredUnsaved(
        { saved: true, updatedAt: "2025-01-01T00:00:00.000Z" },
        nowMs,
        30,
      ),
    ).toBe(false);
    expect(
      isExpiredUnsaved({ updatedAt: "2026-11-01T00:00:00.000Z" }, nowMs, 30),
    ).toBe(true);
  });

  test("normalizes messages and retention days", () => {
    expect(normalizeMessage("  fix   spacing  ")).toBe("fix spacing");
    expect(normalizeMessage("   ")).toBeUndefined();
    expect(() => normalizeMessage("x".repeat(121))).toThrow("120 characters");
    expect(normalizeRetentionDays(undefined)).toBe(30);
    expect(normalizeRetentionDays("14")).toBe(14);
    expect(() => normalizeRetentionDays(0)).toThrow("between 1 and 3650");
    expect(() => normalizeRetentionDays(2.5)).toThrow("between 1 and 3650");
  });
});
