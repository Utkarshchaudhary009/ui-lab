import { SignInButton, UserButton } from "@clerk/react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AgentKeysDialog } from "./agent-keys-dialog";
import {
  deletePreview,
  fetchConfig,
  fetchPreviews,
  type LabConfig,
  type LabSummary,
} from "./api";
import { useLabAuth } from "./auth";
import { CopyCommand } from "./copy-command";
import { filterPreviews } from "./filter";
import { KeyIcon, PlusIcon, SearchIcon, TrashIcon, XIcon } from "./icons";
import { NewPreviewDialog } from "./new-preview-dialog";
import { previewPath } from "./route";
import { ScaledPreview } from "./scaled-frame";

const LOCAL_CREATE_COMMAND = 'bun run lab new "Hero section"';
const HOSTED_CREATE_COMMAND =
  'bun run lab publish preview.tsx --title "Hero section"';

export function Gallery({
  query,
  onQueryChange,
}: {
  query: string;
  onQueryChange: (value: string) => void;
}) {
  const auth = useLabAuth();
  const [previews, setPreviews] = useState<LabSummary[] | null>(null);
  const [config, setConfig] = useState<LabConfig | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [keysDialogOpen, setKeysDialogOpen] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const closeDialog = useCallback(() => setDialogOpen(false), []);
  const closeKeysDialog = useCallback(() => setKeysDialogOpen(false), []);
  const authKey = auth.isLoaded ? (auth.userId ?? "anon") : "loading";

  useEffect(() => {
    if (authKey === "loading") {
      return;
    }
    let cancelled = false;
    setLoadError(null);
    Promise.all([fetchPreviews(reloadKey), fetchConfig()]).then(
      ([items, labConfig]) => {
        if (cancelled) {
          return;
        }
        setPreviews(items);
        setConfig(labConfig);
      },
      (cause: unknown) => {
        if (cancelled) {
          return;
        }
        setLoadError(
          cause instanceof Error ? cause.message : "Could not load previews.",
        );
      },
    );
    return () => {
      cancelled = true;
    };
  }, [reloadKey, authKey]);

  const filtered = useMemo(
    () => filterPreviews(previews ?? [], query),
    [previews, query],
  );
  const requiresAuth = config?.requiresAuth ?? false;
  const canCreate = !requiresAuth || auth.isSignedIn;
  const hasQuery = query.trim().length > 0;
  const createCommand = requiresAuth
    ? HOSTED_CREATE_COMMAND
    : LOCAL_CREATE_COMMAND;
  const isLoading = previews === null && loadError === null;

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (
        event.key !== "/" ||
        event.metaKey ||
        event.ctrlKey ||
        event.altKey ||
        dialogOpen ||
        keysDialogOpen
      ) {
        return;
      }
      const target = event.target;
      if (
        target instanceof HTMLInputElement ||
        target instanceof HTMLTextAreaElement ||
        (target instanceof HTMLElement && target.isContentEditable)
      ) {
        return;
      }
      event.preventDefault();
      searchRef.current?.focus();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [dialogOpen, keysDialogOpen]);

  async function handleDelete(preview: LabSummary) {
    const confirmed = window.confirm(
      `Delete "${preview.title}"? This removes the preview for everyone.`,
    );
    if (!confirmed) {
      return;
    }
    setDeletingId(preview.id);
    setDeleteError(null);
    try {
      await deletePreview(preview.id);
      setPreviews((items) =>
        items ? items.filter((item) => item.id !== preview.id) : items,
      );
    } catch (cause) {
      setDeleteError(
        cause instanceof Error ? cause.message : "Could not delete preview.",
      );
    } finally {
      setDeletingId(null);
    }
  }

  return (
    <div className="min-h-full">
      <header className="sticky top-0 z-20 border-b border-slate-200/80 bg-white/85 backdrop-blur">
        <div className="mx-auto flex max-w-7xl items-center gap-3 px-4 py-3 sm:px-6">
          <a
            href="/"
            aria-label="UI Lab home"
            className="flex items-center gap-2.5 rounded-lg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600"
          >
            <span
              className="flex h-8 w-8 items-center justify-center rounded-lg bg-indigo-600 text-white shadow-sm"
              aria-hidden="true"
            >
              <svg
                width="18"
                height="18"
                viewBox="0 0 24 24"
                fill="none"
                aria-hidden="true"
              >
                <rect
                  x="4"
                  y="4"
                  width="16"
                  height="6"
                  rx="1.5"
                  fill="currentColor"
                />
                <rect
                  x="4"
                  y="13"
                  width="7"
                  height="7"
                  rx="1.5"
                  fill="currentColor"
                  opacity="0.6"
                />
                <rect
                  x="13"
                  y="13"
                  width="7"
                  height="7"
                  rx="1.5"
                  fill="currentColor"
                  opacity="0.6"
                />
              </svg>
            </span>
            <span className="hidden text-sm font-semibold tracking-tight text-slate-900 min-[400px]:inline">
              UI Lab
            </span>
          </a>
          <span
            className="hidden text-sm text-slate-400 sm:inline"
            aria-hidden="true"
          >
            /
          </span>
          <span className="hidden text-sm text-slate-500 sm:inline">
            {requiresAuth
              ? "Hosted component workbench"
              : "Local component workbench"}
          </span>
          <div className="ml-auto flex items-center gap-2">
            {config !== null && auth.isLoaded ? (
              requiresAuth ? (
                auth.isSignedIn ? (
                  <>
                    <button
                      type="button"
                      onClick={() => setKeysDialogOpen(true)}
                      aria-label="Agent keys"
                      className="inline-flex h-11 min-w-11 items-center justify-center gap-2 rounded-lg border border-slate-200 bg-white px-3 text-sm font-medium text-slate-700 transition hover:bg-slate-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600"
                    >
                      <KeyIcon />
                      <span className="hidden md:inline">Agent keys</span>
                    </button>
                    <UserButton showName />
                    <button
                      type="button"
                      onClick={() => setDialogOpen(true)}
                      className="inline-flex h-11 items-center gap-2 rounded-lg bg-indigo-600 px-3 text-sm font-medium text-white shadow-sm transition hover:bg-indigo-500 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600"
                    >
                      <PlusIcon />
                      New preview
                    </button>
                  </>
                ) : (
                  <SignInButton mode="modal">
                    <button
                      type="button"
                      className="inline-flex h-11 items-center rounded-lg bg-indigo-600 px-4 text-sm font-medium text-white shadow-sm transition hover:bg-indigo-500 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600"
                    >
                      Sign in
                    </button>
                  </SignInButton>
                )
              ) : (
                <button
                  type="button"
                  onClick={() => setDialogOpen(true)}
                  className="inline-flex h-11 items-center gap-2 rounded-lg bg-indigo-600 px-3 text-sm font-medium text-white shadow-sm transition hover:bg-indigo-500 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600"
                >
                  <PlusIcon />
                  New preview
                </button>
              )
            ) : null}
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-7xl px-4 py-6 sm:px-6 sm:py-8">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <div className="flex items-center gap-2.5">
              <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
                Previews
              </h1>
              <span className="rounded-full bg-slate-200/70 px-2 py-0.5 text-xs font-medium tabular-nums text-slate-600">
                {previews?.length ?? 0}
              </span>
            </div>
            <p className="mt-1 text-sm text-slate-600">
              {requiresAuth
                ? "Publish components with the CLI, API, or MCP and open them here instantly."
                : "Edit a file in previews/ and it updates live."}
            </p>
          </div>
          <div className="relative w-full sm:w-72">
            <label htmlFor="preview-search" className="sr-only">
              Search previews
            </label>
            <SearchIcon
              className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-500"
              size={16}
            />
            <input
              ref={searchRef}
              id="preview-search"
              type="search"
              value={query}
              onChange={(event) => onQueryChange(event.target.value)}
              placeholder="Search previews"
              autoComplete="off"
              className="h-11 w-full rounded-lg border border-slate-200 bg-white pl-9 pr-11 text-sm text-slate-900 placeholder:text-slate-500 focus:border-indigo-400 focus:outline-none focus:ring-2 focus:ring-indigo-100 [&::-webkit-search-cancel-button]:hidden"
            />
            {hasQuery ? (
              <button
                type="button"
                onClick={() => {
                  onQueryChange("");
                  searchRef.current?.focus();
                }}
                aria-label="Clear search"
                className="absolute right-0 top-1/2 inline-flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-lg text-slate-500 transition hover:bg-slate-100 hover:text-slate-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600"
              >
                <XIcon size={14} />
              </button>
            ) : (
              <kbd className="pointer-events-none absolute right-3 top-1/2 hidden -translate-y-1/2 rounded border border-slate-200 bg-slate-50 px-1.5 py-0.5 font-mono text-[11px] text-slate-600 sm:block">
                /
              </kbd>
            )}
          </div>
        </div>

        {deleteError ? (
          <p
            role="alert"
            className="mt-4 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700"
          >
            {deleteError}
          </p>
        ) : null}

        {isLoading ? (
          <div
            role="status"
            aria-label="Loading previews"
            className="mt-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-3"
          >
            {[0, 1, 2].map((item) => (
              <div
                key={item}
                className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm"
              >
                <div className="aspect-[16/10] w-full animate-pulse bg-slate-100 motion-reduce:animate-none" />
                <div className="space-y-2 border-t border-slate-100 px-4 py-3">
                  <div className="h-4 w-1/2 animate-pulse rounded bg-slate-200 motion-reduce:animate-none" />
                  <div className="h-3 w-2/3 animate-pulse rounded bg-slate-100 motion-reduce:animate-none" />
                </div>
              </div>
            ))}
          </div>
        ) : loadError ? (
          <section
            role="alert"
            className="mt-6 flex flex-col items-center rounded-2xl border border-red-200 bg-red-50 px-6 py-12 text-center"
          >
            <h2 className="text-base font-semibold tracking-tight text-red-800">
              Could not load previews
            </h2>
            <p className="mt-1 max-w-md text-sm text-red-700">{loadError}</p>
            <button
              type="button"
              onClick={() => {
                setPreviews(null);
                setReloadKey((value) => value + 1);
              }}
              className="mt-4 inline-flex h-11 items-center rounded-lg bg-slate-900 px-4 text-sm font-medium text-white transition hover:bg-slate-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600"
            >
              Try again
            </button>
          </section>
        ) : previews && previews.length === 0 ? (
          <section className="mt-6 flex flex-col items-center rounded-2xl border border-dashed border-slate-300 bg-white px-6 py-16 text-center">
            <div
              className="flex h-12 w-12 items-center justify-center rounded-xl bg-indigo-50 text-indigo-600"
              aria-hidden="true"
            >
              <svg
                width="24"
                height="24"
                viewBox="0 0 24 24"
                fill="none"
                aria-hidden="true"
              >
                <rect
                  x="4"
                  y="4"
                  width="16"
                  height="6"
                  rx="1.5"
                  fill="currentColor"
                />
                <rect
                  x="4"
                  y="13"
                  width="7"
                  height="7"
                  rx="1.5"
                  fill="currentColor"
                  opacity="0.5"
                />
                <rect
                  x="13"
                  y="13"
                  width="7"
                  height="7"
                  rx="1.5"
                  fill="currentColor"
                  opacity="0.5"
                />
              </svg>
            </div>
            <h2 className="mt-4 text-lg font-semibold tracking-tight text-slate-900">
              Your lab is empty
            </h2>
            <p className="mt-1 max-w-sm text-sm leading-relaxed text-slate-600">
              Ask your AI agent to publish a component, or publish one yourself
              from the command line. It appears here the moment it is saved.
            </p>
            <div className="mt-5 flex flex-col items-center gap-2 sm:flex-row">
              {requiresAuth && !auth.isSignedIn ? (
                <SignInButton mode="modal">
                  <button
                    type="button"
                    className="inline-flex h-11 items-center rounded-lg bg-indigo-600 px-4 text-sm font-medium text-white shadow-sm transition hover:bg-indigo-500 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600"
                  >
                    Sign in
                  </button>
                </SignInButton>
              ) : canCreate ? (
                <button
                  type="button"
                  onClick={() => setDialogOpen(true)}
                  className="inline-flex h-11 items-center gap-2 rounded-lg bg-indigo-600 px-4 text-sm font-medium text-white shadow-sm transition hover:bg-indigo-500 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600"
                >
                  <PlusIcon />
                  New preview
                </button>
              ) : null}
              <CopyCommand command={createCommand} />
            </div>
            <code className="mt-4 max-w-full overflow-x-auto rounded-lg bg-slate-900 px-3 py-2 font-mono text-xs text-slate-100">
              {createCommand}
            </code>
          </section>
        ) : filtered.length === 0 ? (
          <section className="mt-6 flex flex-col items-center rounded-2xl border border-dashed border-slate-300 bg-white px-6 py-14 text-center">
            <p className="text-sm text-slate-600">
              No previews match{" "}
              <span className="font-medium text-slate-900">
                “{query.trim()}”
              </span>
              .
            </p>
            <button
              type="button"
              onClick={() => {
                onQueryChange("");
                searchRef.current?.focus();
              }}
              className="mt-3 inline-flex h-11 items-center rounded-lg border border-slate-200 bg-white px-4 text-sm font-medium text-slate-700 transition hover:bg-slate-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600"
            >
              Clear search
            </button>
          </section>
        ) : (
          <ul className="mt-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
            {filtered.map((preview) => (
              <li
                key={preview.id}
                className="group overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm transition hover:border-slate-300 hover:shadow-md"
              >
                <a
                  href={previewPath(preview.id)}
                  aria-label={`Open ${preview.title}`}
                  className="block focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-indigo-600"
                >
                  <ScaledPreview id={preview.id} />
                </a>
                <div className="flex items-start gap-3 border-t border-slate-100 px-4 py-3">
                  <div className="min-w-0 flex-1">
                    <a
                      href={previewPath(preview.id)}
                      className="block truncate text-sm font-semibold text-slate-900 transition hover:text-indigo-600 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600"
                    >
                      {preview.title}
                    </a>
                    <p className="mt-0.5 truncate font-mono text-xs text-slate-500">
                      previews/{preview.id}.tsx
                    </p>
                    {preview.description ? (
                      <p className="mt-1 line-clamp-1 text-xs text-slate-600">
                        {preview.description}
                      </p>
                    ) : null}
                    {preview.tags.length > 0 ||
                    preview.shadcnTheme ||
                    (preview.libraryCount ?? 0) > 0 ||
                    (preview.dependencies &&
                      Object.keys(preview.dependencies).length > 0) ? (
                      <div className="mt-2 flex flex-wrap gap-1.5">
                        {preview.shadcnTheme ? (
                          <span className="rounded-md bg-indigo-50 px-1.5 py-0.5 text-[11px] font-medium text-indigo-700">
                            shadcn/ui
                          </span>
                        ) : null}
                        {(() => {
                          const libCount =
                            preview.libraryCount ??
                            (preview.dependencies
                              ? Object.keys(preview.dependencies).length
                              : 0);
                          return libCount > 0 ? (
                            <span className="rounded-md bg-slate-100 px-1.5 py-0.5 text-[11px] font-medium tabular-nums text-slate-600">
                              {libCount} {libCount === 1 ? "lib" : "libs"}
                            </span>
                          ) : null;
                        })()}
                        {preview.tags.map((tag) => (
                          <span
                            key={tag}
                            className="rounded-md bg-slate-100 px-1.5 py-0.5 text-[11px] font-medium text-slate-600"
                          >
                            {tag}
                          </span>
                        ))}
                      </div>
                    ) : null}
                  </div>
                  {!requiresAuth || preview.canManage ? (
                    <button
                      type="button"
                      onClick={() => handleDelete(preview)}
                      disabled={deletingId === preview.id}
                      aria-label={`Delete ${preview.title}`}
                      title="Delete preview"
                      className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-lg text-slate-500 transition hover:bg-red-50 hover:text-red-600 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600 disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      <TrashIcon />
                    </button>
                  ) : null}
                </div>
              </li>
            ))}
          </ul>
        )}
      </main>

      {dialogOpen ? <NewPreviewDialog onClose={closeDialog} /> : null}
      {keysDialogOpen ? <AgentKeysDialog onClose={closeKeysDialog} /> : null}
    </div>
  );
}
