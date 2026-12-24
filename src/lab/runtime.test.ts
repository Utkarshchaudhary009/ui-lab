import { describe, expect, test } from "bun:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { compilePreview } from "./runtime";

describe("compilePreview", () => {
  test("compiles TSX with meta and renders output", async () => {
    const module = await compilePreview(`import { useState } from "react";
import { Check } from "lucide-react";

export const meta = {
  title: "Pricing card",
  tags: ["marketing"],
};

export default function Pricing() {
  const [label] = useState("Pro plan");
  return (
    <div className="p-6">
      <h2>{label}</h2>
      <Check className="h-4 w-4" data-testid="icon" />
    </div>
  );
}
`);
    expect(module.meta).toEqual({
      title: "Pricing card",
      tags: ["marketing"],
    });
    const html = renderToStaticMarkup(createElement(module.default));
    expect(html).toContain("Pro plan");
    expect(html).toContain("p-6");
    expect(html).toContain('data-testid="icon"');
  });

  test("supports classic JSX fragments and default exports without types", async () => {
    const module = await compilePreview(`export default () => (
  <>
    <span className="text-sm">One</span>
    <span className="font-semibold">Two</span>
  </>
);`);
    const html = renderToStaticMarkup(createElement(module.default));
    expect(html).toContain("One");
    expect(html).toContain("Two");
  });

  test("rejects unsupported imports with a clear error", async () => {
    await expect(
      compilePreview(
        'import chart from "chart.js"; export default () => <div>{String(chart)}</div>;',
      ),
    ).rejects.toThrow('Unsupported import "chart.js"');
  });

  test("rejects a missing default component and syntax errors", async () => {
    await expect(
      compilePreview("export const meta = { title: 'None' };"),
    ).rejects.toThrow("must default-export a React component");
    await expect(
      compilePreview("export default function Broken( {"),
    ).rejects.toThrow("Could not compile preview");
  });
});
