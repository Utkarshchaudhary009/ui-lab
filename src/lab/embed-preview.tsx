import { type ComponentType, useEffect, useState } from "react";
import { ApiError, fetchPreview } from "./api";
import { ErrorBoundary } from "./error-boundary";
import { compilePreview } from "./runtime";
import { MissingPreview } from "./status-pages";

let tailwindPromise: Promise<unknown> | null = null;

function ensurePreviewStyles(): Promise<unknown> {
  if (!import.meta.env.PROD) {
    return Promise.resolve();
  }
  tailwindPromise ??= import("@tailwindcss/browser");
  return tailwindPromise;
}

function LazyPreview({ id }: { id: string }) {
  const [Component, setComponent] = useState<ComponentType | null>(null);
  const [missing, setMissing] = useState(false);
  const [failure, setFailure] = useState<Error | null>(null);

  useEffect(() => {
    let cancelled = false;
    async function load() {
      try {
        await ensurePreviewStyles();
        const preview = await fetchPreview(id);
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
  }, [id]);

  if (missing) {
    return <MissingPreview id={id} embed />;
  }
  if (failure) {
    throw failure;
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

  return <Component />;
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
