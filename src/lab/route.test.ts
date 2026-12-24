import { describe, expect, test } from "bun:test";
import { embedPath, parseRoute, previewPath } from "./route";

describe("parseRoute", () => {
  test("root paths and hashes open the gallery", () => {
    expect(parseRoute("/")).toEqual({ name: "gallery" });
    expect(parseRoute("/", "#/")).toEqual({ name: "gallery" });
    expect(parseRoute("/index.html")).toEqual({ name: "gallery" });
    expect(parseRoute("/", "")).toEqual({ name: "gallery" });
  });

  test("preview and embed paths parse ids", () => {
    expect(parseRoute("/p/pricing-card")).toEqual({
      name: "preview",
      id: "pricing-card",
    });
    expect(parseRoute("/embed/pricing-card")).toEqual({
      name: "embed",
      id: "pricing-card",
    });
    expect(parseRoute("/p/pricing-card/")).toEqual({
      name: "preview",
      id: "pricing-card",
    });
  });

  test("legacy hash routes still parse", () => {
    expect(parseRoute("/", "#/p/pricing-card")).toEqual({
      name: "preview",
      id: "pricing-card",
    });
    expect(parseRoute("/", "#/embed/pricing-card")).toEqual({
      name: "embed",
      id: "pricing-card",
    });
  });

  test("bad routes become not-found", () => {
    expect(parseRoute("/nope")).toEqual({ name: "not-found" });
    expect(parseRoute("/p/Bad_ID")).toEqual({ name: "not-found" });
    expect(parseRoute("/p/%E0%A4%A")).toEqual({ name: "not-found" });
    expect(parseRoute("/", "#main")).toEqual({ name: "not-found" });
  });

  test("path builders round-trip", () => {
    expect(parseRoute(previewPath("pricing-card"))).toEqual({
      name: "preview",
      id: "pricing-card",
    });
    expect(parseRoute(embedPath("pricing-card"))).toEqual({
      name: "embed",
      id: "pricing-card",
    });
  });
});
