type DiffOp = {
  kind: "equal" | "delete" | "insert";
  line: string;
  oldLine: number;
  newLine: number;
};

function splitLines(text: string): string[] {
  if (!text) {
    return [];
  }
  const normalized = text.replace(/\r\n/g, "\n");
  const lines = normalized.split("\n");
  if (lines.length > 0 && lines[lines.length - 1] === "") {
    lines.pop();
  }
  return lines;
}

function fallbackOps(oldLines: string[], newLines: string[]): DiffOp[] {
  let prefix = 0;
  const maxPrefix = Math.min(oldLines.length, newLines.length);
  while (prefix < maxPrefix && oldLines[prefix] === newLines[prefix]) {
    prefix += 1;
  }
  let suffix = 0;
  const maxSuffix = Math.min(
    oldLines.length - prefix,
    newLines.length - prefix,
  );
  while (
    suffix < maxSuffix &&
    oldLines[oldLines.length - 1 - suffix] ===
      newLines[newLines.length - 1 - suffix]
  ) {
    suffix += 1;
  }
  const ops: DiffOp[] = [];
  for (let i = 0; i < prefix; i += 1) {
    ops.push({
      kind: "equal",
      line: oldLines[i] ?? "",
      oldLine: i + 1,
      newLine: i + 1,
    });
  }
  for (let i = prefix; i < oldLines.length - suffix; i += 1) {
    ops.push({
      kind: "delete",
      line: oldLines[i] ?? "",
      oldLine: i + 1,
      newLine: prefix + 1,
    });
  }
  for (let i = prefix; i < newLines.length - suffix; i += 1) {
    ops.push({
      kind: "insert",
      line: newLines[i] ?? "",
      oldLine: oldLines.length - suffix + 1,
      newLine: i + 1,
    });
  }
  for (let i = 0; i < suffix; i += 1) {
    const oldIndex = oldLines.length - suffix + i;
    const newIndex = newLines.length - suffix + i;
    ops.push({
      kind: "equal",
      line: oldLines[oldIndex] ?? "",
      oldLine: oldIndex + 1,
      newLine: newIndex + 1,
    });
  }
  return ops;
}

function diffOps(oldLines: string[], newLines: string[]): DiffOp[] {
  const m = oldLines.length;
  const n = newLines.length;
  if (m * n > 4_000_000) {
    return fallbackOps(oldLines, newLines);
  }
  const width = n + 1;
  const dp = new Int32Array((m + 1) * width);
  for (let i = m - 1; i >= 0; i -= 1) {
    for (let j = n - 1; j >= 0; j -= 1) {
      if (oldLines[i] === newLines[j]) {
        dp[i * width + j] = (dp[(i + 1) * width + (j + 1)] ?? 0) + 1;
      } else {
        const down = dp[(i + 1) * width + j] ?? 0;
        const right = dp[i * width + (j + 1)] ?? 0;
        dp[i * width + j] = Math.max(down, right);
      }
    }
  }
  const ops: DiffOp[] = [];
  let i = 0;
  let j = 0;
  while (i < m && j < n) {
    if (oldLines[i] === newLines[j]) {
      ops.push({
        kind: "equal",
        line: oldLines[i] ?? "",
        oldLine: i + 1,
        newLine: j + 1,
      });
      i += 1;
      j += 1;
    } else if (
      (dp[(i + 1) * width + j] ?? 0) >= (dp[i * width + (j + 1)] ?? 0)
    ) {
      ops.push({
        kind: "delete",
        line: oldLines[i] ?? "",
        oldLine: i + 1,
        newLine: j + 1,
      });
      i += 1;
    } else {
      ops.push({
        kind: "insert",
        line: newLines[j] ?? "",
        oldLine: i + 1,
        newLine: j + 1,
      });
      j += 1;
    }
  }
  while (i < m) {
    ops.push({
      kind: "delete",
      line: oldLines[i] ?? "",
      oldLine: i + 1,
      newLine: j + 1,
    });
    i += 1;
  }
  while (j < n) {
    ops.push({
      kind: "insert",
      line: newLines[j] ?? "",
      oldLine: i + 1,
      newLine: j + 1,
    });
    j += 1;
  }
  return ops;
}

export function unifiedDiff(
  oldText: string,
  newText: string,
  options: { fromLabel?: string; toLabel?: string; context?: number } = {},
): string {
  const fromLabel = options.fromLabel ?? "a";
  const toLabel = options.toLabel ?? "b";
  const context = options.context ?? 3;
  const oldLines = splitLines(oldText);
  const newLines = splitLines(newText);
  const ops = diffOps(oldLines, newLines);
  const changedIndices: number[] = [];
  for (let idx = 0; idx < ops.length; idx += 1) {
    if (ops[idx]?.kind !== "equal") {
      changedIndices.push(idx);
    }
  }
  if (changedIndices.length === 0) {
    return "";
  }
  const ranges: Array<[number, number]> = [];
  for (const idx of changedIndices) {
    const start = Math.max(0, idx - context);
    const end = Math.min(ops.length - 1, idx + context);
    const last = ranges[ranges.length - 1];
    if (last && start <= last[1] + 1) {
      last[1] = Math.max(last[1], end);
    } else {
      ranges.push([start, end]);
    }
  }
  const output: string[] = [`--- ${fromLabel}`, `+++ ${toLabel}`];
  for (const [start, end] of ranges) {
    const slice = ops.slice(start, end + 1);
    const first = slice[0];
    if (!first) {
      continue;
    }
    const oldStart = slice.some((op) => op.kind !== "insert")
      ? first.oldLine
      : first.oldLine - 1;
    const newStart = slice.some((op) => op.kind !== "delete")
      ? first.newLine
      : first.newLine - 1;
    const oldCount = slice.filter((op) => op.kind !== "insert").length;
    const newCount = slice.filter((op) => op.kind !== "delete").length;
    output.push(`@@ -${oldStart},${oldCount} +${newStart},${newCount} @@`);
    for (const op of slice) {
      const prefix =
        op.kind === "insert" ? "+" : op.kind === "delete" ? "-" : " ";
      output.push(`${prefix}${op.line}`);
    }
  }
  return `${output.join("\n")}\n`;
}

export type DiffableRevision = {
  version: number;
  rev: string;
  title: string;
  description?: string;
  tags: string[];
  source: string;
};

function metaBlock(revision: DiffableRevision): string {
  const lines = [`title: ${revision.title}`];
  if (revision.description) {
    lines.push(`description: ${revision.description}`);
  }
  if (revision.tags.length > 0) {
    lines.push(`tags: ${revision.tags.join(", ")}`);
  }
  return `${lines.join("\n")}\n`;
}

export function diffRevisions(
  previewId: string,
  fromRev: DiffableRevision,
  toRev: DiffableRevision,
): string {
  const fromLabel = `${previewId}@v${fromRev.version} (${fromRev.rev})`;
  const toLabel = `${previewId}@v${toRev.version} (${toRev.rev})`;
  const parts: string[] = [];
  const metaDiff = unifiedDiff(metaBlock(fromRev), metaBlock(toRev), {
    fromLabel: `${fromLabel} meta`,
    toLabel: `${toLabel} meta`,
  });
  if (metaDiff) {
    parts.push(metaDiff);
  }
  const sourceDiff = unifiedDiff(fromRev.source, toRev.source, {
    fromLabel,
    toLabel,
  });
  if (sourceDiff) {
    parts.push(sourceDiff);
  }
  return parts.join("\n");
}
