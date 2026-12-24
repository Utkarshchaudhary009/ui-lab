import { describe, expect, test } from "bun:test";
import { embedHash, parseRoute, previewHash } from "./route";

describe("parseRoute", () => {
  test("empty and root hashes open the gallery", () => {
    expect(parseRoute("")).toEqual({ name: "gallery" });
    expect(parseRoute("#/")).toEqual({ name: "gallery" });
  });

  test("preview and embed routes parse ids", () => {
    expect(parseRoute("#/p/pricing-card")).toEqual({
      name: "preview",
      id: "pricing-card",
    });
    expect(parseRoute("#/embed/pricing-card")).toEqual({
      name: "embed",
      id: "pricing-card",
    });
    expect(parseRoute("#/p/pricing-card/")).toEqual({
      name: "preview",
      id: "pricing-card",
    });
  });

  test("bad routes become not-found", () => {
    expect(parseRoute("#/nope")).toEqual({ name: "not-found" });
    expect(parseRoute("#/p/Bad_ID")).toEqual({ name: "not-found" });
    expect(parseRoute("#/p/%E0%A4%A")).toEqual({ name: "not-found" });
    expect(parseRoute("#main")).toEqual({ name: "not-found" });
  });

  test("hash builders round-trip", () => {
    expect(parseRoute(previewHash("pricing-card"))).toEqual({
      name: "preview",
      id: "pricing-card",
    });
    expect(parseRoute(embedHash("pricing-card"))).toEqual({
      name: "embed",
      id: "pricing-card",
    });
  });
});
