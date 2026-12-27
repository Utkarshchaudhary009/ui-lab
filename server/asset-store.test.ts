import { describe, expect, test } from "bun:test";
import {
  formatBytes,
  LabError,
  MAX_ASSET_BYTES,
  MAX_ASSETS_PER_PREVIEW,
  makeAssetId,
  normalizeAssetFilename,
  normalizeContentType,
  validateAssetId,
} from "../src/lab/core";
import { createMemoryAssetStore } from "./asset-store";

describe("asset helpers", () => {
  test("validates ids, filenames, content types, and sizes", () => {
    expect(validateAssetId("hero-a1b2c3d4.png")).toBe("hero-a1b2c3d4.png");
    expect(() => validateAssetId("../secret")).toThrow(LabError);
    expect(() => validateAssetId("a..b")).toThrow(LabError);
    expect(normalizeAssetFilename("/tmp/dir/Hero Banner.PNG")).toBe(
      "Hero Banner.PNG",
    );
    expect(normalizeAssetFilename("C:\\pics\\logo.svg")).toBe("logo.svg");
    expect(normalizeContentType(undefined, "hero.png")).toBe("image/png");
    expect(normalizeContentType("application/octet-stream", "report.pdf")).toBe(
      "application/pdf",
    );
    expect(normalizeContentType("image/webp; charset=utf-8", "x")).toBe(
      "image/webp",
    );
    expect(makeAssetId("Hero Banner.PNG", "ABCD1234")).toBe(
      "hero-banner-abcd1234.png",
    );
    expect(formatBytes(512)).toBe("512 B");
    expect(formatBytes(2048)).toBe("2.0 KB");
    expect(formatBytes(2 * 1024 * 1024)).toBe("2.0 MB");
  });
});

describe("createMemoryAssetStore", () => {
  test("uploads, lists, downloads, removes, and clears by preview", async () => {
    const store = createMemoryAssetStore();
    const bytes = new Uint8Array([137, 80, 78, 71]);
    const a = await store.upload({
      previewId: "card",
      filename: "hero.png",
      data: bytes,
      ownerId: "user-1",
    });
    const b = await store.upload({
      previewId: "card",
      filename: "spec.pdf",
      data: new Uint8Array([37, 80, 68, 70]),
    });
    await store.upload({
      previewId: "other",
      filename: "keep.txt",
      data: new Uint8Array([65, 66]),
    });

    expect(a.contentType).toBe("image/png");
    expect(b.contentType).toBe("application/pdf");
    expect((await store.list("card")).map((item) => item.id)).toEqual([
      a.id,
      b.id,
    ]);
    const got = await store.get("card", a.id);
    expect(Array.from(got.data)).toEqual([137, 80, 78, 71]);

    await store.remove("card", a.id);
    expect((await store.list("card")).map((item) => item.id)).toEqual([b.id]);
    expect(await store.removeAllForPreview("card")).toBe(1);
    expect(await store.list("card")).toEqual([]);
    expect((await store.list("other")).length).toBe(1);
  });

  test("rejects empty, oversized, and over-limit uploads", async () => {
    const store = createMemoryAssetStore();
    await expect(
      store.upload({
        previewId: "card",
        filename: "empty.png",
        data: new Uint8Array([]),
      }),
    ).rejects.toThrow("empty");
    await expect(
      store.upload({
        previewId: "card",
        filename: "huge.bin",
        data: new Uint8Array(MAX_ASSET_BYTES + 1),
      }),
    ).rejects.toThrow("4 MB");

    for (let i = 0; i < MAX_ASSETS_PER_PREVIEW; i += 1) {
      await store.upload({
        previewId: "full",
        filename: `f${i}.txt`,
        data: new Uint8Array([i]),
      });
    }
    await expect(
      store.upload({
        previewId: "full",
        filename: "extra.txt",
        data: new Uint8Array([1]),
      }),
    ).rejects.toThrow("at most 20");
  });
});
