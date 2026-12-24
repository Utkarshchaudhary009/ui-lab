import { useState } from "react";
import {
  ArrowLeftIcon,
  ExpandIcon,
  ExternalIcon,
  MonitorIcon,
  PhoneIcon,
  TabletIcon,
  TrashIcon,
} from "./icons";
import { getPreview } from "./registry";
import { embedHash } from "./route";
import { MissingPreview } from "./status-pages";

type ViewportKey = "mobile" | "tablet" | "desktop" | "full";

const VIEWPORTS = [
  { key: "mobile", label: "Mobile", width: 390, Icon: PhoneIcon },
  { key: "tablet", label: "Tablet", width: 768, Icon: TabletIcon },
  { key: "desktop", label: "Desktop", width: 1280, Icon: MonitorIcon },
  { key: "full", label: "Full width", width: undefined, Icon: ExpandIcon },
] as const satisfies ReadonlyArray<{
  key: ViewportKey;
  label: string;
  width: number | undefined;
  Icon: typeof PhoneIcon;
}>;

export function PreviewPage({ id }: { id: string }) {
  const preview = getPreview(id);
  const [viewport, setViewport] = useState<ViewportKey>("full");
  const [loaded, setLoaded] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  if (!preview) {
    return <MissingPreview id={id} />;
  }

  const active =
    VIEWPORTS.find((item) => item.key === viewport) ?? VIEWPORTS[3];
  const canManage = import.meta.env.DEV;

  async function handleDelete() {
    if (!preview) {
      return;
    }
    const confirmed = window.confirm(
      `Delete "${preview.title}"? This removes previews/${preview.id}.tsx.`,
    );
    if (!confirmed) {
      return;
    }
    setDeleting(true);
    setDeleteError(null);
    try {
      const response = await fetch(
        `/api/lab/previews?id=${encodeURIComponent(preview.id)}`,
        {
          method: "DELETE",
        },
      );
      if (!response.ok) {
        const data = (await response.json().catch(() => ({}))) as {
          error?: string;
        };
        throw new Error(data.error ?? "Could not delete preview.");
      }
      window.location.hash = "#/";
      window.location.reload();
    } catch (cause) {
      setDeleteError(
        cause instanceof Error ? cause.message : "Could not delete preview.",
      );
      setDeleting(false);
    }
  }

  return (
    <div className="flex h-dvh flex-col overflow-hidden">
      <header className="shrink-0 border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-[1440px] flex-wrap items-center gap-x-3 gap-y-2 px-3 py-2.5 sm:px-6 sm:py-3">
          <a
            href="#/"
            className="inline-flex h-11 min-w-11 items-center justify-center gap-1.5 rounded-lg px-2 text-sm font-medium text-slate-600 transition hover:bg-slate-100 hover:text-slate-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600"
            aria-label="Back to all previews"
          >
            <ArrowLeftIcon size={18} />
            <span className="hidden sm:inline">All previews</span>
          </a>
          <span
            className="hidden h-5 w-px bg-slate-200 sm:block"
            aria-hidden="true"
          />
          <div className="min-w-0 flex-1">
            <h1 className="truncate text-sm font-semibold tracking-tight text-slate-900">
              {preview.title}
            </h1>
            <p className="truncate font-mono text-xs text-slate-500">
              previews/{preview.id}.tsx
            </p>
          </div>
          <div className="flex items-center gap-1.5">
            <a
              href={embedHash(preview.id)}
              target="_blank"
              rel="noreferrer"
              aria-label="Open standalone in a new tab"
              className="inline-flex h-11 min-w-11 items-center justify-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 text-sm font-medium text-slate-700 transition hover:bg-slate-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600"
            >
              <ExternalIcon />
              <span className="hidden lg:inline">Standalone</span>
            </a>
            {canManage ? (
              <button
                type="button"
                onClick={handleDelete}
                disabled={deleting}
                aria-label={`Delete ${preview.title}`}
                className="inline-flex h-11 min-w-11 items-center justify-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 text-sm font-medium text-slate-600 transition hover:border-red-200 hover:bg-red-50 hover:text-red-600 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600 disabled:cursor-not-allowed disabled:opacity-50"
              >
                <TrashIcon />
                <span className="hidden lg:inline">
                  {deleting ? "Deleting…" : "Delete"}
                </span>
              </button>
            ) : null}
          </div>
          <fieldset
            aria-label="Preview viewport width"
            className="order-last flex w-full items-center justify-center gap-0.5 rounded-lg border border-slate-200 bg-slate-50 p-0.5 sm:order-none sm:w-auto"
          >
            {VIEWPORTS.map(({ key, label, width, Icon }) => {
              const isActive = viewport === key;
              return (
                <button
                  key={key}
                  type="button"
                  onClick={() => setViewport(key)}
                  aria-pressed={isActive}
                  aria-label={width ? `${label} (${width}px)` : label}
                  title={width ? `${label} · ${width}px` : label}
                  className={`inline-flex h-11 items-center gap-1 rounded-md px-2 text-xs font-medium transition sm:gap-1.5 sm:px-2.5 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600 ${
                    isActive
                      ? "bg-white text-slate-900 shadow-sm ring-1 ring-slate-200"
                      : "text-slate-500 hover:text-slate-900"
                  }`}
                >
                  <Icon size={15} />
                  <span>{width ? label : "Full"}</span>
                </button>
              );
            })}
          </fieldset>
        </div>
      </header>

      {deleteError ? (
        <p
          role="alert"
          className="shrink-0 border-b border-red-200 bg-red-50 px-4 py-2 text-sm text-red-700 sm:px-6"
        >
          {deleteError}
        </p>
      ) : null}

      <main className="min-h-0 flex-1 overflow-auto bg-slate-100 p-3 sm:p-5">
        <div
          className="relative mx-auto h-full overflow-hidden rounded-xl bg-white shadow-sm ring-1 ring-slate-200"
          style={{
            width: active.width ? `${active.width}px` : "100%",
          }}
        >
          {!loaded ? (
            <div className="absolute inset-0 z-10 flex items-center justify-center bg-white">
              <span className="sr-only">Loading preview</span>
              <span
                className="h-5 w-5 animate-spin rounded-full motion-reduce:animate-none border-2 border-slate-200 border-t-indigo-600"
                aria-hidden="true"
              />
            </div>
          ) : null}
          <iframe
            title={`Preview: ${preview.title}`}
            src={embedHash(preview.id)}
            onLoad={() => setLoaded(true)}
            className="block h-full w-full border-0 bg-white"
          />
        </div>
      </main>
    </div>
  );
}
