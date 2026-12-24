import { describe, expect, test } from "bun:test";
import { filterPreviews } from "./filter";

const entries = [
  { id: "pricing-card", title: "Pricing Card", tags: ["marketing", "card"] },
  {
    id: "sign-in-form",
    title: "Sign-in Form",
    description: "Email and password",
    tags: ["auth"],
  },
  { id: "hero", title: "Hero Banner", tags: [] },
];

describe("filterPreviews", () => {
  test("empty query keeps everything", () => {
    expect(filterPreviews(entries, "   ")).toHaveLength(3);
  });

  test("matches title, id, description, and tags", () => {
    expect(filterPreviews(entries, "pricing").map((entry) => entry.id)).toEqual(
      ["pricing-card"],
    );
    expect(filterPreviews(entries, "auth").map((entry) => entry.id)).toEqual([
      "sign-in-form",
    ]);
    expect(
      filterPreviews(entries, "password").map((entry) => entry.id),
    ).toEqual(["sign-in-form"]);
    expect(filterPreviews(entries, "hero").map((entry) => entry.id)).toEqual([
      "hero",
    ]);
  });

  test("requires all query tokens to match", () => {
    expect(
      filterPreviews(entries, "marketing card").map((entry) => entry.id),
    ).toEqual(["pricing-card"]);
    expect(filterPreviews(entries, "marketing auth")).toEqual([]);
  });
});
