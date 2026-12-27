import { useEffect, useState } from "react";
import {
  ApiError,
  deletePreview,
  fetchConfig,
  fetchPreview,
  fetchPreviewVersions,
  type LabConfig,
  type LabPreview,
  restorePreviewVersion,
  setPreviewSaved,
} from "./api";
import { useLabAuth } from "./auth";
import { CopyCommand } from "./copy-command";
import type { PreviewRevisionSummary } from "./core";
import {
  ArrowLeftIcon,
  BookmarkIcon,
  ExpandIcon,
  ExternalIcon,
  HistoryIcon,
  MonitorIcon,
  PhoneIcon,
  TabletIcon,
  TrashIcon,
  XIcon,
} from "./icons";
import { embedPath } from "./route";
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
  const auth = useLabAuth();
  const [preview, setPreview] = useState<LabPreview | null>(null);
  const [config, setConfig] = useState<LabConfig>({ requiresAuth: false });
  const [status, setStatus] = useState<
    "loading" | "ready" | "missing" | "error"
  >("loading");
  const [loadError, setLoadError] = useState<string | null>(null);
  const [viewport, setViewport] = useState<ViewportKey>("full");
  const [loaded, setLoaded] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [saving, setSaving] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [versions, setVersions] = useState<PreviewRevisionSummary[]>([]);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [restoringRef, setRestoringRef] = useState<string | null>(null);
  const [iframeKey, setIframeKey] = useState(0);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const authKey = auth.isLoaded ? (auth.userId ?? "anon") : "loading";

  useEffect(() => {
    if (authKey === "loading") {
      return;
    }
    let cancelled = false;
    setStatus("loading");
    setLoadError(null);
    Promise.all([fetchPreview(id), fetchConfig()]).then(
      ([record, labConfig]) => {
        if (cancelled) {
          return;
        }
        setPreview(record);
        setConfig(labConfig);
        setStatus("ready");
        document.title = `${record.title} · UI Lab`;
      },
      (cause: unknown) => {
        if (cancelled) {
          return;
        }
        if (cause instanceof ApiError && cause.status === 404) {
          setStatus("missing");
          return;
        }
        setLoadError(
          cause instanceof Error ? cause.message : "Could not load preview.",
        );
        setStatus("error");
      },
    );
    return () => {
      cancelled = true;
    };
  }, [id, authKey]);

  if (status === "loading") {
    return (
      <div className="flex min-h-dvh items-center justify-center bg-slate-100">
        <span className="sr-only">Loading preview</span>
        <span
          className="h-6 w-6 animate-spin rounded-full border-2 border-slate-200 border-t-indigo-600 motion-reduce:animate-none"
          aria-hidden="true"
        />
      </div>
    );
  }

  if (status === "missing") {
    return <MissingPreview id={id} />;
  }

  if (status === "error" || !preview) {
    return (
      <main className="flex min-h-dvh items-center justify-center px-6 py-16">
        <div className="w-full max-w-md rounded-2xl border border-red-200 bg-white p-8 text-center shadow-sm">
          <p className="text-xs font-semibold uppercase tracking-widest text-red-600">
            Could not load preview
          </p>
          <p className="mt-2 text-sm text-slate-700">
            {loadError ?? "Unexpected error."}
          </p>
          <a
            href="/"
            className="mt-6 inline-flex h-11 items-center gap-2 rounded-lg bg-slate-900 px-4 text-sm font-medium text-white transition hover:bg-slate-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600"
          >
            <ArrowLeftIcon />
            All previews
          </a>
        </div>
      </main>
    );
  }

  const active =
    VIEWPORTS.find((item) => item.key === viewport) ?? VIEWPORTS[3];
  const canManage = !config.requiresAuth || preview.canManage;

  async function handleToggleSaved() {
    if (!preview) {
      return;
    }
    setSaving(true);
    setDeleteError(null);
    try {
      const updated = await setPreviewSaved(preview.id, !preview.saved);
      setPreview(updated);
    } catch (cause) {
      setDeleteError(
        cause instanceof Error ? cause.message : "Could not update save state.",
      );
    } finally {
      setSaving(false);
    }
  }

  async function handleToggleHistory() {
    if (!preview) {
      return;
    }
    if (historyOpen) {
      setHistoryOpen(false);
      return;
    }
    setHistoryOpen(true);
    setHistoryLoading(true);
    setDeleteError(null);
    try {
      const data = await fetchPreviewVersions(preview.id);
      setVersions(data.versions);
    } catch (cause) {
      setDeleteError(
        cause instanceof Error ? cause.message : "Could not load history.",
      );
    } finally {
      setHistoryLoading(false);
    }
  }

  async function handleRestore(ref: string) {
    if (!preview) {
      return;
    }
    setRestoringRef(ref);
    setDeleteError(null);
    try {
      const updated = await restorePreviewVersion(preview.id, ref);
      setPreview(updated);
      setLoaded(false);
      setIframeKey((value) => value + 1);
      const data = await fetchPreviewVersions(preview.id);
      setVersions(data.versions);
    } catch (cause) {
      setDeleteError(
        cause instanceof Error ? cause.message : "Could not restore version.",
      );
    } finally {
      setRestoringRef(null);
    }
  }

  async function handleDelete() {
    if (!preview) {
      return;
    }
    const confirmed = window.confirm(
      `Delete "${preview.title}"? This removes the preview for everyone.`,
    );
    if (!confirmed) {
      return;
    }
    setDeleting(true);
    setDeleteError(null);
    try {
      await deletePreview(preview.id);
      window.location.assign("/");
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
            href="/"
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
            <div className="hidden md:block">
              <CopyCommand command={preview.url} label="Copy link" />
            </div>
            <button
              type="button"
              onClick={handleToggleHistory}
              aria-pressed={historyOpen}
              aria-label="Version history"
              className={`inline-flex h-11 min-w-11 items-center justify-center gap-1.5 rounded-lg border px-2.5 text-sm font-medium transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600 ${
                historyOpen
                  ? "border-indigo-200 bg-indigo-50 text-indigo-700"
                  : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
              }`}
            >
              <HistoryIcon />
              <span className="hidden lg:inline">v{preview.version ?? 1}</span>
            </button>
            {canManage ? (
              <button
                type="button"
                onClick={handleToggleSaved}
                disabled={saving}
                aria-pressed={Boolean(preview.saved)}
                aria-label={preview.saved ? "Unsave preview" : "Save preview"}
                title={
                  preview.saved
                    ? "Saved — kept indefinitely"
                    : "Unsaved — auto-deletes after 30 days"
                }
                className={`inline-flex h-11 min-w-11 items-center justify-center gap-1.5 rounded-lg border px-2.5 text-sm font-medium transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600 disabled:cursor-not-allowed disabled:opacity-50 ${
                  preview.saved
                    ? "border-indigo-200 bg-indigo-50 text-indigo-700 hover:bg-indigo-100"
                    : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
                }`}
              >
                <BookmarkIcon filled={Boolean(preview.saved)} />
                <span className="hidden lg:inline">
                  {preview.saved ? "Saved" : "Save"}
                </span>
              </button>
            ) : null}
            <a
              href={embedPath(preview.id)}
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

      <main className="relative min-h-0 flex-1 overflow-auto bg-slate-100 p-3 sm:p-5">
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
            key={iframeKey}
            title={`Preview: ${preview.title}`}
            src={embedPath(preview.id)}
            onLoad={() => setLoaded(true)}
            className="block h-full w-full border-0 bg-white"
          />
        </div>
        {historyOpen ? (
          <aside
            aria-label="Version history"
            className="fixed right-4 top-20 z-30 w-80 max-w-[calc(100vw-2rem)] overflow-hidden rounded-xl border border-slate-200 bg-white shadow-lg"
          >
            <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3">
              <h2 className="text-sm font-semibold text-slate-900">
                Version history
              </h2>
              <button
                type="button"
                onClick={() => setHistoryOpen(false)}
                aria-label="Close history"
                className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-slate-500 transition hover:bg-slate-100 hover:text-slate-900"
              >
                <XIcon size={14} />
              </button>
            </div>
            <div className="max-h-96 overflow-y-auto p-2">
              {historyLoading ? (
                <p className="px-2 py-4 text-center text-xs text-slate-500">
                  Loading versions…
                </p>
              ) : versions.length === 0 ? (
                <p className="px-2 py-4 text-center text-xs text-slate-500">
                  No versions yet.
                </p>
              ) : (
                <ul className="space-y-1">
                  {versions.map((item) => {
                    const isHead = item.version === (preview.version ?? 1);
                    return (
                      <li
                        key={`${item.previewId}@${item.version}`}
                        className="flex items-start justify-between gap-2 rounded-lg px-2.5 py-2 hover:bg-slate-50"
                      >
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1.5">
                            <span className="font-mono text-xs font-semibold text-slate-900">
                              v{item.version}
                            </span>
                            <span className="font-mono text-[11px] text-slate-500">
                              {item.rev}
                            </span>
                            {isHead ? (
                              <span className="rounded bg-indigo-50 px-1.5 py-0.5 text-[10px] font-medium text-indigo-700">
                                HEAD
                              </span>
                            ) : null}
                          </div>
                          {item.message ? (
                            <p className="mt-0.5 truncate text-xs text-slate-700">
                              {item.message}
                            </p>
                          ) : null}
                          <p className="mt-0.5 text-[11px] text-slate-500">
                            {new Date(item.createdAt).toLocaleString()}
                          </p>
                        </div>
                        {canManage && !isHead ? (
                          <button
                            type="button"
                            onClick={() => handleRestore(`v${item.version}`)}
                            disabled={restoringRef !== null}
                            className="shrink-0 rounded-md border border-slate-200 bg-white px-2 py-1 text-xs font-medium text-slate-700 transition hover:bg-slate-100 disabled:opacity-50"
                          >
                            {restoringRef === `v${item.version}`
                              ? "Restoring…"
                              : "Restore"}
                          </button>
                        ) : null}
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          </aside>
        ) : null}
      </main>
    </div>
  );
}
