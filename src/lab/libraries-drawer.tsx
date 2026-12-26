import { useEffect, useMemo, useRef, useState } from "react";
import { type LabPreview, updatePreview } from "./api";
import { CopyCommand } from "./copy-command";
import {
  CheckIcon,
  FileCodeIcon,
  PackageIcon,
  PaletteIcon,
  PlusIcon,
  SearchIcon,
  TrashIcon,
  XIcon,
} from "./icons";
import {
  collectPreviewImports,
  normalizeVirtualPath,
  POPULAR_LIBRARIES,
  type PreviewDependencies,
  type PreviewFiles,
  parsePackageSpec,
  resolvedPackageMap,
  shouldUseShadcnTheme,
} from "./libraries";
import {
  loadShadcnCatalog,
  type NpmSearchResult,
  searchNpmPackages,
} from "./libraries-api";
import { type CatalogEntry, resolveRegistryItems } from "./shadcn";

type DrawerTab = "packages" | "shadcn" | "styles" | "files";

type LibrariesDrawerProps = {
  preview: LabPreview;
  canManage: boolean;
  onClose: () => void;
  onUpdated: (next: LabPreview) => void;
};

export function LibrariesDrawer({
  preview,
  canManage,
  onClose,
  onUpdated,
}: LibrariesDrawerProps) {
  const [tab, setTab] = useState<DrawerTab>("packages");
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [pkgInput, setPkgInput] = useState("");
  const [npmResults, setNpmResults] = useState<NpmSearchResult[]>([]);
  const [searchingNpm, setSearchingNpm] = useState(false);

  const [catalog, setCatalog] = useState<CatalogEntry[]>([]);
  const [shadcnQuery, setShadcnQuery] = useState("");
  const [registryUrl, setRegistryUrl] = useState("");

  const [cssDraft, setCssDraft] = useState(preview.css ?? "");
  const [newFilePath, setNewFilePath] = useState("");
  const [activeFile, setActiveFile] = useState<string | null>(
    Object.keys(preview.files ?? {})[0] ?? null,
  );
  const [fileDraft, setFileDraft] = useState(
    activeFile ? (preview.files?.[activeFile] ?? "") : "",
  );

  const drawerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setCssDraft(preview.css ?? "");
  }, [preview.css]);

  useEffect(() => {
    if (
      activeFile &&
      preview.files &&
      Object.hasOwn(preview.files, activeFile)
    ) {
      setFileDraft(preview.files[activeFile] ?? "");
    } else {
      const first = Object.keys(preview.files ?? {})[0] ?? null;
      setActiveFile(first);
      setFileDraft(first ? (preview.files?.[first] ?? "") : "");
    }
  }, [preview.files, activeFile]);

  useEffect(() => {
    const previouslyFocused =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;
    const focusTimer = window.setTimeout(() => {
      drawerRef.current
        ?.querySelector<HTMLElement>(
          "button:not([disabled]), input:not([disabled]), textarea:not([disabled]), a[href]",
        )
        ?.focus();
    }, 0);
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        onClose();
        return;
      }
      if (event.key !== "Tab") {
        return;
      }
      const container = drawerRef.current;
      if (!container) {
        return;
      }
      const focusable = [
        ...container.querySelectorAll<HTMLElement>(
          "button:not([disabled]), input:not([disabled]), textarea:not([disabled]), a[href]",
        ),
      ];
      if (focusable.length === 0) {
        return;
      }
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last?.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first?.focus();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.clearTimeout(focusTimer);
      window.removeEventListener("keydown", onKeyDown);
      if (previouslyFocused?.isConnected) {
        previouslyFocused.focus();
      }
    };
  }, [onClose]);

  useEffect(() => {
    if (tab !== "shadcn" || catalog.length > 0) {
      return;
    }
    let cancelled = false;
    loadShadcnCatalog().then((items) => {
      if (!cancelled) {
        setCatalog(items);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [tab, catalog.length]);

  useEffect(() => {
    const query = pkgInput.trim();
    const hasVersionPin = query.startsWith("@")
      ? query.indexOf("@", 1) > 0
      : query.includes("@");
    if (tab !== "packages" || query.length < 2 || hasVersionPin) {
      setNpmResults([]);
      setSearchingNpm(false);
      return;
    }
    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      setSearchingNpm(true);
      const hits = await searchNpmPackages(query, controller.signal);
      if (!controller.signal.aborted) {
        setNpmResults(hits);
        setSearchingNpm(false);
      }
    }, 220);
    return () => {
      controller.abort();
      window.clearTimeout(timer);
    };
  }, [pkgInput, tab]);

  const analysis = useMemo(
    () => collectPreviewImports(preview.source, preview.files),
    [preview.source, preview.files],
  );
  const allPackages = useMemo(
    () =>
      resolvedPackageMap({
        source: preview.source,
        dependencies: preview.dependencies,
        files: preview.files,
      }),
    [preview.source, preview.dependencies, preview.files],
  );
  const declaredDeps = preview.dependencies ?? {};
  const files = preview.files ?? {};
  const fileNames = useMemo(() => Object.keys(files).sort(), [files]);
  const themeActive = shouldUseShadcnTheme(preview);

  const filteredCatalog = useMemo(() => {
    const needle = shadcnQuery.trim().toLowerCase();
    if (!needle) {
      return catalog;
    }
    return catalog.filter(
      (item) =>
        item.name.toLowerCase().includes(needle) ||
        item.description?.toLowerCase().includes(needle),
    );
  }, [catalog, shadcnQuery]);

  const agentCommand = `bun run lab publish previews/${preview.id}.tsx --id ${preview.id}`;

  async function savePatch(
    patch: Parameters<typeof updatePreview>[1],
    label: string,
    successText: string,
  ) {
    setBusy(label);
    setError(null);
    setNotice(null);
    try {
      const updated = await updatePreview(preview.id, patch);
      onUpdated(updated);
      setNotice(successText);
    } catch (cause) {
      setError(
        cause instanceof Error ? cause.message : "Could not save changes.",
      );
    } finally {
      setBusy(null);
    }
  }

  async function handleAddPackage(raw: string) {
    try {
      const { name, version } = parsePackageSpec(raw);
      const nextDeps: PreviewDependencies = {
        ...declaredDeps,
        [name]: version,
      };
      setPkgInput("");
      setNpmResults([]);
      await savePatch(
        { dependencies: nextDeps },
        `pkg:${name}`,
        `Added ${name}${version !== "latest" ? `@${version}` : ""}.`,
      );
    } catch (cause) {
      setError(
        cause instanceof Error ? cause.message : "Invalid package name.",
      );
    }
  }

  async function handleRemovePackage(name: string) {
    const nextDeps: PreviewDependencies = { ...declaredDeps };
    delete nextDeps[name];
    await savePatch(
      { dependencies: Object.keys(nextDeps).length > 0 ? nextDeps : {} },
      `rm:${name}`,
      `Removed ${name}.`,
    );
  }

  async function handleInstallShadcn(target: string) {
    setBusy(`shadcn:${target}`);
    setError(null);
    setNotice(null);
    try {
      const bundle = await resolveRegistryItems([target], {
        existingFiles: files,
      });
      const mergedFiles: PreviewFiles = { ...files, ...bundle.files };
      const mergedDeps: PreviewDependencies = {
        ...bundle.dependencies,
        ...declaredDeps,
      };
      const updated = await updatePreview(preview.id, {
        files: mergedFiles,
        dependencies: mergedDeps,
        shadcnTheme: true,
      });
      onUpdated(updated);
      setRegistryUrl("");
      setNotice(`Installed ${bundle.items.join(", ")} with shadcn/ui theme.`);
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : "Could not install shadcn component.",
      );
    } finally {
      setBusy(null);
    }
  }

  async function handleCreateFile() {
    try {
      const cleanPath = normalizeVirtualPath(newFilePath);
      const starter = cleanPath.endsWith(".css")
        ? "/* Custom styles */\n"
        : cleanPath.endsWith(".json")
          ? "{}\n"
          : `export function Helper() {\n  return null;\n}\n`;
      const nextFiles: PreviewFiles = {
        ...files,
        [cleanPath]: files[cleanPath] ?? starter,
      };
      setNewFilePath("");
      setActiveFile(cleanPath);
      setFileDraft(nextFiles[cleanPath] ?? "");
      await savePatch(
        { files: nextFiles },
        "file:new",
        `Created ${cleanPath}.`,
      );
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Invalid file path.");
    }
  }

  async function handleSaveFile() {
    if (!activeFile) {
      return;
    }
    const nextFiles: PreviewFiles = { ...files, [activeFile]: fileDraft };
    await savePatch({ files: nextFiles }, "file:save", `Saved ${activeFile}.`);
  }

  async function handleDeleteFile(filePath: string) {
    const nextFiles: PreviewFiles = { ...files };
    delete nextFiles[filePath];
    await savePatch(
      { files: Object.keys(nextFiles).length > 0 ? nextFiles : {} },
      `file:rm:${filePath}`,
      `Deleted ${filePath}.`,
    );
  }

  const tabs: Array<{ id: DrawerTab; label: string; count?: number }> = [
    {
      id: "packages",
      label: "Packages",
      count: Object.keys(allPackages).length,
    },
    { id: "shadcn", label: "shadcn/ui" },
    { id: "styles", label: "Styles" },
    { id: "files", label: "Files", count: fileNames.length },
  ];

  return (
    <div className="fixed inset-0 z-50 flex justify-end">
      <div
        className="absolute inset-0 bg-slate-900/30 backdrop-blur-[1px]"
        onClick={onClose}
        aria-hidden="true"
      />
      <aside
        ref={drawerRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="libraries-drawer-title"
        className="relative flex h-full w-full max-w-md flex-col border-l border-slate-200 bg-white shadow-2xl"
      >
        <div className="flex items-start justify-between gap-3 border-b border-slate-200 px-5 py-4">
          <div className="min-w-0">
            <h2
              id="libraries-drawer-title"
              className="flex items-center gap-2 text-base font-semibold tracking-tight text-slate-900"
            >
              <PackageIcon size={17} className="text-indigo-600" />
              Libraries &amp; styles
            </h2>
            <p className="mt-0.5 truncate text-xs text-slate-500">
              {Object.keys(allPackages).length} packages · {fileNames.length}{" "}
              files
              {themeActive ? " · shadcn/ui theme" : ""}
              {!canManage ? " · Read-only" : ""}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close libraries panel"
            className="-mr-1 -mt-1 inline-flex h-10 w-10 items-center justify-center rounded-lg text-slate-500 transition hover:bg-slate-100 hover:text-slate-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600"
          >
            <XIcon size={18} />
          </button>
        </div>

        <nav
          aria-label="Libraries sections"
          className="flex shrink-0 gap-1 border-b border-slate-200 bg-slate-50/70 px-4 py-2"
        >
          {tabs.map((item) => {
            const active = tab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  setTab(item.id);
                  setError(null);
                  setNotice(null);
                }}
                className={`inline-flex h-9 items-center gap-1.5 rounded-lg px-2.5 text-xs font-medium transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600 ${
                  active
                    ? "bg-white text-slate-900 shadow-sm ring-1 ring-slate-200"
                    : "text-slate-600 hover:text-slate-900"
                }`}
              >
                {item.label}
                {item.count !== undefined && item.count > 0 ? (
                  <span className="rounded-full bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold tabular-nums text-slate-600">
                    {item.count}
                  </span>
                ) : null}
              </button>
            );
          })}
        </nav>

        {error ? (
          <p
            role="alert"
            className="mx-4 mt-3 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700"
          >
            {error}
          </p>
        ) : null}
        {notice ? (
          <p
            role="status"
            className="mx-4 mt-3 flex items-center gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-700"
          >
            <CheckIcon size={14} />
            {notice}
          </p>
        ) : null}

        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">
          {tab === "packages" ? (
            <div className="space-y-5">
              {canManage ? (
                <form
                  onSubmit={(event) => {
                    event.preventDefault();
                    if (pkgInput.trim()) {
                      void handleAddPackage(pkgInput);
                    }
                  }}
                  className="space-y-2"
                >
                  <label
                    htmlFor="lib-pkg-input"
                    className="block text-xs font-semibold uppercase tracking-wider text-slate-500"
                  >
                    Add npm package
                  </label>
                  <div className="flex gap-2">
                    <input
                      id="lib-pkg-input"
                      value={pkgInput}
                      onChange={(event) => setPkgInput(event.target.value)}
                      placeholder="recharts or framer-motion@12"
                      autoComplete="off"
                      className="h-10 min-w-0 flex-1 rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-900 placeholder:text-slate-400 focus:border-indigo-400 focus:outline-none focus:ring-2 focus:ring-indigo-100"
                    />
                    <button
                      type="submit"
                      disabled={busy !== null || !pkgInput.trim()}
                      className="inline-flex h-10 shrink-0 items-center gap-1 rounded-lg bg-indigo-600 px-3.5 text-sm font-medium text-white transition hover:bg-indigo-500 disabled:opacity-50"
                    >
                      <PlusIcon size={15} />
                      Add
                    </button>
                  </div>
                  {searchingNpm ? (
                    <p className="text-xs text-slate-500">Searching npm…</p>
                  ) : npmResults.length > 0 ? (
                    <ul className="divide-y divide-slate-100 rounded-lg border border-slate-200 bg-white shadow-sm">
                      {npmResults.map((hit) => (
                        <li
                          key={hit.name}
                          className="flex items-center justify-between gap-2 px-3 py-2"
                        >
                          <div className="min-w-0">
                            <p className="truncate font-mono text-xs font-medium text-slate-900">
                              {hit.name}{" "}
                              <span className="font-normal text-slate-400">
                                {hit.version}
                              </span>
                            </p>
                            {hit.description ? (
                              <p className="truncate text-[11px] text-slate-500">
                                {hit.description}
                              </p>
                            ) : null}
                          </div>
                          <button
                            type="button"
                            disabled={busy !== null}
                            onClick={() => void handleAddPackage(hit.name)}
                            className="inline-flex h-8 shrink-0 items-center rounded-md border border-slate-200 px-2.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                          >
                            Add
                          </button>
                        </li>
                      ))}
                    </ul>
                  ) : null}
                </form>
              ) : null}

              <section className="space-y-2">
                <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                  Active packages
                </h3>
                {Object.keys(allPackages).length === 0 ? (
                  <p className="rounded-lg border border-dashed border-slate-200 px-3 py-4 text-center text-xs text-slate-500">
                    Using built-in <code className="font-mono">react</code> and{" "}
                    <code className="font-mono">lucide-react</code>. Import any
                    npm package or add one above.
                  </p>
                ) : (
                  <ul className="divide-y divide-slate-100 rounded-xl border border-slate-200 bg-white">
                    {Object.entries(allPackages).map(([name, version]) => {
                      const isExplicit = Object.hasOwn(declaredDeps, name);
                      const isDetected = analysis.packages.includes(name);
                      return (
                        <li
                          key={name}
                          className="flex items-center gap-2 px-3 py-2.5"
                        >
                          <div className="min-w-0 flex-1">
                            <p className="truncate font-mono text-xs font-medium text-slate-900">
                              {name}
                            </p>
                            <div className="mt-0.5 flex items-center gap-1.5">
                              <span className="font-mono text-[11px] text-slate-500">
                                {version}
                              </span>
                              <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-medium text-slate-600">
                                {isExplicit && isDetected
                                  ? "pinned"
                                  : isExplicit
                                    ? "declared"
                                    : "auto-detected"}
                              </span>
                            </div>
                          </div>
                          {canManage && isExplicit ? (
                            <button
                              type="button"
                              disabled={busy !== null}
                              onClick={() => void handleRemovePackage(name)}
                              aria-label={`Remove ${name}`}
                              className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-slate-400 transition hover:bg-red-50 hover:text-red-600"
                            >
                              <TrashIcon size={14} />
                            </button>
                          ) : null}
                        </li>
                      );
                    })}
                  </ul>
                )}
              </section>

              {canManage ? (
                <section className="space-y-2">
                  <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                    Popular libraries
                  </h3>
                  <div className="flex flex-wrap gap-1.5">
                    {POPULAR_LIBRARIES.map((lib) => {
                      const added = Object.hasOwn(declaredDeps, lib.name);
                      return (
                        <button
                          key={lib.name}
                          type="button"
                          disabled={busy !== null || added}
                          onClick={() => void handleAddPackage(lib.name)}
                          title={lib.description}
                          className={`inline-flex h-8 items-center gap-1 rounded-lg border px-2.5 text-xs font-medium transition ${
                            added
                              ? "border-emerald-200 bg-emerald-50 text-emerald-700"
                              : "border-slate-200 bg-white text-slate-700 hover:border-indigo-300 hover:bg-indigo-50/60 hover:text-indigo-700"
                          }`}
                        >
                          {added ? (
                            <CheckIcon size={12} />
                          ) : (
                            <PlusIcon size={12} />
                          )}
                          {lib.name}
                        </button>
                      );
                    })}
                  </div>
                </section>
              ) : null}
            </div>
          ) : tab === "shadcn" ? (
            <div className="space-y-4">
              <div className="relative">
                <SearchIcon
                  size={15}
                  className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400"
                />
                <input
                  value={shadcnQuery}
                  onChange={(event) => setShadcnQuery(event.target.value)}
                  placeholder="Search shadcn/ui components"
                  autoComplete="off"
                  className="h-10 w-full rounded-lg border border-slate-200 bg-white pl-9 pr-3 text-sm text-slate-900 placeholder:text-slate-400 focus:border-indigo-400 focus:outline-none focus:ring-2 focus:ring-indigo-100"
                />
              </div>

              {canManage ? (
                <form
                  onSubmit={(event) => {
                    event.preventDefault();
                    if (registryUrl.trim()) {
                      void handleInstallShadcn(registryUrl.trim());
                    }
                  }}
                  className="space-y-1.5 rounded-xl border border-slate-200 bg-slate-50/60 p-3"
                >
                  <label
                    htmlFor="custom-registry-url"
                    className="block text-[11px] font-semibold text-slate-600"
                  >
                    Custom registry item URL (optional)
                  </label>
                  <div className="flex gap-2">
                    <input
                      id="custom-registry-url"
                      value={registryUrl}
                      onChange={(event) => setRegistryUrl(event.target.value)}
                      placeholder="https://ui.shadcn.com/r/styles/new-york-v4/card.json"
                      className="h-9 min-w-0 flex-1 rounded-lg border border-slate-200 bg-white px-2.5 font-mono text-xs text-slate-900 placeholder:text-slate-400 focus:border-indigo-400 focus:outline-none focus:ring-2 focus:ring-indigo-100"
                    />
                    <button
                      type="submit"
                      disabled={busy !== null || !registryUrl.trim()}
                      className="inline-flex h-9 shrink-0 items-center rounded-lg bg-slate-900 px-3 text-xs font-medium text-white transition hover:bg-slate-700 disabled:opacity-50"
                    >
                      Install
                    </button>
                  </div>
                </form>
              ) : null}

              <ul className="divide-y divide-slate-100 rounded-xl border border-slate-200 bg-white">
                {filteredCatalog.length === 0 ? (
                  <li className="px-3 py-6 text-center text-xs text-slate-500">
                    {catalog.length === 0
                      ? "Loading shadcn/ui catalog…"
                      : "No components match your search."}
                  </li>
                ) : (
                  filteredCatalog.map((item) => {
                    const installed = Object.hasOwn(
                      files,
                      `components/ui/${item.name}.tsx`,
                    );
                    const loadingThis = busy === `shadcn:${item.name}`;
                    return (
                      <li
                        key={item.name}
                        className="flex items-center justify-between gap-3 px-3 py-2.5"
                      >
                        <div className="min-w-0">
                          <p className="truncate font-mono text-xs font-medium text-slate-900">
                            {item.name}
                          </p>
                          {item.description ? (
                            <p className="truncate text-[11px] text-slate-500">
                              {item.description}
                            </p>
                          ) : null}
                        </div>
                        {canManage ? (
                          <button
                            type="button"
                            disabled={busy !== null}
                            onClick={() => void handleInstallShadcn(item.name)}
                            className={`inline-flex h-8 shrink-0 items-center gap-1 rounded-md px-2.5 text-xs font-medium transition ${
                              installed
                                ? "border border-emerald-200 bg-emerald-50 text-emerald-700"
                                : "border border-slate-200 bg-white text-slate-700 hover:border-indigo-300 hover:bg-indigo-50 hover:text-indigo-700"
                            }`}
                          >
                            {loadingThis ? (
                              "Adding…"
                            ) : installed ? (
                              <>
                                <CheckIcon size={12} />
                                Added
                              </>
                            ) : (
                              <>
                                <PlusIcon size={12} />
                                Add
                              </>
                            )}
                          </button>
                        ) : installed ? (
                          <span className="rounded bg-emerald-50 px-2 py-0.5 text-[10px] font-medium text-emerald-700">
                            Added
                          </span>
                        ) : null}
                      </li>
                    );
                  })
                )}
              </ul>
            </div>
          ) : tab === "styles" ? (
            <div className="space-y-4">
              <div className="flex items-start justify-between gap-3 rounded-xl border border-slate-200 bg-slate-50/70 p-3.5">
                <div className="space-y-1">
                  <p className="flex items-center gap-1.5 text-sm font-medium text-slate-900">
                    <PaletteIcon size={15} className="text-indigo-600" />
                    shadcn/ui theme tokens
                  </p>
                  <p className="text-xs leading-relaxed text-slate-500">
                    Injects Tailwind v4{" "}
                    <code className="font-mono">@theme inline</code>,{" "}
                    <code className="font-mono">:root</code>, and{" "}
                    <code className="font-mono">.dark</code> CSS variables for
                    components like Button, Card, and Dialog.
                  </p>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={themeActive}
                  disabled={!canManage || busy !== null}
                  onClick={() =>
                    void savePatch(
                      { shadcnTheme: !themeActive },
                      "theme",
                      !themeActive
                        ? "Enabled shadcn/ui theme tokens."
                        : "Disabled shadcn/ui theme tokens.",
                    )
                  }
                  className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600 disabled:cursor-not-allowed disabled:opacity-60 ${
                    themeActive ? "bg-indigo-600" : "bg-slate-300"
                  }`}
                >
                  <span
                    className={`pointer-events-none inline-block h-5 w-5 translate-y-0.5 rounded-full bg-white shadow transition-transform ${
                      themeActive ? "translate-x-5" : "translate-x-0.5"
                    }`}
                  />
                </button>
              </div>

              <div className="space-y-2">
                <label
                  htmlFor="custom-preview-css"
                  className="block text-xs font-semibold uppercase tracking-wider text-slate-500"
                >
                  Custom CSS
                </label>
                <textarea
                  id="custom-preview-css"
                  value={cssDraft}
                  readOnly={!canManage}
                  onChange={(event) => setCssDraft(event.target.value)}
                  rows={12}
                  spellCheck={false}
                  placeholder={`:root {\n  --primary: oklch(0.55 0.22 264);\n  --radius: 0.75rem;\n}`}
                  className="w-full rounded-xl border border-slate-200 bg-slate-950 p-3 font-mono text-xs leading-relaxed text-slate-100 placeholder:text-slate-500 focus:border-indigo-400 focus:outline-none focus:ring-2 focus:ring-indigo-100"
                />
                {canManage ? (
                  <button
                    type="button"
                    disabled={busy !== null}
                    onClick={() =>
                      void savePatch(
                        { css: cssDraft },
                        "css",
                        "Saved custom CSS.",
                      )
                    }
                    className="inline-flex h-10 items-center rounded-lg bg-indigo-600 px-4 text-sm font-medium text-white transition hover:bg-indigo-500 disabled:opacity-50"
                  >
                    {busy === "css" ? "Saving…" : "Save CSS"}
                  </button>
                ) : null}
              </div>
            </div>
          ) : (
            <div className="space-y-4">
              {canManage ? (
                <form
                  onSubmit={(event) => {
                    event.preventDefault();
                    if (newFilePath.trim()) {
                      void handleCreateFile();
                    }
                  }}
                  className="flex gap-2"
                >
                  <input
                    value={newFilePath}
                    onChange={(event) => setNewFilePath(event.target.value)}
                    placeholder="components/ui/chip.tsx"
                    autoComplete="off"
                    className="h-10 min-w-0 flex-1 rounded-lg border border-slate-200 bg-white px-3 font-mono text-xs text-slate-900 placeholder:text-slate-400 focus:border-indigo-400 focus:outline-none focus:ring-2 focus:ring-indigo-100"
                  />
                  <button
                    type="submit"
                    disabled={busy !== null || !newFilePath.trim()}
                    className="inline-flex h-10 shrink-0 items-center gap-1 rounded-lg bg-indigo-600 px-3 text-xs font-medium text-white transition hover:bg-indigo-500 disabled:opacity-50"
                  >
                    <PlusIcon size={14} />
                    Add
                  </button>
                </form>
              ) : null}

              {fileNames.length === 0 ? (
                <p className="rounded-lg border border-dashed border-slate-200 px-3 py-6 text-center text-xs text-slate-500">
                  No companion files yet. Install a shadcn/ui component or add a
                  file above (available via{" "}
                  <code className="font-mono">@/...</code>).
                </p>
              ) : (
                <div className="space-y-3">
                  <ul className="divide-y divide-slate-100 rounded-xl border border-slate-200 bg-white">
                    {fileNames.map((filePath) => {
                      const selected = activeFile === filePath;
                      return (
                        <li
                          key={filePath}
                          className={`flex items-center gap-2 px-3 py-2 ${
                            selected ? "bg-indigo-50/60" : ""
                          }`}
                        >
                          <button
                            type="button"
                            onClick={() => {
                              setActiveFile(filePath);
                              setFileDraft(files[filePath] ?? "");
                            }}
                            className="flex min-w-0 flex-1 items-center gap-2 text-left"
                          >
                            <FileCodeIcon
                              size={14}
                              className="shrink-0 text-slate-400"
                            />
                            <span className="truncate font-mono text-xs text-slate-900">
                              {filePath}
                            </span>
                          </button>
                          {canManage ? (
                            <button
                              type="button"
                              disabled={busy !== null}
                              onClick={() => void handleDeleteFile(filePath)}
                              aria-label={`Delete ${filePath}`}
                              className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-slate-400 hover:bg-red-50 hover:text-red-600"
                            >
                              <TrashIcon size={13} />
                            </button>
                          ) : null}
                        </li>
                      );
                    })}
                  </ul>

                  {activeFile ? (
                    <div className="space-y-2">
                      <p className="font-mono text-[11px] font-medium text-slate-600">
                        {activeFile}
                      </p>
                      <textarea
                        aria-label={`Edit ${activeFile}`}
                        value={fileDraft}
                        readOnly={!canManage}
                        onChange={(event) => setFileDraft(event.target.value)}
                        rows={12}
                        spellCheck={false}
                        className="w-full rounded-xl border border-slate-200 bg-slate-950 p-3 font-mono text-xs leading-relaxed text-slate-100 focus:border-indigo-400 focus:outline-none focus:ring-2 focus:ring-indigo-100"
                      />
                      {canManage ? (
                        <button
                          type="button"
                          disabled={busy !== null}
                          onClick={() => void handleSaveFile()}
                          className="inline-flex h-10 items-center rounded-lg bg-indigo-600 px-4 text-sm font-medium text-white transition hover:bg-indigo-500 disabled:opacity-50"
                        >
                          {busy === "file:save" ? "Saving…" : "Save file"}
                        </button>
                      ) : null}
                    </div>
                  ) : null}
                </div>
              )}
            </div>
          )}
        </div>

        <div className="shrink-0 border-t border-slate-200 bg-slate-50 px-5 py-3">
          <div className="flex items-center justify-between gap-2">
            <span className="truncate font-mono text-[11px] text-slate-600">
              {agentCommand}
            </span>
            <CopyCommand command={agentCommand} label="Copy CLI" />
          </div>
        </div>
      </aside>
    </div>
  );
}
