import { type ComponentType, useEffect, useState } from "react";
import { ErrorBoundary } from "./error-boundary";
import type { PreviewModule } from "./preview-types";
import { getPreview } from "./registry";
import { MissingPreview } from "./status-pages";

function LazyPreview({ load }: { load: () => Promise<PreviewModule> }) {
  const [Component, setComponent] = useState<ComponentType | null>(null);
  const [error, setError] = useState<Error | null>(null);

  useEffect(() => {
    let cancelled = false;
    load().then(
      (module) => {
        if (!cancelled) {
          setComponent(() => module.default);
        }
      },
      (cause: unknown) => {
        if (!cancelled) {
          setError(cause instanceof Error ? cause : new Error(String(cause)));
        }
      },
    );
    return () => {
      cancelled = true;
    };
  }, [load]);

  if (error) {
    throw error;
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
  const preview = getPreview(id);
  if (!preview) {
    return <MissingPreview id={id} embed />;
  }
  return (
    <div className="min-h-screen bg-white">
      <ErrorBoundary key={id} file={`previews/${id}.tsx`}>
        <LazyPreview load={preview.load} />
      </ErrorBoundary>
    </div>
  );
}
