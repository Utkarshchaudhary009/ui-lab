import { useCallback, useEffect, useRef, useState } from "react";
import {
  ApiError,
  deletePreview,
  fetchConfig,
  fetchPreview,
  type LabConfig,
  type LabPreview,
} from "./api";
import { useLabAuth } from "./auth";
import { CopyCommand } from "./copy-command";
import {
  ArrowLeftIcon,
  ExpandIcon,
  ExternalIcon,
  MonitorIcon,
  MoonIcon,
  PackageIcon,
  PhoneIcon,
  SunIcon,
  TabletIcon,
  TrashIcon,
} from "./icons";
import { resolvedPackageMap } from "./libraries";
import { LibrariesDrawer } from "./libraries-drawer";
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
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [librariesOpen, setLibrariesOpen] = useState(false);
  const [darkPreview, setDarkPreview] = useState(false);
  const [iframeKey, setIframeKey] = useState(0);
  const iframeRef = useRef<HTMLIFrameElement>(null);
  const closeLibraries = useCallback(() => setLibrariesOpen(false), []);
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
  const packageCount = Object.keys(
    resolvedPackageMap({
      source: preview.source,
      dependencies: preview.dependencies,
      files: preview.files,
    }),
  ).length;
  const fileCount = preview.files ? Object.keys(preview.files).length : 0;
  const libraryBadgeCount = packageCount + fileCount;
  const previewSrc = darkPreview
    ? `${embedPath(preview.id)}?theme=dark`
    : embedPath(preview.id);

  function toggleDarkPreview() {
    const next = !darkPreview;
    setDarkPreview(next);
    iframeRef.current?.contentWindow?.postMessage(
      { type: "ui-lab-theme", dark: next },
      "*",
    );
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
            <button
              type="button"
              onClick={toggleDarkPreview}
              aria-pressed={darkPreview}
              aria-label={
                darkPreview
                  ? "Switch preview to light mode"
                  : "Switch preview to dark mode"
              }
              title={darkPreview ? "Light mode" : "Dark mode"}
              className={`inline-flex h-11 min-w-11 items-center justify-center rounded-lg border px-2.5 text-sm font-medium transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600 ${
                darkPreview
                  ? "border-slate-700 bg-slate-900 text-slate-100 hover:bg-slate-800"
                  : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
              }`}
            >
              {darkPreview ? <SunIcon size={16} /> : <MoonIcon size={16} />}
            </button>
            <button
              type="button"
              onClick={() => setLibrariesOpen(true)}
              aria-label="Open libraries and styles"
              className="inline-flex h-11 min-w-11 items-center justify-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 text-sm font-medium text-slate-700 transition hover:bg-slate-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600"
            >
              <PackageIcon size={16} />
              <span className="hidden lg:inline">Libraries</span>
              {libraryBadgeCount > 0 ? (
                <span className="rounded-full bg-indigo-50 px-1.5 py-0.5 text-[11px] font-semibold tabular-nums text-indigo-700">
                  {libraryBadgeCount}
                </span>
              ) : null}
            </button>
            <div className="hidden md:block">
              <CopyCommand command={preview.url} label="Copy link" />
            </div>
            <a
              href={previewSrc}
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
            key={iframeKey}
            ref={iframeRef}
            title={`Preview: ${preview.title}`}
            src={previewSrc}
            onLoad={() => {
              setLoaded(true);
              if (darkPreview) {
                iframeRef.current?.contentWindow?.postMessage(
                  { type: "ui-lab-theme", dark: true },
                  "*",
                );
              }
            }}
            className="block h-full w-full border-0 bg-white"
          />
        </div>
      </main>
      {librariesOpen ? (
        <LibrariesDrawer
          preview={preview}
          canManage={canManage}
          onClose={closeLibraries}
          onUpdated={(next) => {
            setPreview(next);
            setLoaded(false);
            setIframeKey((value) => value + 1);
          }}
        />
      ) : null}
    </div>
  );
}
