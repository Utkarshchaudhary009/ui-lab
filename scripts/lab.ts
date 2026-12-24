import {
  createPreview,
  deletePreview,
  listPreviews,
  type PreviewSummary,
  renamePreview,
} from "./lab-store";

const DEV_URL = process.env.UI_LAB_URL ?? "http://localhost:5173";

function previewUrl(id: string): string {
  return `${DEV_URL}/#/p/${id}`;
}

function usage(): void {
  console.log(`UI Lab — manage preview components from the terminal

Usage:
  bun run lab list [--json]
  bun run lab new <title> [--tags a,b]
  bun run lab rename <id> <new title>
  bun run lab rm <id>
  bun run lab open <id>

Previews live in previews/<id>.tsx. A preview file default-exports a React
component and may export "meta" with title, description, and tags.`);
}

function formatPreview(preview: PreviewSummary): string {
  const tags = preview.tags.length > 0 ? `  [${preview.tags.join(", ")}]` : "";
  return `${preview.id.padEnd(28)} ${preview.title}${tags}`;
}

export function splitArgs(argv: string[]): {
  positional: string[];
  flags: Map<string, string>;
} {
  const positional: string[] = [];
  const flags = new Map<string, string>();
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (!arg) {
      continue;
    }
    if (arg === "--json") {
      flags.set("json", "true");
      continue;
    }
    if (arg === "--tags") {
      const value = argv[index + 1];
      if (value === undefined) {
        throw new Error("--tags needs a value");
      }
      flags.set("tags", value);
      index += 1;
      continue;
    }
    if (arg.startsWith("--tags=")) {
      flags.set("tags", arg.slice("--tags=".length));
      continue;
    }
    if (arg === "--help" || arg === "-h") {
      flags.set("help", "true");
      continue;
    }
    if (arg === "--") {
      positional.push(...argv.slice(index + 1));
      break;
    }
    if (arg.startsWith("-")) {
      throw new Error(`Unknown option: ${arg}`);
    }
    positional.push(arg);
  }
  return { positional, flags };
}

async function main(): Promise<void> {
  const { positional, flags } = splitArgs(process.argv.slice(2));
  const [command, ...rest] = positional;

  if (!command || command === "help" || flags.has("help")) {
    usage();
    return;
  }

  if (command === "list" || command === "ls") {
    const previews = await listPreviews();
    if (flags.has("json")) {
      console.log(JSON.stringify(previews, null, 2));
      return;
    }
    if (previews.length === 0) {
      console.log(
        'No previews yet. Create one with: bun run lab new "Hero section"',
      );
      return;
    }
    for (const preview of previews) {
      console.log(formatPreview(preview));
    }
    return;
  }

  if (command === "new") {
    const title = rest.join(" ");
    if (!title) {
      throw new Error(
        'Missing title. Example: bun run lab new "Pricing card" --tags pricing,card',
      );
    }
    const preview = await createPreview({ title, tags: flags.get("tags") });
    console.log(`Created ${preview.file}`);
    console.log(`Open ${previewUrl(preview.id)}`);
    return;
  }

  if (command === "rename" || command === "mv") {
    const [id, ...titleParts] = rest;
    const title = titleParts.join(" ");
    if (!id || !title) {
      throw new Error("Usage: bun run lab rename <id> <new title>");
    }
    const preview = await renamePreview(id, title);
    console.log(`Renamed to ${preview.file}`);
    return;
  }

  if (command === "rm" || command === "delete") {
    const [id] = rest;
    if (!id) {
      throw new Error("Usage: bun run lab rm <id>");
    }
    const preview = await deletePreview(id);
    console.log(`Deleted ${preview.file}`);
    return;
  }

  if (command === "open") {
    const [id] = rest;
    if (!id) {
      throw new Error("Usage: bun run lab open <id>");
    }
    console.log(previewUrl(id));
    return;
  }

  throw new Error(`Unknown command: ${command}`);
}

if (import.meta.main) {
  main().catch((error: unknown) => {
    const message = error instanceof Error ? error.message : String(error);
    console.error(message);
    process.exit(1);
  });
}
