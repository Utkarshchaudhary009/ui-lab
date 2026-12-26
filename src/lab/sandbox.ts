import { transform } from "sucrase";
import {
  BUILTIN_IMPORTS,
  LUCIDE_VERSION,
  type PreviewDependencies,
  type PreviewFiles,
  packageNameFromSpecifier,
  REACT_VERSION,
  resolvedPackageMap,
  SHADCN_THEME_CSS,
  shouldUseShadcnTheme,
} from "./libraries.js";

const ESM_CDN_BASE = "https://esm.sh";
const TAILWIND_BROWSER_URL =
  "https://cdn.jsdelivr.net/npm/@tailwindcss/browser@4.3.5";
const EXTERNAL_PEER_QUERY =
  "external=react,react-dom,react-dom/client,react/jsx-runtime,lucide-react";

export type SandboxMessage =
  | { source: "ui-lab-sandbox"; previewId: string; type: "ready" }
  | {
      source: "ui-lab-sandbox";
      previewId: string;
      type: "status";
      message: string;
    }
  | {
      source: "ui-lab-sandbox";
      previewId: string;
      type: "error";
      name: string;
      message: string;
      stack?: string;
    };

export type SandboxInput = {
  id: string;
  source: string;
  dependencies?: PreviewDependencies;
  files?: PreviewFiles;
  css?: string;
  shadcnTheme?: boolean;
  dark?: boolean;
};

export type CompiledSandboxPlan = {
  importMap: Record<string, string>;
  externalSpecifiers: string[];
  compiledFiles: Record<string, string>;
  jsonFiles: Record<string, string>;
  cssBlocks: string[];
  usesShadcnTheme: boolean;
  compileError?: string;
};

export function esmUrlFor(specifier: string, version = "latest"): string {
  if (specifier === "react") {
    return `${ESM_CDN_BASE}/react@${REACT_VERSION}`;
  }
  if (specifier === "react/jsx-runtime") {
    return `${ESM_CDN_BASE}/react@${REACT_VERSION}/jsx-runtime`;
  }
  if (specifier === "react/jsx-dev-runtime") {
    return `${ESM_CDN_BASE}/react@${REACT_VERSION}/jsx-dev-runtime`;
  }
  if (specifier === "react-dom") {
    return `${ESM_CDN_BASE}/react-dom@${REACT_VERSION}?external=react`;
  }
  if (specifier === "react-dom/client") {
    return `${ESM_CDN_BASE}/react-dom@${REACT_VERSION}/client?external=react,react-dom`;
  }
  if (specifier === "lucide-react") {
    return `${ESM_CDN_BASE}/lucide-react@${LUCIDE_VERSION}?external=react`;
  }
  const pkg = packageNameFromSpecifier(specifier);
  if (!pkg) {
    throw new Error(`Invalid package specifier: ${specifier}`);
  }
  const subpath = specifier.slice(pkg.length);
  const cleanVersion = version.trim();
  const pinned =
    !cleanVersion || cleanVersion === "latest"
      ? pkg
      : `${pkg}@${encodeURIComponent(cleanVersion)}`;
  return `${ESM_CDN_BASE}/${pinned}${subpath}?${EXTERNAL_PEER_QUERY}`;
}

export function escapeInlineJson(value: unknown): string {
  return JSON.stringify(value)
    .replace(/</g, "\\u003c")
    .replace(/\u2028/g, "\\u2028")
    .replace(/\u2029/g, "\\u2029");
}

function escapeStyleText(css: string): string {
  return css.replace(/<\/style/gi, "<\\/style");
}

function extractRequires(code: string): string[] {
  const found = new Set<string>();
  for (const match of code.matchAll(/\brequire\(\s*["']([^"']+)["']\s*\)/g)) {
    const id = match[1]?.trim();
    if (id) {
      found.add(id);
    }
  }
  return [...found];
}

function transpileModule(filePath: string, source: string): string {
  try {
    return transform(source, {
      filePath,
      transforms: ["typescript", "jsx", "imports"],
      jsxRuntime: "classic",
      production: true,
      jsxPragma: "React.createElement",
      jsxFragmentPragma: "React.Fragment",
    }).code;
  } catch (cause) {
    const message = cause instanceof Error ? cause.message : String(cause);
    throw new Error(`Could not compile ${filePath}: ${message}`);
  }
}

export function compileSandboxPlan(input: SandboxInput): CompiledSandboxPlan {
  const files = input.files ?? {};
  const deps = resolvedPackageMap({
    source: input.source,
    dependencies: input.dependencies,
    files,
  });
  const usesShadcnTheme = shouldUseShadcnTheme({
    source: input.source,
    dependencies: input.dependencies,
    files,
    shadcnTheme: input.shadcnTheme,
  });

  const compiledFiles: Record<string, string> = {};
  const jsonFiles: Record<string, string> = {};
  const cssBlocks: string[] = [];
  const externalSet = new Set<string>();

  if (usesShadcnTheme) {
    cssBlocks.push(SHADCN_THEME_CSS);
  }

  let compileError: string | undefined;
  try {
    compiledFiles["preview.tsx"] = transpileModule("preview.tsx", input.source);
    for (const [filePath, content] of Object.entries(files)) {
      const lower = filePath.toLowerCase();
      if (lower.endsWith(".css")) {
        cssBlocks.push(content);
      } else if (lower.endsWith(".json")) {
        jsonFiles[filePath] = content;
      } else {
        compiledFiles[filePath] = transpileModule(filePath, content);
      }
    }
  } catch (cause) {
    compileError = cause instanceof Error ? cause.message : String(cause);
  }

  if (input.css?.trim()) {
    cssBlocks.push(input.css.trim());
  }

  for (const code of Object.values(compiledFiles)) {
    for (const reqId of extractRequires(code)) {
      if (
        BUILTIN_IMPORTS.has(reqId) ||
        reqId.startsWith(".") ||
        reqId.startsWith("/") ||
        reqId.startsWith("@/") ||
        reqId.startsWith("~/")
      ) {
        continue;
      }
      if (packageNameFromSpecifier(reqId)) {
        externalSet.add(reqId);
      }
    }
  }

  const importMap: Record<string, string> = {
    react: esmUrlFor("react"),
    "react/jsx-runtime": esmUrlFor("react/jsx-runtime"),
    "react/jsx-dev-runtime": esmUrlFor("react/jsx-dev-runtime"),
    "react-dom": esmUrlFor("react-dom"),
    "react-dom/client": esmUrlFor("react-dom/client"),
    "lucide-react": esmUrlFor("lucide-react"),
  };

  for (const [pkg, version] of Object.entries(deps)) {
    if (!BUILTIN_IMPORTS.has(pkg)) {
      importMap[pkg] = esmUrlFor(pkg, version);
    }
  }

  const externalSpecifiers = [...externalSet].sort();
  for (const specifier of externalSpecifiers) {
    const pkg = packageNameFromSpecifier(specifier);
    if (pkg && !Object.hasOwn(importMap, specifier)) {
      importMap[specifier] = esmUrlFor(specifier, deps[pkg] ?? "latest");
    }
  }

  return {
    importMap,
    externalSpecifiers,
    compiledFiles,
    jsonFiles,
    cssBlocks,
    usesShadcnTheme,
    compileError,
  };
}

export function buildSandboxHtml(input: SandboxInput): string {
  const plan = compileSandboxPlan(input);
  const payload = escapeInlineJson({
    previewId: input.id,
    compiledFiles: plan.compiledFiles,
    jsonFiles: plan.jsonFiles,
    externalSpecifiers: plan.externalSpecifiers,
    compileError: plan.compileError ?? null,
    deps: resolvedPackageMap({
      source: input.source,
      dependencies: input.dependencies,
      files: input.files,
    }),
  });
  const importMapJson = escapeInlineJson({ imports: plan.importMap });
  const combinedCss = escapeStyleText(plan.cssBlocks.join("\n\n"));
  const htmlClass = input.dark ? ' class="dark"' : "";

  return `<!doctype html>
<html lang="en"${htmlClass}>
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <style>
      html, body, #root { min-height: 100%; }
      body { margin: 0; font-family: ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif; -webkit-font-smoothing: antialiased; }
    </style>
    <script src="${TAILWIND_BROWSER_URL}"></script>
    ${combinedCss ? `<style type="text/tailwindcss">\n${combinedCss}\n</style>` : ""}
    <script type="importmap">${importMapJson}</script>
  </head>
  <body>
    <div id="root"></div>
    <script type="module">
      const payload = ${payload};
      const post = (msg) => {
        try {
          window.parent.postMessage({ source: "ui-lab-sandbox", previewId: payload.previewId, ...msg }, "*");
        } catch {}
      };

      window.addEventListener("message", (event) => {
        const data = event.data;
        if (!data || data.type !== "ui-lab-theme") return;
        document.documentElement.classList.toggle("dark", Boolean(data.dark));
      });

      const reportError = (err) => {
        const error = err instanceof Error ? err : new Error(String(err));
        post({
          type: "error",
          name: error.name || "Error",
          message: error.message || "Unexpected preview error",
          stack: error.stack || "",
        });
      };

      window.addEventListener("error", (event) => {
        reportError(event.error || event.message);
      });
      window.addEventListener("unhandledrejection", (event) => {
        reportError(event.reason);
      });

      if (payload.compileError) {
        reportError(new Error(payload.compileError));
      } else {
        (async () => {
          post({
            type: "status",
            message: payload.externalSpecifiers.length > 0
              ? "Loading " + payload.externalSpecifiers.length + " " + (payload.externalSpecifiers.length === 1 ? "library" : "libraries") + "…"
              : "Starting preview…",
          });

          const [
            ReactMod,
            ReactJsxRuntimeMod,
            ReactJsxDevRuntimeMod,
            ReactDomMod,
            ReactDomClientMod,
            LucideMod,
          ] = await Promise.all([
            import("react"),
            import("react/jsx-runtime"),
            import("react/jsx-dev-runtime"),
            import("react-dom"),
            import("react-dom/client"),
            import("lucide-react"),
          ]);
          const React = ReactMod.default && typeof ReactMod.default.createElement === "function"
            ? { ...ReactMod, ...ReactMod.default }
            : ReactMod;
          const createRoot = ReactDomClientMod.createRoot || (ReactDomClientMod.default && ReactDomClientMod.default.createRoot);

          const externalModules = new Map();
          await Promise.all(
            payload.externalSpecifiers.map(async (spec) => {
              try {
                const mod = await import(spec);
                externalModules.set(spec, mod);
              } catch (cause) {
                const detail = cause instanceof Error ? cause.message : String(cause);
                throw new Error('Could not load package "' + spec + '" from esm.sh. ' + detail);
              }
            }),
          );

          const builtins = new Map([
            ["react", React],
            ["react/jsx-runtime", ReactJsxRuntimeMod],
            ["react/jsx-dev-runtime", ReactJsxDevRuntimeMod],
            ["react-dom", ReactDomMod],
            ["react-dom/client", ReactDomClientMod],
            ["lucide-react", LucideMod],
          ]);

          const exts = [".tsx", ".ts", ".jsx", ".js", ".mjs", ".css", ".json"];
          const dirname = (filePath) => {
            const slash = filePath.lastIndexOf("/");
            return slash >= 0 ? filePath.slice(0, slash) : "";
          };
          const joinNorm = (base, rel) => {
            const parts = base ? base.split("/") : [];
            for (const seg of rel.split("/")) {
              if (!seg || seg === ".") continue;
              if (seg === "..") parts.pop();
              else parts.push(seg);
            }
            return parts.join("/");
          };
          const buildUniqueLowerIndex = (obj) => {
            const index = new Map();
            for (const k of Object.keys(obj)) {
              const lk = k.toLowerCase();
              index.set(lk, index.has(lk) ? null : k);
            }
            return index;
          };
          const lowerCompiled = buildUniqueLowerIndex(payload.compiledFiles);
          const lowerJson = buildUniqueLowerIndex(payload.jsonFiles);
          const lookupVirtual = (key) => {
            if (Object.hasOwn(payload.compiledFiles, key)) return { kind: "js", key };
            if (Object.hasOwn(payload.jsonFiles, key)) return { kind: "json", key };
            const lk = key.toLowerCase();
            const c = lowerCompiled.get(lk);
            if (c) return { kind: "js", key: c };
            const j = lowerJson.get(lk);
            if (j) return { kind: "json", key: j };
            return null;
          };
          const resolveVirtual = (fromPath, spec) => {
            let candidate = "";
            if (spec.startsWith("@/") || spec.startsWith("~/")) {
              candidate = spec.slice(2).replace(/^src\\//, "");
            } else if (spec.startsWith("./") || spec.startsWith("../")) {
              candidate = joinNorm(dirname(fromPath), spec);
            } else {
              return null;
            }
            const regMatch = candidate.match(/^registry\\/[^/]+\\/((?:ui|lib|hooks|components)\\/.+)$/);
            const candidates = regMatch && regMatch[1]
              ? [candidate, regMatch[1], "components/" + regMatch[1]]
              : [candidate];
            for (const base of candidates) {
              const direct = lookupVirtual(base);
              if (direct) return direct;
              for (const ext of exts) {
                const hit = lookupVirtual(base + ext);
                if (hit) return hit;
              }
              for (const ext of exts) {
                const hit = lookupVirtual(base + "/index" + ext);
                if (hit) return hit;
              }
            }
            return null;
          };

          const cache = new Map();
          const loadVirtual = (fileKey) => {
            if (cache.has(fileKey)) {
              return cache.get(fileKey).exports;
            }
            const mod = { exports: {} };
            cache.set(fileKey, mod);
            const code = payload.compiledFiles[fileKey];
            const localRequire = (spec) => {
              if (builtins.has(spec)) return builtins.get(spec);
              if (externalModules.has(spec)) return externalModules.get(spec);
              if (spec.endsWith(".css")) return {};
              const resolved = resolveVirtual(fileKey, spec);
              if (resolved) {
                if (resolved.kind === "json") {
                  return JSON.parse(payload.jsonFiles[resolved.key]);
                }
                return loadVirtual(resolved.key);
              }
              if (spec.startsWith("@/") || spec.startsWith("~/") || spec.startsWith("./") || spec.startsWith("../")) {
                throw new Error('Missing file "' + spec + '" imported from ' + fileKey + '. Add it in Libraries -> Files or install it from shadcn/ui.');
              }
              throw new Error('Could not resolve import "' + spec + '" from ' + fileKey + ".");
            };
            const fn = new Function("require", "module", "exports", "React", code);
            fn(localRequire, mod, mod.exports, React);
            return mod.exports;
          };

          const entryExports = loadVirtual("preview.tsx");
          const Component = entryExports.default;
          if (typeof Component !== "function" && !(typeof Component === "object" && Component !== null)) {
            throw new Error("Preview must default-export a React component function.");
          }

          class SandboxErrorBoundary extends React.Component {
            constructor(props) {
              super(props);
              this.state = { error: null };
            }
            static getDerivedStateFromError(error) {
              return { error: error instanceof Error ? error : new Error(String(error)) };
            }
            componentDidCatch(error) {
              reportError(error);
            }
            render() {
              if (this.state.error) {
                return null;
              }
              return this.props.children;
            }
          }

          const root = createRoot(document.getElementById("root"));
          root.render(React.createElement(SandboxErrorBoundary, null, React.createElement(Component)));
          requestAnimationFrame(() => post({ type: "ready" }));
        })().catch(reportError);
      }
    </script>
  </body>
</html>`;
}
