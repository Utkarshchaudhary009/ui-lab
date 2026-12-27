import { afterEach, describe, expect, test } from "bun:test";
import { mkdtemp, readFile, rm, utimes } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { humanizeId, slugify } from "../src/lab/text";
import {
  createPreview,
  deleteAsset,
  deletePreview,
  getAsset,
  getPreview,
  getRevision,
  LabError,
  listAssets,
  listPreviews,
  listRevisions,
  normalizeTags,
  normalizeTitle,
  parsePreviewMeta,
  previewPath,
  prunePreviews,
  publishPreview,
  renamePreview,
  restoreRevision,
  setSaved,
  templateFor,
  updatePreview,
  uploadAsset,
} from "./lab-store";

const dirs: string[] = [];

async function tempDir(): Promise<string> {
  const dir = await mkdtemp(path.join(tmpdir(), "ui-lab-test-"));
  dirs.push(dir);
  return dir;
}

afterEach(async () => {
  await Promise.all(
    dirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })),
  );
});

describe("text helpers", () => {
  test("slugify makes safe kebab ids", () => {
    expect(slugify("Hero Section!")).toBe("hero-section");
    expect(slugify("  Café  Menu  ")).toBe("cafe-menu");
    expect(slugify("$$$")).toBe("preview");
    expect(slugify("a".repeat(100)).length).toBeLessThanOrEqual(48);
  });

  test("humanizeId converts slug to words", () => {
    expect(humanizeId("pricing-card")).toBe("Pricing Card");
    expect(humanizeId("hero")).toBe("Hero");
  });
});

describe("input validation", () => {
  test("normalizeTitle trims and rejects bad input", () => {
    expect(normalizeTitle("  Pricing   card ")).toBe("Pricing card");
    expect(() => normalizeTitle("   ")).toThrow(LabError);
    expect(() => normalizeTitle("x".repeat(81))).toThrow(LabError);
    expect(() => normalizeTitle(42)).toThrow(LabError);
  });

  test("normalizeTags accepts strings or lists and dedupes", () => {
    expect(normalizeTags("Pricing, card , pricing")).toEqual([
      "pricing",
      "card",
    ]);
    expect(normalizeTags(["Hero", " hero "])).toEqual(["hero"]);
    expect(normalizeTags(undefined)).toEqual([]);
    expect(() => normalizeTags(12)).toThrow(LabError);
  });

  test("previewPath rejects traversal and bad ids", () => {
    expect(() => previewPath("../escape")).toThrow(LabError);
    expect(() => previewPath("Upper")).toThrow(LabError);
    expect(() => previewPath("")).toThrow(LabError);
    expect(previewPath("pricing-card")).toEndWith(
      path.join("previews", "pricing-card.tsx"),
    );
  });
});

describe("preview store CRUD", () => {
  test("creates, lists, renames, and deletes previews", async () => {
    const dir = await tempDir();

    const created = await createPreview(
      { title: "Pricing Card", tags: "pricing, card" },
      dir,
    );
    expect(created.id).toBe("pricing-card");
    expect(created.tags).toEqual(["pricing", "card"]);
    expect(created.file).toBe(path.join("previews", "pricing-card.tsx"));

    const source = await readFile(previewPath(created.id, dir), "utf8");
    expect(source).toContain('title: "Pricing Card"');
    expect(source).toContain('tags: ["pricing", "card"]');

    const listed = await listPreviews(dir);
    expect(listed.map((preview) => preview.id)).toEqual(["pricing-card"]);

    const renamed = await renamePreview(created.id, "Hero Banner", dir);
    expect(renamed.id).toBe("hero-banner");
    expect(renamed.title).toBe("Hero Banner");
    const renamedSource = await readFile(previewPath(renamed.id, dir), "utf8");
    expect(renamedSource).toContain('title: "Hero Banner"');
    expect(renamedSource).toContain('tags: ["pricing", "card"]');
    expect(await listPreviews(dir)).toHaveLength(1);

    await deletePreview(renamed.id, dir);
    expect(await listPreviews(dir)).toEqual([]);
    await expect(deletePreview(renamed.id, dir)).rejects.toThrow(
      "Preview not found",
    );
  });

  test("duplicate titles get unique ids", async () => {
    const dir = await tempDir();
    const first = await createPreview({ title: "Card" }, dir);
    const second = await createPreview({ title: "Card" }, dir);
    const third = await createPreview({ title: "Card" }, dir);
    expect(first.id).toBe("card");
    expect(second.id).toBe("card-2");
    expect(third.id).toBe("card-3");
  });

  test("concurrent creates never collide", async () => {
    const dir = await tempDir();
    const created = await Promise.all(
      Array.from({ length: 8 }, () =>
        createPreview({ title: "Race Check" }, dir),
      ),
    );
    expect(new Set(created.map((preview) => preview.id)).size).toBe(8);
    expect(await listPreviews(dir)).toHaveLength(8);
  });

  test("renaming to the same slug updates in place", async () => {
    const dir = await tempDir();
    const created = await createPreview({ title: "Slug Temp" }, dir);
    const renamed = await renamePreview(created.id, "Slug Temp", dir);
    expect(renamed.id).toBe(created.id);
    expect(await listPreviews(dir)).toHaveLength(1);
  });

  test("parsePreviewMeta extracts title, description, and tags", () => {
    const source = `export const meta = {
  title: "Pricing \\"card\\"",
  description: 'Plan picker',
  tags: ["marketing", "card"],
};`;
    expect(parsePreviewMeta(source, "pricing")).toEqual({
      title: 'Pricing "card"',
      description: "Plan picker",
      tags: ["marketing", "card"],
    });
    expect(
      parsePreviewMeta("export default () => null;", "hero-banner"),
    ).toEqual({
      title: "Hero Banner",
      description: undefined,
      tags: [],
    });
  });

  test("rejects invalid ids and malformed templates stay typed", async () => {
    const dir = await tempDir();
    await expect(createPreview({ title: "" }, dir)).rejects.toThrow(LabError);
    const template = templateFor("demo", 'He said "hi"', ["a"]);
    expect(template).toContain('title: "He said \\"hi\\""');
    expect(template).toContain("previews/demo.tsx");
  });

  test("persists description in templates and lists it", async () => {
    const dir = await tempDir();
    const created = await createPreview(
      { title: "Described", description: "Plans and billing" },
      dir,
    );
    expect(created.description).toBe("Plans and billing");
    const record = await getPreview(created.id, dir);
    expect(record.source).toContain('description: "Plans and billing"');
    expect(record.description).toBe("Plans and billing");
    expect((await listPreviews(dir))[0]?.description).toBe("Plans and billing");
    await expect(getPreview("missing", dir)).rejects.toThrow(
      "Preview not found: missing",
    );
  });

  test("publishes source files and updates them in place", async () => {
    const dir = await tempDir();
    const source = `export const meta = { title: "Published Card", tags: ["card"] };\nexport default () => <div>One</div>;`;
    const created = await publishPreview({ source }, dir);
    expect(created.id).toBe("published-card");
    expect(created.tags).toEqual(["card"]);

    const updated = await publishPreview(
      {
        id: "published-card",
        title: "Renamed Publish",
        source: `export const meta = { title: "Published Card", tags: ["card"] };\nexport default () => <div>Two</div>;`,
      },
      dir,
    );
    expect(updated.id).toBe("published-card");
    expect(updated.title).toBe("Renamed Publish");
    expect(updated.source).toContain('title: "Renamed Publish"');
    expect(updated.source).toContain("Two");
    expect(await listPreviews(dir)).toHaveLength(1);

    const edited = await updatePreview(
      "published-card",
      {
        title: "Edited Card",
        source: `export const meta = { title: "Renamed Publish" };\nexport default () => <div>Three</div>;`,
      },
      dir,
    );
    expect(edited.title).toBe("Edited Card");
    expect(edited.source).toContain("Three");
    expect(edited.source).toContain('title: "Edited Card"');
  });

  test("tracks local revisions, restores versions, saves, and prunes old unsaved files", async () => {
    const dir = await tempDir();
    await publishPreview(
      {
        id: "card",
        source: `export const meta = { title: "Card" };\nexport default () => <div>v1</div>;`,
        message: "Initial",
      },
      dir,
    );
    await publishPreview(
      {
        id: "card",
        source: `export const meta = { title: "Card" };\nexport default () => <div>v2</div>;`,
        message: "Update",
      },
      dir,
    );
    const revisions = await listRevisions("card", dir);
    expect(revisions.map((r) => r.version)).toEqual([2, 1]);
    expect((await getRevision("card", "HEAD~1", dir)).source).toContain("v1");

    const restored = await restoreRevision("card", "v1", {}, dir);
    expect(restored.version).toBe(3);
    expect(restored.source).toContain("v1");

    const saved = await setSaved("card", true, dir);
    expect(saved.saved).toBe(true);

    await createPreview({ id: "old", title: "Old" }, dir);
    const oldTime = new Date(Date.now() - 40 * 86_400_000);
    await utimes(previewPath("old", dir), oldTime, oldTime);
    await utimes(previewPath("card", dir), oldTime, oldTime);

    const dryRun = await prunePreviews(
      { olderThanDays: 30, dryRun: true },
      dir,
    );
    expect(dryRun.deleted.map((item) => item.id)).toEqual(["old"]);
    expect(await listPreviews(dir)).toHaveLength(2);

    const pruned = await prunePreviews({ olderThanDays: 30 }, dir);
    expect(pruned.deleted.map((item) => item.id)).toEqual(["old"]);
    expect((await listPreviews(dir)).map((item) => item.id)).toEqual(["card"]);
  });

  test("stores linked local assets, moves on rename, and deletes on preview delete and prune", async () => {
    const dir = await tempDir();
    await createPreview({ id: "card", title: "Card" }, dir);
    const asset = await uploadAsset(
      {
        previewId: "card",
        filename: "logo.png",
        data: new Uint8Array([1, 2, 3, 4]),
      },
      dir,
    );
    await updatePreview(
      "card",
      {
        source: `export const meta = { title: "Card", tags: [] };\nexport default () => <img src="/api/lab/previews/card/assets/${asset.id}" />;`,
      },
      dir,
    );
    expect((await listAssets("card", dir)).map((item) => item.id)).toEqual([
      asset.id,
    ]);
    const got = await getAsset("card", asset.id, dir);
    expect(Array.from(got.data)).toEqual([1, 2, 3, 4]);

    const renamed = await renamePreview("card", "Hero Card", dir);
    expect(renamed.id).toBe("hero-card");
    expect((await getPreview("hero-card", dir)).source).toContain(
      `/api/lab/previews/hero-card/assets/${asset.id}`,
    );
    expect((await getPreview("hero-card", dir)).source).not.toContain(
      `/api/lab/previews/card/assets/${asset.id}`,
    );
    expect((await listAssets("card", dir)).length).toBe(0);
    expect((await listAssets("hero-card", dir)).length).toBe(1);

    await deleteAsset("hero-card", asset.id, dir);
    expect((await listAssets("hero-card", dir)).length).toBe(0);

    await uploadAsset(
      {
        previewId: "hero-card",
        filename: "banner.webp",
        data: new Uint8Array([9, 8, 7]),
      },
      dir,
    );
    await deletePreview("hero-card", dir);
    expect(await listAssets("hero-card", dir)).toEqual([]);

    await createPreview({ id: "expiring", title: "Expiring" }, dir);
    await uploadAsset(
      {
        previewId: "expiring",
        filename: "doc.pdf",
        data: new Uint8Array([37, 80, 68, 70]),
      },
      dir,
    );
    const oldTime = new Date(Date.now() - 40 * 86_400_000);
    await utimes(previewPath("expiring", dir), oldTime, oldTime);
    await prunePreviews({ olderThanDays: 30 }, dir);
    expect(await listAssets("expiring", dir)).toEqual([]);
  });
});
