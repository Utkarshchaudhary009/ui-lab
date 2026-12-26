import { type ComponentType, useEffect, useRef, useState } from "react";
import { ApiError, fetchPreview, type LabPreview } from "./api";
import { hasExternalRuntime } from "./core";
import { ErrorBoundary } from "./error-boundary";
import { RefreshIcon } from "./icons";
import { collectPreviewImports } from "./libraries";
import { compilePreview } from "./runtime";
import type { SandboxMessage } from "./sandbox";
import { registryTargetFromAlias, resolveRegistryItems } from "./shadcn";
import { MissingPreview } from "./status-pages";

let tailwindPromise: Promise<unknown> | null = null;

function ensurePreviewStyles(): Promise<unknown> {
  if (!import.meta.env.PROD) {
    return Promise.resolve();
  }
  tailwindPromise ??= import("@tailwindcss/browser");
  return tailwindPromise;
}

function initialThemeDark(): boolean {
  if (typeof window === "undefined") {
    return false;
  }
  return new URLSearchParams(window.location.search).get("theme") === "dark";
}

function SandboxFrame({
  id,
  preview,
  initialDark,
  onRetry,
}: {
  id: string;
  preview: LabPreview;
  initialDark: boolean;
  onRetry: () => void;
}) {
  const iframeRef = useRef<HTMLIFrameElement>(null);
  const darkRef = useRef(initialDark);
  const [srcDoc, setSrcDoc] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState("Preparing sandbox…");
  const [ready, setReady] = useState(false);
  const [sandboxError, setSandboxError] = useState<{
    name: string;
    message: string;
    stack?: string;
  } | null>(null);

  useEffect(() => {
    let cancelled = false;
    setReady(false);
    setSandboxError(null);
    setSrcDoc(null);
    setStatusMessage("Preparing sandbox…");

    async function prepare() {
      let files = { ...(preview.files ?? {}) };
      let dependencies = { ...(preview.dependencies ?? {}) };
      let shadcnTheme = preview.shadcnTheme;

      const analysis = collectPreviewImports(preview.source, files);
      const missingTargets = [
        ...new Set(
          analysis.missingFiles
            .map((spec) => registryTargetFromAlias(spec))
            .filter((item): item is string => Boolean(item)),
        ),
      ];

      if (missingTargets.length > 0) {
        setStatusMessage(`Resolving shadcn/ui: ${missingTargets.join(", ")}…`);
        try {
          const bundle = await resolveRegistryItems(missingTargets, {
            existingFiles: files,
          });
          files = { ...bundle.files, ...files };
          dependencies = { ...bundle.dependencies, ...dependencies };
          shadcnTheme = shadcnTheme ?? bundle.shadcnTheme;
        } catch (cause) {
          if (!cancelled) {
            setSandboxError({
              name: "Missing component",
              message:
                cause instanceof Error
                  ? cause.message
                  : "Could not resolve shadcn/ui component.",
            });
          }
          return;
        }
      }

      if (cancelled) {
        return;
      }

      try {
        const { buildSandboxHtml } = await import("./sandbox");
        if (cancelled) {
          return;
        }
        const html = buildSandboxHtml({
          id,
          source: preview.source,
          dependencies,
          files,
          css: preview.css,
          shadcnTheme,
          dark: darkRef.current,
        });
        setSrcDoc(html);
      } catch (cause) {
        if (!cancelled) {
          setSandboxError({
            name: "Sandbox error",
            message:
              cause instanceof Error
                ? cause.message
                : "Could not initialize preview sandbox.",
          });
        }
      }
    }

    prepare().catch((cause: unknown) => {
      if (!cancelled) {
        setSandboxError({
          name: "Sandbox error",
          message:
            cause instanceof Error
              ? cause.message
              : "Could not initialize preview sandbox.",
        });
      }
    });
    return () => {
      cancelled = true;
    };
  }, [id, preview]);

  useEffect(() => {
    const handleMessage = (event: MessageEvent) => {
      if (event.source !== iframeRef.current?.contentWindow) {
        return;
      }
      const data = event.data as SandboxMessage | undefined;
      if (
        !data ||
        typeof data !== "object" ||
        data.source !== "ui-lab-sandbox" ||
        data.previewId !== id
      ) {
        return;
      }
      if (data.type === "status") {
        setStatusMessage(data.message);
      } else if (data.type === "ready") {
        setReady(true);
        iframeRef.current?.contentWindow?.postMessage(
          { type: "ui-lab-theme", dark: darkRef.current },
          "*",
        );
      } else if (data.type === "error") {
        setSandboxError({
          name: data.name,
          message: data.message,
          stack: data.stack,
        });
      }
    };
    window.addEventListener("message", handleMessage);
    return () => window.removeEventListener("message", handleMessage);
  }, [id]);

  useEffect(() => {
    const onThemeMessage = (event: MessageEvent) => {
      const data = event.data as { type?: string; dark?: boolean } | undefined;
      if (data?.type !== "ui-lab-theme") {
        return;
      }
      darkRef.current = Boolean(data.dark);
      iframeRef.current?.contentWindow?.postMessage(
        { type: "ui-lab-theme", dark: darkRef.current },
        "*",
      );
    };
    window.addEventListener("message", onThemeMessage);
    return () => window.removeEventListener("message", onThemeMessage);
  }, []);

  if (sandboxError) {
    return (
      <div className="flex min-h-screen items-start justify-center bg-slate-50 p-6 sm:p-10">
        <div className="w-full max-w-2xl overflow-hidden rounded-xl border border-red-200 bg-white shadow-sm">
          <div className="flex items-start justify-between gap-4 border-b border-red-100 bg-red-50 px-5 py-4">
            <div>
              <p className="text-xs font-semibold uppercase tracking-wide text-red-600">
                Preview error
              </p>
              <p className="mt-1 text-base font-semibold text-slate-900">
                {sandboxError.name === "Error"
                  ? "Could not render preview"
                  : sandboxError.name}
              </p>
            </div>
            <button
              type="button"
              onClick={onRetry}
              className="inline-flex h-10 shrink-0 items-center gap-1.5 rounded-lg border border-red-200 bg-white px-3 text-xs font-medium text-red-700 transition hover:bg-red-50"
            >
              <RefreshIcon size={14} />
              Retry
            </button>
          </div>
          <div className="space-y-4 p-5">
            <p className="break-words font-mono text-sm text-red-700">
              {sandboxError.message}
            </p>
            <p className="text-sm text-slate-600">
              Open{" "}
              <strong className="font-medium text-slate-900">Libraries</strong>{" "}
              on the preview page to check packages, versions, or companion
              files, or update{" "}
              <code className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[13px] text-slate-800">
                previews/{id}.tsx
              </code>
              .
            </p>
            {sandboxError.stack ? (
              <details className="rounded-lg border border-slate-200 bg-slate-50">
                <summary className="cursor-pointer select-none px-3 py-2 text-sm font-medium text-slate-700">
                  Stack trace
                </summary>
                <pre className="max-h-64 overflow-auto border-t border-slate-200 p-3 font-mono text-xs leading-relaxed text-slate-600">
                  {sandboxError.stack}
                </pre>
              </details>
            ) : null}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="relative h-screen w-full overflow-hidden bg-white">
      {!ready ? (
        <div className="absolute inset-0 z-10 flex flex-col items-center justify-center gap-3 bg-white">
          <span
            className="h-5 w-5 animate-spin rounded-full border-2 border-slate-200 border-t-indigo-600 motion-reduce:animate-none"
            aria-hidden="true"
          />
          <p className="text-xs font-medium text-slate-500">{statusMessage}</p>
        </div>
      ) : null}
      {srcDoc ? (
        <iframe
          ref={iframeRef}
          title={`Sandboxed preview: ${id}`}
          sandbox="allow-scripts"
          srcDoc={srcDoc}
          className="block h-full w-full border-0 bg-white"
        />
      ) : null}
    </div>
  );
}

function LazyPreview({ id }: { id: string }) {
  const [Component, setComponent] = useState<ComponentType | null>(null);
  const [sandboxPreview, setSandboxPreview] = useState<LabPreview | null>(null);
  const [missing, setMissing] = useState(false);
  const [failure, setFailure] = useState<Error | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const [dark, setDark] = useState(initialThemeDark);

  useEffect(() => {
    const onThemeMessage = (event: MessageEvent) => {
      const data = event.data as { type?: string; dark?: boolean } | undefined;
      if (data?.type !== "ui-lab-theme") {
        return;
      }
      setDark(Boolean(data.dark));
    };
    window.addEventListener("message", onThemeMessage);
    return () => window.removeEventListener("message", onThemeMessage);
  }, []);

  useEffect(() => {
    let cancelled = false;
    setComponent(null);
    setSandboxPreview(null);
    setFailure(null);
    setMissing(false);
    void reloadKey;

    async function load() {
      try {
        const preview = await fetchPreview(id);
        if (hasExternalRuntime(preview)) {
          if (!cancelled) {
            setSandboxPreview(preview);
          }
          return;
        }
        await ensurePreviewStyles();
        const module = await compilePreview(preview.source);
        if (!cancelled) {
          setComponent(() => module.default);
        }
      } catch (cause) {
        if (cancelled) {
          return;
        }
        if (cause instanceof ApiError && cause.status === 404) {
          setMissing(true);
        } else {
          setFailure(cause instanceof Error ? cause : new Error(String(cause)));
        }
      }
    }
    void load();
    return () => {
      cancelled = true;
    };
  }, [id, reloadKey]);

  if (missing) {
    return <MissingPreview id={id} embed />;
  }
  if (failure) {
    throw failure;
  }
  if (sandboxPreview) {
    return (
      <SandboxFrame
        key={`${id}-${reloadKey}`}
        id={id}
        preview={sandboxPreview}
        initialDark={dark}
        onRetry={() => setReloadKey((value) => value + 1)}
      />
    );
  }
  if (!Component) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-white">
        <span className="sr-only">Loading preview</span>
        <span
          className="h-5 w-5 animate-spin rounded-full border-2 border-slate-200 border-t-indigo-600 motion-reduce:animate-none"
          aria-hidden="true"
        />
      </div>
    );
  }

  return (
    <div
      className={
        dark
          ? "dark min-h-screen bg-slate-950 text-white"
          : "min-h-screen bg-white"
      }
    >
      <Component />
    </div>
  );
}

export function EmbedPreview({ id }: { id: string }) {
  return (
    <div className="min-h-screen bg-white">
      <ErrorBoundary key={id} file={`previews/${id}.tsx`}>
        <LazyPreview id={id} />
      </ErrorBoundary>
    </div>
  );
}
