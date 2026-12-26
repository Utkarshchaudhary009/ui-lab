import { afterEach, describe, expect, test } from "bun:test";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { humanizeId, slugify } from "../src/lab/text";
import {
  createPreview,
  deletePreview,
  getPreview,
  LabError,
  listPreviews,
  normalizeTags,
  normalizeTitle,
  parsePreviewMeta,
  previewPath,
  publishPreview,
  renamePreview,
  templateFor,
  updatePreview,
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

  test("persists, updates, clears, renames, and deletes library sidecars", async () => {
    const dir = await tempDir();
    const created = await createPreview(
      {
        title: "Shadcn Card",
        source: `export const meta = { title: "Shadcn Card" }; export default () => <div />;`,
        dependencies: { "framer-motion": "^12.0.0" },
        files: {
          "components/ui/button.tsx": "export const Button = () => null;",
        },
        css: ":root { --radius: 0.5rem; }",
        shadcnTheme: true,
      },
      dir,
    );
    expect(created.dependencies).toEqual({ "framer-motion": "^12.0.0" });
    expect(created.fileCount).toBe(1);
    expect(created.shadcnTheme).toBe(true);

    const record = await getPreview(created.id, dir);
    expect(record.files).toEqual({
      "components/ui/button.tsx": "export const Button = () => null;",
    });
    expect(record.css).toBe(":root { --radius: 0.5rem; }");

    const renamed = await renamePreview(created.id, "Motion Card", dir);
    expect(renamed.id).toBe("motion-card");
    const moved = await getPreview("motion-card", dir);
    expect(moved.dependencies).toEqual({ "framer-motion": "^12.0.0" });
    expect(moved.shadcnTheme).toBe(true);

    const cleared = await updatePreview(
      "motion-card",
      { dependencies: {}, files: {}, css: "", shadcnTheme: false },
      dir,
    );
    expect(cleared.dependencies).toBeUndefined();
    expect(cleared.files).toBeUndefined();
    expect(cleared.css).toBeUndefined();
    expect(cleared.shadcnTheme).toBeUndefined();
    await deletePreview("motion-card", dir);
  });

  test("reads dependencies, css, and shadcnTheme directly from TSX meta without sidecar", async () => {
    const dir = await tempDir();
    const source = `
      export const meta = {
        title: "Self Contained",
        dependencies: { "framer-motion": "12" },
        shadcnTheme: true,
        css: ":root { --radius: 1rem; }",
      };
      export default () => <div />;
    `;
    const published = await publishPreview({ source }, dir);
    expect(published.dependencies).toEqual({ "framer-motion": "12" });
    expect(published.shadcnTheme).toBe(true);
    expect(published.css).toBe(":root { --radius: 1rem; }");

    const updated = await updatePreview(
      published.id,
      {
        source: `
          export const meta = {
            title: "Self Contained",
            dependencies: { recharts: "2.15.0" },
          };
          export default () => <div />;
        `,
      },
      dir,
    );
    expect(updated.dependencies).toEqual({ recharts: "2.15.0" });
    expect(updated.shadcnTheme).toBeUndefined();

    const cleared = await updatePreview(
      published.id,
      { dependencies: {}, css: "", shadcnTheme: false },
      dir,
    );
    expect(cleared.dependencies).toBeUndefined();
    expect(cleared.css).toBeUndefined();
    expect(cleared.shadcnTheme).toBeUndefined();
  });
});
