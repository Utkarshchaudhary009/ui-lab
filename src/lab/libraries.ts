import { LabError } from "./errors.js";

export type PreviewDependencies = Record<string, string>;
export type PreviewFiles = Record<string, string>;
export type PreviewStack = "blank" | "shadcn" | "motion" | "recharts";

export const BUILTIN_IMPORTS = new Set([
  "react",
  "react/jsx-runtime",
  "react/jsx-dev-runtime",
  "react-dom",
  "react-dom/client",
  "lucide-react",
]);

export const MAX_DEPENDENCIES = 32;
export const MAX_FILES = 30;
export const MAX_FILE_LENGTH = 100_000;
export const MAX_TOTAL_FILES_LENGTH = 400_000;
export const MAX_CSS_LENGTH = 50_000;

export const REACT_VERSION = "19.3.1";
export const LUCIDE_VERSION = "1.96.0";

const PACKAGE_NAME_PATTERN =
  /^(?:@[a-z0-9][a-z0-9._-]*\/)?[a-z0-9][a-z0-9._-]*$/;
const VERSION_SPEC_PATTERN = /^[a-zA-Z0-9._\-^~+*=|<> ]{1,64}$/;
const ALLOWED_FILE_EXTENSIONS = new Set([
  ".ts",
  ".tsx",
  ".js",
  ".jsx",
  ".mjs",
  ".css",
  ".json",
]);
const MODULE_EXTENSIONS = [
  ".tsx",
  ".ts",
  ".jsx",
  ".js",
  ".mjs",
  ".css",
  ".json",
];

export const SHADCN_THEME_CSS = `@custom-variant dark (&:is(.dark *));

@theme inline {
  --color-background: var(--background);
  --color-foreground: var(--foreground);
  --color-card: var(--card);
  --color-card-foreground: var(--card-foreground);
  --color-popover: var(--popover);
  --color-popover-foreground: var(--popover-foreground);
  --color-primary: var(--primary);
  --color-primary-foreground: var(--primary-foreground);
  --color-secondary: var(--secondary);
  --color-secondary-foreground: var(--secondary-foreground);
  --color-muted: var(--muted);
  --color-muted-foreground: var(--muted-foreground);
  --color-accent: var(--accent);
  --color-accent-foreground: var(--accent-foreground);
  --color-destructive: var(--destructive);
  --color-destructive-foreground: var(--destructive-foreground);
  --color-border: var(--border);
  --color-input: var(--input);
  --color-ring: var(--ring);
  --color-chart-1: var(--chart-1);
  --color-chart-2: var(--chart-2);
  --color-chart-3: var(--chart-3);
  --color-chart-4: var(--chart-4);
  --color-chart-5: var(--chart-5);
  --color-sidebar: var(--sidebar);
  --color-sidebar-foreground: var(--sidebar-foreground);
  --color-sidebar-primary: var(--sidebar-primary);
  --color-sidebar-primary-foreground: var(--sidebar-primary-foreground);
  --color-sidebar-accent: var(--sidebar-accent);
  --color-sidebar-accent-foreground: var(--sidebar-accent-foreground);
  --color-sidebar-border: var(--sidebar-border);
  --color-sidebar-ring: var(--sidebar-ring);
  --radius-sm: calc(var(--radius) - 4px);
  --radius-md: calc(var(--radius) - 2px);
  --radius-lg: var(--radius);
  --radius-xl: calc(var(--radius) + 4px);
}

:root {
  --radius: 0.625rem;
  --background: oklch(1 0 0);
  --foreground: oklch(0.145 0 0);
  --card: oklch(1 0 0);
  --card-foreground: oklch(0.145 0 0);
  --popover: oklch(1 0 0);
  --popover-foreground: oklch(0.145 0 0);
  --primary: oklch(0.205 0 0);
  --primary-foreground: oklch(0.985 0 0);
  --secondary: oklch(0.97 0 0);
  --secondary-foreground: oklch(0.205 0 0);
  --muted: oklch(0.97 0 0);
  --muted-foreground: oklch(0.556 0 0);
  --accent: oklch(0.97 0 0);
  --accent-foreground: oklch(0.205 0 0);
  --destructive: oklch(0.577 0.245 27.325);
  --destructive-foreground: oklch(0.985 0 0);
  --border: oklch(0.922 0 0);
  --input: oklch(0.922 0 0);
  --ring: oklch(0.708 0 0);
  --chart-1: oklch(0.646 0.222 41.116);
  --chart-2: oklch(0.6 0.118 184.704);
  --chart-3: oklch(0.398 0.07 227.392);
  --chart-4: oklch(0.828 0.189 84.429);
  --chart-5: oklch(0.769 0.188 70.08);
  --sidebar: oklch(0.985 0 0);
  --sidebar-foreground: oklch(0.145 0 0);
  --sidebar-primary: oklch(0.205 0 0);
  --sidebar-primary-foreground: oklch(0.985 0 0);
  --sidebar-accent: oklch(0.97 0 0);
  --sidebar-accent-foreground: oklch(0.205 0 0);
  --sidebar-border: oklch(0.922 0 0);
  --sidebar-ring: oklch(0.708 0 0);
}

.dark {
  --background: oklch(0.145 0 0);
  --foreground: oklch(0.985 0 0);
  --card: oklch(0.205 0 0);
  --card-foreground: oklch(0.985 0 0);
  --popover: oklch(0.205 0 0);
  --popover-foreground: oklch(0.985 0 0);
  --primary: oklch(0.922 0 0);
  --primary-foreground: oklch(0.205 0 0);
  --secondary: oklch(0.269 0 0);
  --secondary-foreground: oklch(0.985 0 0);
  --muted: oklch(0.269 0 0);
  --muted-foreground: oklch(0.708 0 0);
  --accent: oklch(0.269 0 0);
  --accent-foreground: oklch(0.985 0 0);
  --destructive: oklch(0.704 0.191 22.216);
  --destructive-foreground: oklch(0.985 0 0);
  --border: oklch(1 0 0 / 10%);
  --input: oklch(1 0 0 / 15%);
  --ring: oklch(0.556 0 0);
  --chart-1: oklch(0.488 0.243 264.376);
  --chart-2: oklch(0.696 0.17 162.48);
  --chart-3: oklch(0.769 0.188 70.08);
  --chart-4: oklch(0.627 0.265 303.9);
  --chart-5: oklch(0.645 0.246 16.439);
  --sidebar: oklch(0.205 0 0);
  --sidebar-foreground: oklch(0.985 0 0);
  --sidebar-primary: oklch(0.488 0.243 264.376);
  --sidebar-primary-foreground: oklch(0.985 0 0);
  --sidebar-accent: oklch(0.269 0 0);
  --sidebar-accent-foreground: oklch(0.985 0 0);
  --sidebar-border: oklch(1 0 0 / 10%);
  --sidebar-ring: oklch(0.556 0 0);
}

@layer base {
  * {
    @apply border-border outline-ring/50;
  }
  body {
    @apply bg-background text-foreground;
  }
}

@keyframes lab-enter {
  from {
    opacity: 0;
    transform: translate(-50%, -48%) scale(0.96);
  }
  to {
    opacity: 1;
    transform: translate(-50%, -50%) scale(1);
  }
}

@keyframes lab-fade-in {
  from {
    opacity: 0;
  }
  to {
    opacity: 1;
  }
}

[data-state="open"].animate-in {
  animation: lab-fade-in 150ms ease-out;
}
`;

export type LibraryPreset = {
  name: string;
  version: string;
  description: string;
};

export const POPULAR_LIBRARIES: readonly LibraryPreset[] = [
  {
    name: "framer-motion",
    version: "latest",
    description: "Animations & gestures",
  },
  {
    name: "recharts",
    version: "latest",
    description: "Composable SVG charts",
  },
  {
    name: "clsx",
    version: "latest",
    description: "Conditional classNames",
  },
  {
    name: "tailwind-merge",
    version: "latest",
    description: "Merge Tailwind classes",
  },
  {
    name: "class-variance-authority",
    version: "latest",
    description: "Typed component variants",
  },
  {
    name: "radix-ui",
    version: "latest",
    description: "Accessible UI primitives",
  },
  {
    name: "cn",
    version: "latest",
    description: "shadcn class helper",
  },
  {
    name: "sonner",
    version: "latest",
    description: "Toast notifications",
  },
  {
    name: "date-fns",
    version: "latest",
    description: "Date formatting utilities",
  },
  {
    name: "canvas-confetti",
    version: "latest",
    description: "Celebration particles",
  },
];

export type StackPreset = {
  id: PreviewStack;
  label: string;
  description: string;
  dependencies?: PreviewDependencies;
  shadcnTheme?: boolean;
  shadcn?: string[];
};

export const STACK_PRESETS: readonly StackPreset[] = [
  {
    id: "blank",
    label: "Tailwind",
    description: "React + lucide-react",
  },
  {
    id: "shadcn",
    label: "shadcn/ui",
    description: "Theme tokens + Button & Card",
    shadcnTheme: true,
    shadcn: ["button", "card", "badge"],
    dependencies: {
      "class-variance-authority": "latest",
      cn: "latest",
      "radix-ui": "latest",
    },
  },
  {
    id: "motion",
    label: "Motion",
    description: "framer-motion animations",
    dependencies: { "framer-motion": "latest" },
  },
  {
    id: "recharts",
    label: "Charts",
    description: "recharts data viz",
    dependencies: { recharts: "latest" },
  },
];

export function isValidPackageName(name: string): boolean {
  if (!name || name.length > 214) {
    return false;
  }
  return PACKAGE_NAME_PATTERN.test(name);
}

export function isValidVersionSpec(version: string): boolean {
  if (!version) {
    return false;
  }
  return VERSION_SPEC_PATTERN.test(version);
}

export function parsePackageSpec(raw: string): {
  name: string;
  version: string;
} {
  const trimmed = raw.trim();
  if (!trimmed) {
    throw new LabError("Package name is required", 400);
  }
  const atIndex = trimmed.startsWith("@")
    ? trimmed.indexOf("@", 1)
    : trimmed.indexOf("@");
  const name = (atIndex > 0 ? trimmed.slice(0, atIndex) : trimmed).trim();
  const version = (atIndex > 0 ? trimmed.slice(atIndex + 1) : "latest").trim();
  if (!isValidPackageName(name)) {
    throw new LabError(`Invalid package name: ${JSON.stringify(name)}`, 400);
  }
  const normalizedVersion = version || "latest";
  if (!isValidVersionSpec(normalizedVersion)) {
    throw new LabError(
      `Invalid version for "${name}": ${JSON.stringify(normalizedVersion)}`,
      400,
    );
  }
  return { name, version: normalizedVersion };
}

export function packageNameFromSpecifier(specifier: string): string | null {
  const trimmed = specifier.trim();
  if (
    !trimmed ||
    trimmed.startsWith(".") ||
    trimmed.startsWith("/") ||
    trimmed.startsWith("@/") ||
    trimmed.startsWith("~/") ||
    trimmed.startsWith("http://") ||
    trimmed.startsWith("https://") ||
    trimmed.startsWith("data:") ||
    trimmed.startsWith("node:")
  ) {
    return null;
  }
  if (trimmed.startsWith("@")) {
    const parts = trimmed.split("/");
    if (parts.length < 2 || !parts[0] || !parts[1]) {
      return null;
    }
    const scoped = `${parts[0]}/${parts[1]}`;
    return isValidPackageName(scoped) ? scoped : null;
  }
  const first = trimmed.split("/")[0];
  if (!first) {
    return null;
  }
  return isValidPackageName(first) ? first : null;
}

export function normalizeDependencies(
  input: unknown,
): PreviewDependencies | undefined {
  if (input === undefined || input === null) {
    return undefined;
  }
  const entries: Array<[string, string]> = [];
  if (typeof input === "string") {
    for (const part of input.split(",")) {
      const trimmed = part.trim();
      if (trimmed) {
        const parsed = parsePackageSpec(trimmed);
        entries.push([parsed.name, parsed.version]);
      }
    }
  } else if (Array.isArray(input)) {
    for (const item of input) {
      if (typeof item !== "string") {
        throw new LabError("Dependencies must be strings", 400);
      }
      const parsed = parsePackageSpec(item);
      entries.push([parsed.name, parsed.version]);
    }
  } else if (typeof input === "object") {
    for (const [rawName, rawVersion] of Object.entries(
      input as Record<string, unknown>,
    )) {
      const name = rawName.trim();
      if (!isValidPackageName(name)) {
        throw new LabError(
          `Invalid package name: ${JSON.stringify(name)}`,
          400,
        );
      }
      if (typeof rawVersion !== "string") {
        throw new LabError(`Version for "${name}" must be a string`, 400);
      }
      const version = rawVersion.trim() || "latest";
      if (!isValidVersionSpec(version)) {
        throw new LabError(
          `Invalid version for "${name}": ${JSON.stringify(version)}`,
          400,
        );
      }
      entries.push([name, version]);
    }
  } else {
    throw new LabError("Dependencies must be an object or list", 400);
  }

  if (entries.length === 0) {
    return undefined;
  }
  const map = new Map<string, string>();
  for (const [name, version] of entries) {
    if (BUILTIN_IMPORTS.has(name)) {
      continue;
    }
    map.set(name, version);
  }
  if (map.size === 0) {
    return undefined;
  }
  if (map.size > MAX_DEPENDENCIES) {
    throw new LabError(
      `A preview can declare at most ${MAX_DEPENDENCIES} dependencies`,
      400,
    );
  }
  const sorted: PreviewDependencies = {};
  for (const key of [...map.keys()].sort()) {
    const value = map.get(key);
    if (value !== undefined) {
      sorted[key] = value;
    }
  }
  return sorted;
}

export function normalizeVirtualPath(input: unknown): string {
  if (typeof input !== "string") {
    throw new LabError("File path must be a string", 400);
  }
  let cleaned = input.trim().replace(/\\/g, "/");
  cleaned = cleaned.replace(/^(?:\.\/|\/)+/, "");
  cleaned = cleaned.replace(/^@\//, "");
  cleaned = cleaned.replace(/^src\//, "");
  if (!cleaned || cleaned.includes("\0") || cleaned.length > 180) {
    throw new LabError(`Invalid file path: ${JSON.stringify(input)}`, 400);
  }
  const segments = cleaned.split("/");
  for (const segment of segments) {
    if (!segment || segment === "." || segment === "..") {
      throw new LabError(`Invalid file path: ${JSON.stringify(input)}`, 400);
    }
  }
  const dot = cleaned.lastIndexOf(".");
  const ext = dot >= 0 ? cleaned.slice(dot).toLowerCase() : "";
  if (!ALLOWED_FILE_EXTENSIONS.has(ext)) {
    throw new LabError(
      `Unsupported file extension in "${cleaned}". Allowed: ${[...ALLOWED_FILE_EXTENSIONS].join(", ")}`,
      400,
    );
  }
  return segments.join("/");
}

export function normalizeFiles(input: unknown): PreviewFiles | undefined {
  if (input === undefined || input === null) {
    return undefined;
  }
  if (typeof input !== "object" || Array.isArray(input)) {
    throw new LabError(
      "Files must be a JSON object mapping path to source",
      400,
    );
  }
  const entries = Object.entries(input as Record<string, unknown>);
  if (entries.length === 0) {
    return undefined;
  }
  if (entries.length > MAX_FILES) {
    throw new LabError(`A preview can have at most ${MAX_FILES} files`, 400);
  }
  let total = 0;
  const normalized = new Map<string, string>();
  for (const [rawPath, rawContent] of entries) {
    const filePath = normalizeVirtualPath(rawPath);
    if (typeof rawContent !== "string") {
      throw new LabError(`Content for "${filePath}" must be a string`, 400);
    }
    const content = rawContent.replace(/^\uFEFF/, "");
    if (content.length > MAX_FILE_LENGTH) {
      throw new LabError(
        `File "${filePath}" exceeds ${MAX_FILE_LENGTH.toLocaleString("en-US")} characters`,
        413,
      );
    }
    total += content.length;
    if (total > MAX_TOTAL_FILES_LENGTH) {
      throw new LabError(
        `Preview files exceed ${MAX_TOTAL_FILES_LENGTH.toLocaleString("en-US")} total characters`,
        413,
      );
    }
    normalized.set(filePath, content);
  }
  const sorted: PreviewFiles = {};
  for (const key of [...normalized.keys()].sort()) {
    const value = normalized.get(key);
    if (value !== undefined) {
      sorted[key] = value;
    }
  }
  return sorted;
}

export function normalizeCss(input: unknown): string | undefined {
  if (input === undefined || input === null) {
    return undefined;
  }
  if (typeof input !== "string") {
    throw new LabError("CSS must be a string", 400);
  }
  const css = input.replace(/^\uFEFF/, "").trim();
  if (!css) {
    return undefined;
  }
  if (css.length > MAX_CSS_LENGTH) {
    throw new LabError(
      `CSS must be ${MAX_CSS_LENGTH.toLocaleString("en-US")} characters or fewer`,
      413,
    );
  }
  return css;
}

export function normalizeShadcnTheme(input: unknown): boolean | undefined {
  if (input === undefined || input === null) {
    return undefined;
  }
  if (typeof input !== "boolean") {
    throw new LabError("shadcnTheme must be a boolean", 400);
  }
  return input ? true : undefined;
}

function parseIpv4Octets(host: string): number[] | null {
  const ipv4 = host.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (!ipv4) {
    return null;
  }
  const parts = ipv4.slice(1).map(Number);
  return parts.every((n) => n >= 0 && n <= 255) ? parts : null;
}

function isBlockedIpv4Octets(octets: number[]): boolean {
  const a = octets[0] ?? 0;
  const b = octets[1] ?? 0;
  return (
    a === 0 ||
    a === 10 ||
    a === 127 ||
    (a === 100 && b >= 64 && b <= 127) ||
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) ||
    a >= 224
  );
}

function expandIpv6Groups(addr: string): number[] | null {
  const parts = addr.split("::");
  if (parts.length > 2) {
    return null;
  }
  const parseSide = (side: string): number[] | null => {
    if (!side) {
      return [];
    }
    const groups: number[] = [];
    for (const token of side.split(":")) {
      const octets = parseIpv4Octets(token);
      if (octets) {
        groups.push(((octets[0] ?? 0) << 8) | (octets[1] ?? 0));
        groups.push(((octets[2] ?? 0) << 8) | (octets[3] ?? 0));
        continue;
      }
      if (!/^[0-9a-f]{1,4}$/.test(token)) {
        return null;
      }
      groups.push(Number.parseInt(token, 16));
    }
    return groups;
  };
  const left = parseSide(parts[0] ?? "");
  const right = parts.length === 2 ? parseSide(parts[1] ?? "") : [];
  if (!left || !right) {
    return null;
  }
  if (parts.length === 1) {
    return left.length === 8 ? left : null;
  }
  const missing = 8 - (left.length + right.length);
  if (missing < 1) {
    return null;
  }
  return [...left, ...new Array<number>(missing).fill(0), ...right];
}

export function isBlockedIp(rawAddress: string): boolean {
  const addr = rawAddress.toLowerCase().replace(/^\[|\]$/g, "");
  if (!addr) {
    return true;
  }
  const octets = parseIpv4Octets(addr);
  if (octets) {
    return isBlockedIpv4Octets(octets);
  }
  if (addr.includes(":")) {
    const groups = expandIpv6Groups(addr);
    if (!groups) {
      return true;
    }
    const allZeroPrefix = groups.slice(0, 5).every((g) => g === 0);
    const g5 = groups[5] ?? 0;
    const g6 = groups[6] ?? 0;
    const g7 = groups[7] ?? 0;
    if (allZeroPrefix && (g5 === 0xffff || g5 === 0)) {
      if (g5 === 0 && g6 === 0 && (g7 === 0 || g7 === 1)) {
        return true;
      }
      if (g5 === 0xffff || g6 !== 0 || g7 > 1) {
        return isBlockedIpv4Octets([
          (g6 >> 8) & 0xff,
          g6 & 0xff,
          (g7 >> 8) & 0xff,
          g7 & 0xff,
        ]);
      }
    }
    const first = groups[0] ?? 0;
    if (
      (first & 0xfe00) === 0xfc00 ||
      (first & 0xffc0) === 0xfe80 ||
      (first & 0xff00) === 0xff00
    ) {
      return true;
    }
  }
  return false;
}

function isBlockedRegistryHost(rawHostname: string): boolean {
  const host = rawHostname.toLowerCase().replace(/^\[|\]$/g, "");
  if (
    !host ||
    host === "localhost" ||
    host.endsWith(".localhost") ||
    host.endsWith(".local") ||
    host.endsWith(".internal")
  ) {
    return true;
  }
  return isBlockedIp(host);
}

export function validateRegistryUrl(input: unknown): string {
  if (typeof input !== "string" || !input.trim()) {
    throw new LabError("Registry URL is required", 400);
  }
  let parsed: URL;
  try {
    parsed = new URL(input.trim());
  } catch {
    throw new LabError(`Invalid registry URL: ${JSON.stringify(input)}`, 400);
  }
  if (parsed.protocol !== "https:") {
    throw new LabError("Registry URL must use https://", 400);
  }
  if (parsed.username || parsed.password) {
    throw new LabError("Registry URL must not include credentials", 400);
  }
  if (isBlockedRegistryHost(parsed.hostname)) {
    throw new LabError(`Registry host is not allowed: ${parsed.hostname}`, 400);
  }
  return parsed.toString();
}

export function normalizeShadcnList(input: unknown): string[] | undefined {
  if (input === undefined || input === null || input === "") {
    return undefined;
  }
  const raw = typeof input === "string" ? input.split(",") : input;
  if (!Array.isArray(raw)) {
    throw new LabError("shadcn must be a list of component names or URLs", 400);
  }
  const seen = new Set<string>();
  for (const item of raw) {
    if (typeof item !== "string") {
      throw new LabError("shadcn entries must be strings", 400);
    }
    const clean = item.trim();
    if (clean) {
      seen.add(clean);
    }
  }
  return seen.size > 0 ? [...seen] : undefined;
}

export function scanImports(source: string): string[] {
  const found = new Set<string>();
  const literals: string[] = [];
  let masked = "";
  let i = 0;
  while (i < source.length) {
    const ch = source[i];
    const next = source[i + 1];
    if (ch === '"' || ch === "'" || ch === "`") {
      const quote = ch;
      let raw = "";
      i += 1;
      while (i < source.length) {
        const inner = source[i];
        if (inner === "\\" && i + 1 < source.length) {
          raw += inner + (source[i + 1] ?? "");
          i += 2;
          continue;
        }
        if (inner === quote) {
          i += 1;
          break;
        }
        raw += inner;
        i += 1;
      }
      let decoded = raw;
      if (quote === '"' || quote === "'") {
        try {
          decoded = JSON.parse(
            `"${raw.replace(/\\'/g, "'").replace(/"/g, '\\"')}"`,
          ) as string;
        } catch {
          decoded = raw;
        }
      }
      const token = `__LAB_STR_${literals.length}__`;
      literals.push(decoded);
      masked += quote === "`" ? "``" : `"${token}"`;
      continue;
    }
    if (ch === "/" && next === "/") {
      i += 2;
      while (i < source.length && source[i] !== "\n") {
        i += 1;
      }
      continue;
    }
    if (ch === "/" && next === "*") {
      i += 2;
      while (
        i < source.length &&
        !(source[i] === "*" && source[i + 1] === "/")
      ) {
        i += 1;
      }
      i += 2;
      continue;
    }
    masked += ch;
    i += 1;
  }
  const statementPattern =
    /(?:^|[;\n])[ \t]*(?:import|export)[ \t]+(?!type\b)(?:[^;\n"'`]*?[ \t]+from[ \t]+)?"__LAB_STR_(\d+)__"/g;
  for (const match of masked.matchAll(statementPattern)) {
    const idx = Number(match[1]);
    const specifier = literals[idx]?.trim();
    if (specifier) {
      found.add(specifier);
    }
  }
  return [...found];
}

function extractMetaObjectBody(source: string): string | null {
  const match = /\bexport\s+const\s+meta\b[^=]*=\s*\{/.exec(source);
  if (!match) {
    return null;
  }
  const openIndex = match.index + match[0].length - 1;
  let depth = 0;
  let i = openIndex;
  while (i < source.length) {
    const ch = source[i];
    const next = source[i + 1];
    if (ch === '"' || ch === "'" || ch === "`") {
      const quote = ch;
      i += 1;
      while (i < source.length) {
        if (source[i] === "\\") {
          i += 2;
          continue;
        }
        if (source[i] === quote) {
          i += 1;
          break;
        }
        i += 1;
      }
      continue;
    }
    if (ch === "/" && next === "/") {
      i += 2;
      while (i < source.length && source[i] !== "\n") {
        i += 1;
      }
      continue;
    }
    if (ch === "/" && next === "*") {
      i += 2;
      while (
        i < source.length &&
        !(source[i] === "*" && source[i + 1] === "/")
      ) {
        i += 1;
      }
      i += 2;
      continue;
    }
    if (ch === "{") {
      depth += 1;
    } else if (ch === "}") {
      depth -= 1;
      if (depth === 0) {
        return source.slice(openIndex + 1, i);
      }
    }
    i += 1;
  }
  return null;
}

function extractTopLevelFieldValue(body: string, field: string): string | null {
  const target = new RegExp(`^${field}\\s*:\\s*`);
  let depth = 0;
  let i = 0;
  while (i < body.length) {
    const ch = body[i];
    const next = body[i + 1];
    if (ch === '"' || ch === "'" || ch === "`") {
      const quote = ch;
      i += 1;
      while (i < body.length) {
        if (body[i] === "\\") {
          i += 2;
          continue;
        }
        if (body[i] === quote) {
          i += 1;
          break;
        }
        i += 1;
      }
      continue;
    }
    if (ch === "/" && next === "/") {
      i += 2;
      while (i < body.length && body[i] !== "\n") {
        i += 1;
      }
      continue;
    }
    if (ch === "/" && next === "*") {
      i += 2;
      while (i < body.length && !(body[i] === "*" && body[i + 1] === "/")) {
        i += 1;
      }
      i += 2;
      continue;
    }
    if (ch === "{" || ch === "[" || ch === "(") {
      depth += 1;
      i += 1;
      continue;
    }
    if (ch === "}" || ch === "]" || ch === ")") {
      depth -= 1;
      i += 1;
      continue;
    }
    if (depth === 0 && (i === 0 || /[\s,{]/.test(body[i - 1] ?? ""))) {
      const rest = body.slice(i);
      const keyMatch = target.exec(rest);
      if (keyMatch) {
        const start = i + keyMatch[0].length;
        const valueRest = body.slice(start);
        const first = valueRest[0];
        if (first === '"' || first === "'" || first === "`") {
          const quote = first;
          let j = 1;
          while (j < valueRest.length) {
            if (valueRest[j] === "\\") {
              j += 2;
              continue;
            }
            if (valueRest[j] === quote) {
              return valueRest.slice(0, j + 1);
            }
            j += 1;
          }
          return null;
        }
        if (first === "[" || first === "{") {
          const close = first === "[" ? "]" : "}";
          let innerDepth = 0;
          let j = 0;
          while (j < valueRest.length) {
            const c = valueRest[j];
            if (c === '"' || c === "'" || c === "`") {
              const q = c;
              j += 1;
              while (j < valueRest.length) {
                if (valueRest[j] === "\\") {
                  j += 2;
                  continue;
                }
                if (valueRest[j] === q) {
                  j += 1;
                  break;
                }
                j += 1;
              }
              continue;
            }
            if (c === first) {
              innerDepth += 1;
            } else if (c === close) {
              innerDepth -= 1;
              if (innerDepth === 0) {
                return valueRest.slice(0, j + 1);
              }
            }
            j += 1;
          }
          return null;
        }
        const tokenMatch = /^(true|false)/.exec(valueRest);
        if (tokenMatch?.[1]) {
          return tokenMatch[1];
        }
      }
    }
    i += 1;
  }
  return null;
}

function unquoteLiteral(literal: string): string | undefined {
  if (literal.startsWith('"')) {
    try {
      return JSON.parse(literal) as string;
    } catch {
      return undefined;
    }
  }
  if (literal.startsWith("'") || literal.startsWith("`")) {
    return literal
      .slice(1, -1)
      .replace(/\\n/g, "\n")
      .replace(/\\r/g, "\r")
      .replace(/\\t/g, "\t")
      .replace(/\\(['"`\\])/g, "$1");
  }
  return undefined;
}

function parseStringArrayLiteral(literal: string): string[] | undefined {
  if (!literal.startsWith("[") || !literal.endsWith("]")) {
    return undefined;
  }
  const inner = literal.slice(1, -1);
  const items: string[] = [];
  for (const match of inner.matchAll(
    /"((?:[^"\\]|\\.)*)"|'((?:[^'\\]|\\.)*)'/g,
  )) {
    const value = match[1] ?? match[2] ?? "";
    if (value.trim()) {
      items.push(value.trim());
    }
  }
  return items;
}

export function extractSourceDependencies(
  source: string,
): PreviewDependencies | undefined {
  const body = extractMetaObjectBody(source);
  const rawObject = body
    ? extractTopLevelFieldValue(body, "dependencies")
    : null;
  if (!rawObject?.startsWith("{")) {
    return undefined;
  }
  const deps: Record<string, string> = {};
  for (const match of rawObject.matchAll(
    /(?:["']([^"']+)["']|([A-Za-z0-9._-]+))\s*:\s*["']([^"']+)["']/g,
  )) {
    const name = (match[1] ?? match[2] ?? "").trim();
    const version = (match[3] ?? "").trim();
    if (
      name &&
      version &&
      isValidPackageName(name) &&
      isValidVersionSpec(version) &&
      !BUILTIN_IMPORTS.has(name)
    ) {
      deps[name] = version;
    }
  }
  return Object.keys(deps).length > 0 ? normalizeDependencies(deps) : undefined;
}

export function extractSourceShadcn(source: string): string[] | undefined {
  const body = extractMetaObjectBody(source);
  const rawArray = body ? extractTopLevelFieldValue(body, "shadcn") : null;
  if (!rawArray) {
    return undefined;
  }
  const items = parseStringArrayLiteral(rawArray);
  return items && items.length > 0 ? items : undefined;
}

export function extractSourceShadcnTheme(source: string): boolean | undefined {
  const body = extractMetaObjectBody(source);
  const raw = body ? extractTopLevelFieldValue(body, "shadcnTheme") : null;
  if (raw === "true") {
    return true;
  }
  if (raw === "false") {
    return false;
  }
  return undefined;
}

export function extractSourceCss(source: string): string | undefined {
  const body = extractMetaObjectBody(source);
  const raw = body ? extractTopLevelFieldValue(body, "css") : null;
  if (!raw) {
    return undefined;
  }
  const value = unquoteLiteral(raw);
  return value ? normalizeCss(value) : undefined;
}

function dirname(filePath: string): string {
  const slash = filePath.lastIndexOf("/");
  return slash >= 0 ? filePath.slice(0, slash) : "";
}

function joinNormalized(baseDir: string, relative: string): string {
  const parts = baseDir ? baseDir.split("/") : [];
  for (const segment of relative.split("/")) {
    if (!segment || segment === ".") {
      continue;
    }
    if (segment === "..") {
      parts.pop();
    } else {
      parts.push(segment);
    }
  }
  return parts.join("/");
}

export function resolveVirtualModulePath(
  fromPath: string,
  specifier: string,
  files: PreviewFiles,
): string | null {
  let candidate: string;
  if (specifier.startsWith("@/") || specifier.startsWith("~/")) {
    candidate = specifier.slice(2).replace(/^src\//, "");
  } else if (specifier.startsWith("./") || specifier.startsWith("../")) {
    candidate = joinNormalized(dirname(fromPath), specifier);
  } else {
    return null;
  }
  const normalizedRegistryMatch = candidate.match(
    /^registry\/[^/]+\/((?:ui|lib|hooks|components)\/.+)$/,
  );
  const candidates = normalizedRegistryMatch?.[1]
    ? [
        candidate,
        normalizedRegistryMatch[1],
        `components/${normalizedRegistryMatch[1]}`,
      ]
    : [candidate];

  for (const base of candidates) {
    if (Object.hasOwn(files, base)) {
      return base;
    }
    for (const ext of MODULE_EXTENSIONS) {
      if (Object.hasOwn(files, `${base}${ext}`)) {
        return `${base}${ext}`;
      }
    }
    for (const ext of MODULE_EXTENSIONS) {
      if (Object.hasOwn(files, `${base}/index${ext}`)) {
        return `${base}/index${ext}`;
      }
    }
  }
  return null;
}

export type ImportAnalysis = {
  packages: string[];
  aliases: string[];
  missingFiles: string[];
};

export function collectPreviewImports(
  source: string,
  files: PreviewFiles = {},
): ImportAnalysis {
  const packages = new Set<string>();
  const aliases = new Set<string>();
  const missingFiles = new Set<string>();

  const scanFile = (filePath: string, content: string) => {
    for (const specifier of scanImports(content)) {
      if (BUILTIN_IMPORTS.has(specifier)) {
        continue;
      }
      if (
        specifier.startsWith("@/") ||
        specifier.startsWith("~/") ||
        specifier.startsWith("./") ||
        specifier.startsWith("../")
      ) {
        if (specifier.startsWith("@/") || specifier.startsWith("~/")) {
          aliases.add(specifier);
        }
        const resolved = resolveVirtualModulePath(filePath, specifier, files);
        if (!resolved && !specifier.endsWith(".css")) {
          missingFiles.add(specifier);
        }
        continue;
      }
      const pkg = packageNameFromSpecifier(specifier);
      if (pkg && !BUILTIN_IMPORTS.has(pkg)) {
        packages.add(pkg);
      }
    }
  };

  scanFile("preview.tsx", source);
  for (const [filePath, content] of Object.entries(files)) {
    if (!filePath.endsWith(".css") && !filePath.endsWith(".json")) {
      scanFile(filePath, content);
    }
  }

  return {
    packages: [...packages].sort(),
    aliases: [...aliases].sort(),
    missingFiles: [...missingFiles].sort(),
  };
}

export function shouldUseShadcnTheme(record: {
  source: string;
  dependencies?: PreviewDependencies;
  files?: PreviewFiles;
  shadcnTheme?: boolean;
}): boolean {
  if (record.shadcnTheme === true) {
    return true;
  }
  if (record.shadcnTheme === false) {
    return false;
  }
  const analysis = collectPreviewImports(record.source, record.files);
  if (
    analysis.aliases.some(
      (item) =>
        item.startsWith("@/components/ui/") ||
        item.startsWith("@/registry/") ||
        item === "@/lib/utils",
    )
  ) {
    return true;
  }
  if (
    Object.keys(record.files ?? {}).some((filePath) =>
      filePath.startsWith("components/ui/"),
    )
  ) {
    return true;
  }
  const allPackages = new Set([
    ...analysis.packages,
    ...Object.keys(record.dependencies ?? {}),
  ]);
  return allPackages.has("cn") || allPackages.has("radix-ui");
}

export function hasExternalRuntime(record: {
  source: string;
  dependencies?: PreviewDependencies;
  files?: PreviewFiles;
  css?: string;
  shadcnTheme?: boolean;
}): boolean {
  if (record.shadcnTheme) {
    return true;
  }
  if (record.css?.trim()) {
    return true;
  }
  if (record.dependencies && Object.keys(record.dependencies).length > 0) {
    return true;
  }
  if (record.files && Object.keys(record.files).length > 0) {
    return true;
  }
  const analysis = collectPreviewImports(record.source, record.files);
  return (
    analysis.packages.length > 0 ||
    analysis.aliases.length > 0 ||
    analysis.missingFiles.length > 0
  );
}

export function resolvedPackageMap(record: {
  source: string;
  dependencies?: PreviewDependencies;
  files?: PreviewFiles;
}): PreviewDependencies {
  const analysis = collectPreviewImports(record.source, record.files);
  const metaDeps = extractSourceDependencies(record.source) ?? {};
  const declared = record.dependencies ?? {};
  const merged: Record<string, string> = {};
  for (const pkg of analysis.packages) {
    merged[pkg] = declared[pkg] ?? metaDeps[pkg] ?? "latest";
  }
  for (const [pkg, version] of Object.entries(metaDeps)) {
    if (!BUILTIN_IMPORTS.has(pkg)) {
      merged[pkg] = declared[pkg] ?? version;
    }
  }
  for (const [pkg, version] of Object.entries(declared)) {
    if (!BUILTIN_IMPORTS.has(pkg)) {
      merged[pkg] = version;
    }
  }
  const sorted: PreviewDependencies = {};
  for (const key of Object.keys(merged).sort()) {
    const value = merged[key];
    if (value !== undefined) {
      sorted[key] = value;
    }
  }
  return sorted;
}

export function templateForStack(
  id: string,
  title: string,
  tags: string[],
  description: string | undefined,
  stack: PreviewStack,
): {
  source: string;
  dependencies?: PreviewDependencies;
  shadcnTheme?: boolean;
  shadcn?: string[];
} {
  const tagList =
    tags.length > 0
      ? `[${tags.map((tag) => JSON.stringify(tag)).join(", ")}]`
      : "[]";
  const descriptionLine = description
    ? `\n  description: ${JSON.stringify(description)},`
    : "";

  if (stack === "shadcn") {
    return {
      shadcnTheme: true,
      shadcn: ["button", "card", "badge"],
      dependencies: {
        "class-variance-authority": "latest",
        cn: "latest",
        "radix-ui": "latest",
      },
      source: `import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";

export const meta = {
  title: ${JSON.stringify(title)},${descriptionLine}
  tags: ${tagList},
};

export default function Preview() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-background p-6 text-foreground">
      <Card className="w-full max-w-sm">
        <CardHeader>
          <div className="flex items-center justify-between gap-2">
            <CardTitle>{${JSON.stringify(title)}}</CardTitle>
            <Badge variant="secondary">shadcn/ui</Badge>
          </div>
          <CardDescription>
            Edit this preview or add more components in Libraries.
          </CardDescription>
        </CardHeader>
        <CardContent className="text-sm text-muted-foreground">
          Tailwind v4 theme tokens and registry components are ready.
        </CardContent>
        <CardFooter className="gap-2">
          <Button className="flex-1">Continue</Button>
          <Button variant="outline">Cancel</Button>
        </CardFooter>
      </Card>
    </div>
  );
}
`,
    };
  }

  if (stack === "motion") {
    return {
      dependencies: { "framer-motion": "latest" },
      source: `import { motion } from "framer-motion";
import { useState } from "react";

export const meta = {
  title: ${JSON.stringify(title)},${descriptionLine}
  tags: ${tagList},
};

export default function Preview() {
  const [active, setActive] = useState(0);
  const tabs = ["Overview", "Activity", "Settings"];

  return (
    <div className="flex min-h-screen items-center justify-center bg-slate-50 p-6">
      <motion.div
        initial={{ opacity: 0, y: 12 }}
        animate={{ opacity: 1, y: 0 }}
        className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-sm"
      >
        <h1 className="text-lg font-semibold text-slate-900">{${JSON.stringify(title)}}</h1>
        <div className="mt-4 flex gap-1 rounded-lg bg-slate-100 p-1">
          {tabs.map((tab, index) => (
            <button
              key={tab}
              type="button"
              onClick={() => setActive(index)}
              className="relative flex-1 rounded-md px-3 py-1.5 text-sm font-medium text-slate-700"
            >
              {active === index ? (
                <motion.span
                  layoutId="active-pill"
                  transition={{ type: "spring", stiffness: 450, damping: 32 }}
                  className="absolute inset-0 rounded-md bg-white shadow-sm"
                />
              ) : null}
              <span className="relative z-10">{tab}</span>
            </button>
          ))}
        </div>
        <p className="mt-4 text-sm text-slate-600">
          Showing <strong>{tabs[active]}</strong> with framer-motion spring transitions.
        </p>
      </motion.div>
    </div>
  );
}
`,
    };
  }

  if (stack === "recharts") {
    return {
      dependencies: { recharts: "latest" },
      source: `import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

export const meta = {
  title: ${JSON.stringify(title)},${descriptionLine}
  tags: ${tagList},
};

const data = [
  { month: "Jan", visits: 1200 },
  { month: "Feb", visits: 1850 },
  { month: "Mar", visits: 1640 },
  { month: "Apr", visits: 2420 },
  { month: "May", visits: 2980 },
  { month: "Jun", visits: 3410 },
];

export default function Preview() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-slate-50 p-6">
      <div className="w-full max-w-xl rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
        <h1 className="text-lg font-semibold text-slate-900">{${JSON.stringify(title)}}</h1>
        <p className="mt-1 text-sm text-slate-500">Monthly visits rendered with Recharts.</p>
        <div className="mt-6 h-64 w-full">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={data}>
              <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
              <XAxis dataKey="month" fontSize={12} stroke="#64748b" />
              <YAxis fontSize={12} stroke="#64748b" />
              <Tooltip />
              <Bar dataKey="visits" fill="#4f46e5" radius={[6, 6, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </div>
    </div>
  );
}
`,
    };
  }

  return {
    source: `export const meta = {
  title: ${JSON.stringify(title)},${descriptionLine}
  tags: ${tagList},
};

export default function Preview() {
  return (
    <div className="mx-auto max-w-3xl p-8">
      <h1 className="text-3xl font-semibold tracking-tight text-slate-900">{${JSON.stringify(title)}}</h1>
      <p className="mt-2 text-slate-600">
        Edit <code className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-sm">previews/${id}.tsx</code> and save.
      </p>
    </div>
  );
}
`,
  };
}
