import { describe, expect, test } from "bun:test";
import { LabError } from "../src/lab/core";
import { createGitHubStore } from "./github-store";

type FakeOptions = {
  conflictOnce?: boolean;
  failPutStatus?: number;
};

function fakeGitHub(options: FakeOptions = {}) {
  let content: string | undefined;
  let currentSha: string | undefined;
  let shaCounter = 0;
  let conflictOnce = options.conflictOnce ?? false;
  let putCalls = 0;
  const messages: string[] = [];

  const fetchImpl = (async (
    input: string | URL | Request,
    init?: RequestInit,
  ) => {
    const url = String(input);
    const method = init?.method ?? "GET";
    if (
      !url.startsWith(
        "https://api.github.com/repos/owner/repo/contents/lab.json",
      )
    ) {
      throw new Error(`Unexpected URL: ${url}`);
    }
    if (method === "GET") {
      if (content === undefined) {
        return Response.json({ message: "Not Found" }, { status: 404 });
      }
      const wrapped = Buffer.from(content, "utf8")
        .toString("base64")
        .replace(/(.{60})/g, "$1\n");
      return Response.json({
        content: wrapped,
        encoding: "base64",
        sha: currentSha,
      });
    }
    if (method === "PUT") {
      putCalls += 1;
      if (options.failPutStatus) {
        return Response.json(
          { message: "upstream exploded" },
          { status: options.failPutStatus },
        );
      }
      const body = JSON.parse(String(init?.body)) as {
        content: string;
        sha?: string;
        branch: string;
        message: string;
      };
      if (body.branch !== "lab-data") {
        return Response.json({ message: "branch missing" }, { status: 422 });
      }
      if (conflictOnce) {
        conflictOnce = false;
        return Response.json(
          { message: "sha does not match current contents" },
          { status: 409 },
        );
      }
      if (content !== undefined && body.sha !== currentSha) {
        return Response.json({ message: "sha mismatch" }, { status: 409 });
      }
      content = Buffer.from(body.content, "base64").toString("utf8");
      shaCounter += 1;
      currentSha = `sha-${shaCounter}`;
      messages.push(body.message);
      return Response.json({ content: { sha: currentSha } }, { status: 200 });
    }
    throw new Error(`Unexpected method: ${method}`);
  }) as typeof fetch;

  return {
    store: createGitHubStore({
      repo: "owner/repo",
      branch: "lab-data",
      fetchImpl,
    }),
    state: () => ({ content, sha: currentSha }),
    putCalls: () => putCalls,
    messages,
  };
}

const SOURCE = `export const meta = {
  title: "Pricing card",
  description: "Plans",
  tags: ["marketing", "card"],
};

export default function Pricing() {
  return <div className="p-6">Pricing</div>;
}
`;

describe("createGitHubStore", () => {
  test("starts empty and creates records with metadata from source", async () => {
    const fake = fakeGitHub();
    expect(await fake.store.list()).toEqual([]);
    await expect(fake.store.get("missing")).rejects.toThrow(
      "Preview not found",
    );

    const created = await fake.store.create({ source: SOURCE });
    expect(created.id).toBe("pricing-card");
    expect(created.title).toBe("Pricing card");
    expect(created.description).toBe("Plans");
    expect(created.tags).toEqual(["marketing", "card"]);
    expect(created.source).toBe(SOURCE);
    expect(created.createdAt).toBe(created.updatedAt);

    const listed = await fake.store.list();
    expect(listed).toEqual([
      {
        id: "pricing-card",
        title: "Pricing card",
        description: "Plans",
        tags: ["marketing", "card"],
        file: "previews/pricing-card.tsx",
        updatedAt: created.updatedAt,
        version: 1,
        saved: false,
      },
    ]);
    expect(await fake.store.get("pricing-card")).toEqual(created);
    expect(fake.messages).toEqual(["lab: create Pricing card"]);
  });

  test("creates unique ids, explicit ids, and templates", async () => {
    const fake = fakeGitHub();
    const first = await fake.store.create({
      title: "Pricing Card",
      tags: "a,b",
    });
    const second = await fake.store.create({ title: "Pricing Card" });
    expect(first.id).toBe("pricing-card");
    expect(first.source).toContain('title: "Pricing Card"');
    expect(first.source).toContain("previews/pricing-card.tsx");
    expect(second.id).toBe("pricing-card-2");

    const explicit = await fake.store.create({
      id: "hero",
      title: "Hero Banner",
      description: "Top of page",
      tags: ["landing"],
    });
    expect(explicit.id).toBe("hero");
    expect(explicit.description).toBe("Top of page");
    expect(explicit.tags).toEqual(["landing"]);
    expect(explicit.source).toContain('description: "Top of page"');

    await expect(
      fake.store.create({ id: "hero", title: "Again" }),
    ).rejects.toThrow("Preview already exists: hero");
    await expect(fake.store.create({ title: "" })).rejects.toThrow(
      "Title is required",
    );
    await expect(
      fake.store.create({ source: "export default () => <div />;" }),
    ).rejects.toThrow("Title is required");
    await expect(
      fake.store.create({ id: "Bad_ID", title: "Bad" }),
    ).rejects.toThrow("Invalid preview id");
    await expect(
      fake.store.create({ title: "Too big", source: "x".repeat(200_001) }),
    ).rejects.toThrow("200,000 characters or fewer");
  });

  test("updates source, metadata, title in source, and clears description", async () => {
    const fake = fakeGitHub();
    const created = await fake.store.create({ source: SOURCE });
    const nextSource = SOURCE.replace("Pricing</div>", "Plans</div>").replace(
      '"Pricing card"',
      '"Pricing v2"',
    );
    const updated = await fake.store.update(created.id, {
      source: nextSource,
      tags: ["billing"],
      description: "New description",
    });
    expect(updated.title).toBe("Pricing v2");
    expect(updated.tags).toEqual(["billing"]);
    expect(updated.description).toBe("New description");
    expect(updated.source).toContain("Plans</div>");
    expect(updated.createdAt).toBe(created.createdAt);

    const renamed = await fake.store.update(created.id, {
      title: "Renamed Card",
    });
    expect(renamed.title).toBe("Renamed Card");
    expect(renamed.source).toContain('title: "Renamed Card"');
    expect(renamed.tags).toEqual(["billing"]);

    const cleared = await fake.store.update(created.id, { description: "" });
    expect(cleared.description).toBeUndefined();
    expect("description" in cleared).toBe(false);

    const sourceOnly = await fake.store.update(created.id, {
      source: `export const meta = { title: "From Source" };\nexport default () => <div />;`,
    });
    expect(sourceOnly.title).toBe("From Source");
    expect(sourceOnly.source).toContain('title: "From Source"');

    await expect(
      fake.store.update("missing", { title: "Nope" }),
    ).rejects.toThrow("Preview not found");
  });

  test("deletes records and retries on conflict", async () => {
    const fake = fakeGitHub({ conflictOnce: true });
    const created = await fake.store.create({ title: "Race Card" });
    expect(fake.putCalls()).toBe(2);
    const removed = await fake.store.remove(created.id);
    expect(removed.id).toBe(created.id);
    expect(await fake.store.list()).toEqual([]);
    await expect(fake.store.remove(created.id)).rejects.toThrow(
      "Preview not found",
    );
  });

  test("maps GitHub failures to LabError without hiding detail", async () => {
    const fake = fakeGitHub({ failPutStatus: 500 });
    await expect(fake.store.create({ title: "Broken" })).rejects.toThrow(
      /Preview store write failed: upstream exploded/,
    );
    try {
      await fake.store.create({ title: "Broken" });
    } catch (error) {
      expect(error).toBeInstanceOf(LabError);
      expect((error as LabError).status).toBe(502);
    }
  });

  test("tracks revisions, restores, saves, and prunes", async () => {
    const fake = fakeGitHub();
    await fake.store.create({
      id: "hero",
      title: "Hero",
      source: "export default () => <h1>v1</h1>;",
    });
    await fake.store.update("hero", {
      source: "export default () => <h1>v2</h1>;",
      message: "v2",
    });
    const revisions = await fake.store.listRevisions("hero");
    expect(revisions.map((r) => r.version)).toEqual([2, 1]);
    const restored = await fake.store.restoreRevision("hero", "v1");
    expect(restored.version).toBe(3);
    expect(restored.source).toContain("v1");
    const saved = await fake.store.setSaved("hero", true);
    expect(saved.saved).toBe(true);
    const pruned = await fake.store.prune({
      olderThanDays: 1,
      now: new Date(Date.now() + 10 * 86_400_000),
    });
    expect(pruned.deleted).toEqual([]);
    await fake.store.setSaved("hero", false);
    const prunedAfterUnsave = await fake.store.prune({
      olderThanDays: 1,
      now: new Date(Date.now() + 10 * 86_400_000),
    });
    expect(prunedAfterUnsave.deleted.map((item) => item.id)).toEqual(["hero"]);
  });
});
