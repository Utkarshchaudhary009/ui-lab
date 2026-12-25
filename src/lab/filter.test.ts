import { describe, expect, test } from "bun:test";
import {
  applyPreviewFilters,
  filterPreviews,
  parsePreviewFilters,
} from "./filter";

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

describe("parsePreviewFilters and applyPreviewFilters", () => {
  test("parses q, tag aliases, and mine", () => {
    expect(parsePreviewFilters(new URLSearchParams(""))).toEqual({
      query: "",
      tags: [],
      mine: false,
    });
    expect(
      parsePreviewFilters(
        new URLSearchParams("q=hero+card&tag=Landing&tags=hero,card&mine=1"),
      ),
    ).toEqual({
      query: "hero card",
      tags: ["landing", "hero", "card"],
      mine: true,
    });
    expect(parsePreviewFilters(new URLSearchParams("mine=0"))).toEqual({
      query: "",
      tags: [],
      mine: false,
    });
    expect(() =>
      parsePreviewFilters(new URLSearchParams("mine=maybe")),
    ).toThrow("mine must be true or false");
  });

  test("filters by all tags, query, and ownership", () => {
    const owned = [
      {
        id: "hero",
        title: "Hero",
        description: "Landing header",
        tags: ["landing", "hero"],
        ownerId: "user_a",
      },
      {
        id: "pricing",
        title: "Pricing",
        tags: ["pricing", "card"],
        ownerId: "user_b",
      },
      {
        id: "public",
        title: "Public",
        tags: ["landing", "sample"],
      },
    ];
    const filters = parsePreviewFilters(
      new URLSearchParams("q=landing&tag=landing,hero&mine=true"),
    );
    expect(
      applyPreviewFilters(owned, filters, { userId: "user_a" }).map(
        (entry) => entry.id,
      ),
    ).toEqual(["hero"]);
    expect(
      applyPreviewFilters(
        owned,
        parsePreviewFilters(new URLSearchParams("tag=landing")),
        { userId: "user_a" },
      ).map((entry) => entry.id),
    ).toEqual(["hero", "public"]);
    expect(() =>
      applyPreviewFilters(
        owned,
        parsePreviewFilters(new URLSearchParams("mine=true")),
        { userId: null },
      ),
    ).toThrow("Sign in required");
  });
});
