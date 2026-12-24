import { type FormEvent, useEffect, useRef, useState } from "react";
import {
  createAgentKey,
  fetchAgentKeys,
  type LabAgentKey,
  revokeAgentKey,
} from "./api";
import { CopyCommand } from "./copy-command";
import { KeyIcon, TrashIcon, XIcon } from "./icons";

type CreatedKey = {
  key: LabAgentKey;
  token: string;
};

function formatDate(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    return value;
  }
  return new Intl.DateTimeFormat(undefined, {
    month: "short",
    day: "numeric",
    year: "numeric",
  }).format(date);
}

export function AgentKeysDialog({ onClose }: { onClose: () => void }) {
  const [keys, setKeys] = useState<LabAgentKey[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const [name, setName] = useState("");
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);
  const [created, setCreated] = useState<CreatedKey | null>(null);
  const [revokingId, setRevokingId] = useState<string | null>(null);
  const [revokeError, setRevokeError] = useState<string | null>(null);
  const dialogRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    let cancelled = false;
    setLoadError(null);
    fetchAgentKeys(reloadKey).then(
      (items) => {
        if (!cancelled) {
          setKeys(items);
        }
      },
      (cause: unknown) => {
        if (!cancelled) {
          setLoadError(
            cause instanceof Error ? cause.message : "Could not load keys.",
          );
        }
      },
    );
    return () => {
      cancelled = true;
    };
  }, [reloadKey]);

  useEffect(() => {
    const previouslyFocused =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const focusTimer = window.setTimeout(() => inputRef.current?.focus(), 0);

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        onClose();
        return;
      }
      if (event.key !== "Tab") {
        return;
      }
      const container = dialogRef.current;
      if (!container) {
        return;
      }
      const focusable = [
        ...container.querySelectorAll<HTMLElement>(
          "button:not([disabled]), input:not([disabled]), a[href]",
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
      document.body.style.overflow = previousOverflow;
      window.clearTimeout(focusTimer);
      window.removeEventListener("keydown", onKeyDown);
      if (previouslyFocused?.isConnected) {
        previouslyFocused.focus();
      }
    };
  }, [onClose]);

  async function handleCreate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setCreating(true);
    setCreateError(null);
    try {
      const result = await createAgentKey(name);
      setCreated(result);
      setKeys((items) => [result.key, ...(items ?? [])]);
      setName("");
    } catch (cause) {
      setCreateError(
        cause instanceof Error ? cause.message : "Could not create the key.",
      );
    } finally {
      setCreating(false);
    }
  }

  async function handleRevoke(key: LabAgentKey) {
    const confirmed = window.confirm(
      `Revoke "${key.name}"? Agents using this key will lose access immediately.`,
    );
    if (!confirmed) {
      return;
    }
    setRevokingId(key.id);
    setRevokeError(null);
    try {
      await revokeAgentKey(key.id);
      setKeys((items) =>
        items ? items.filter((item) => item.id !== key.id) : items,
      );
      setCreated((current) => (current?.key.id === key.id ? null : current));
    } catch (cause) {
      setRevokeError(
        cause instanceof Error ? cause.message : "Could not revoke the key.",
      );
    } finally {
      setRevokingId(null);
    }
  }

  const origin = typeof window === "undefined" ? "" : window.location.origin;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div
        className="absolute inset-0 bg-slate-900/40 backdrop-blur-sm"
        onClick={onClose}
        aria-hidden="true"
      />
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="agent-keys-title"
        className="relative flex max-h-[calc(100dvh-2rem)] w-full max-w-lg flex-col rounded-2xl border border-slate-200 bg-white shadow-xl"
      >
        <div className="flex shrink-0 items-start justify-between gap-4 border-b border-slate-100 px-5 py-4">
          <div>
            <h2
              id="agent-keys-title"
              className="text-base font-semibold tracking-tight text-slate-900"
            >
              Agent keys
            </h2>
            <p className="mt-0.5 text-sm text-slate-500">
              Use a key as{" "}
              <code className="font-mono text-slate-700">UI_LAB_TOKEN</code> for
              the CLI, HTTP API, and MCP.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close dialog"
            className="-mr-1 -mt-1 inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-lg text-slate-500 transition hover:bg-slate-100 hover:text-slate-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600"
          >
            <XIcon size={18} />
          </button>
        </div>

        <div className="min-h-0 flex-1 space-y-6 overflow-y-auto px-5 py-5">
          {created ? (
            <section
              aria-label="New agent key"
              className="rounded-xl border border-emerald-200 bg-emerald-50 p-4"
            >
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h3 className="text-sm font-semibold text-emerald-900">
                    Key created: {created.key.name}
                  </h3>
                  <p className="mt-1 text-xs leading-relaxed text-emerald-800">
                    Copy this key now. It is shown once and cannot be recovered;
                    if you lose it, revoke it and create another.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setCreated(null)}
                  className="inline-flex h-11 shrink-0 items-center rounded-lg px-2 text-xs font-medium text-emerald-800 transition hover:bg-emerald-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-700"
                >
                  Create another
                </button>
              </div>
              <code className="mt-3 block max-h-28 overflow-auto break-all rounded-lg bg-slate-900 px-3 py-2 font-mono text-xs leading-relaxed text-slate-100">
                {created.token}
              </code>
              <div className="mt-3 flex flex-wrap items-center gap-2">
                <CopyCommand command={created.token} label="Copy key" />
                <span className="text-xs text-emerald-800">
                  MCP URL: <code className="font-mono">{origin}/api/mcp</code>
                </span>
              </div>
            </section>
          ) : (
            <form onSubmit={handleCreate} className="space-y-3">
              <div className="space-y-1.5">
                <label
                  htmlFor="agent-key-name"
                  className="block text-sm font-medium text-slate-700"
                >
                  Key name{" "}
                  <span className="font-normal text-slate-500">optional</span>
                </label>
                <div className="flex flex-col gap-2 sm:flex-row">
                  <input
                    ref={inputRef}
                    id="agent-key-name"
                    name="name"
                    value={name}
                    onChange={(event) => setName(event.target.value)}
                    placeholder="Claude Code, Cursor, …"
                    autoComplete="off"
                    maxLength={60}
                    className="h-11 min-w-0 flex-1 rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-900 placeholder:text-slate-500 focus:border-indigo-400 focus:outline-none focus:ring-2 focus:ring-indigo-100"
                  />
                  <button
                    type="submit"
                    disabled={creating}
                    className="inline-flex h-11 shrink-0 items-center justify-center gap-2 rounded-lg bg-indigo-600 px-4 text-sm font-medium text-white shadow-sm transition hover:bg-indigo-500 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600 disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    <KeyIcon />
                    {creating ? "Creating…" : "Create key"}
                  </button>
                </div>
                <p className="text-xs text-slate-500">
                  Each key is tied to your account and can be revoked at any
                  time.
                </p>
              </div>
              {createError ? (
                <p
                  role="alert"
                  className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700"
                >
                  {createError}
                </p>
              ) : null}
            </form>
          )}

          <section aria-label="Your agent keys">
            <div className="flex items-center justify-between gap-3">
              <h3 className="text-sm font-semibold text-slate-900">
                Your keys{" "}
                <span className="font-normal text-slate-500">
                  {keys ? `(${keys.length})` : ""}
                </span>
              </h3>
            </div>
            {revokeError ? (
              <p
                role="alert"
                className="mt-3 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700"
              >
                {revokeError}
              </p>
            ) : null}
            {keys === null && loadError === null ? (
              <div
                role="status"
                aria-label="Loading agent keys"
                className="mt-3 space-y-2"
              >
                {[0, 1].map((item) => (
                  <div
                    key={item}
                    className="h-14 animate-pulse rounded-lg bg-slate-100 motion-reduce:animate-none"
                  />
                ))}
              </div>
            ) : loadError ? (
              <div className="mt-3 rounded-xl border border-red-200 bg-red-50 px-4 py-4">
                <p className="text-sm text-red-700">{loadError}</p>
                <button
                  type="button"
                  onClick={() => {
                    setKeys(null);
                    setReloadKey((value) => value + 1);
                  }}
                  className="mt-3 inline-flex h-11 items-center rounded-lg bg-slate-900 px-4 text-sm font-medium text-white transition hover:bg-slate-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600"
                >
                  Try again
                </button>
              </div>
            ) : keys && keys.length === 0 ? (
              <p className="mt-3 rounded-xl border border-dashed border-slate-300 px-4 py-6 text-center text-sm text-slate-600">
                No agent keys yet. Create one to let an agent publish previews.
              </p>
            ) : (
              <ul className="mt-3 divide-y divide-slate-100 rounded-xl border border-slate-200">
                {keys?.map((key) => (
                  <li
                    key={key.id}
                    className="flex items-center gap-3 px-4 py-3"
                  >
                    <span
                      className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-slate-100 text-slate-600"
                      aria-hidden="true"
                    >
                      <KeyIcon size={17} />
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-medium text-slate-900">
                        {key.name}
                      </p>
                      <p className="text-xs text-slate-500">
                        Created {formatDate(key.createdAt)}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleRevoke(key)}
                      disabled={revokingId === key.id}
                      aria-label={`Revoke ${key.name}`}
                      title="Revoke key"
                      className="inline-flex h-11 min-w-11 shrink-0 items-center justify-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 text-sm font-medium text-slate-600 transition hover:border-red-200 hover:bg-red-50 hover:text-red-600 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600 disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      <TrashIcon />
                      <span className="hidden sm:inline">
                        {revokingId === key.id ? "Revoking…" : "Revoke"}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      </div>
    </div>
  );
}
