import { type FormEvent, useEffect, useRef, useState } from "react";
import { XIcon } from "./icons";

export function TokenDialog({
  hasToken,
  onClose,
  onRemove,
  onSave,
}: {
  hasToken: boolean;
  onClose: () => void;
  onRemove: () => void;
  onSave: (token: string) => void;
}) {
  const [token, setToken] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);
  const dialogRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const previouslyFocused =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;
    const timer = window.setTimeout(() => inputRef.current?.focus(), 0);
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
          "button:not([disabled]), input:not([disabled])",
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
      window.clearTimeout(timer);
      window.removeEventListener("keydown", onKeyDown);
      if (previouslyFocused?.isConnected) {
        previouslyFocused.focus();
      }
    };
  }, [onClose]);

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!token.trim()) {
      return;
    }
    onSave(token.trim());
  }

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
        aria-labelledby="token-dialog-title"
        className="relative w-full max-w-md rounded-2xl border border-slate-200 bg-white shadow-xl"
      >
        <div className="flex items-start justify-between gap-4 border-b border-slate-100 px-5 py-4">
          <div>
            <h2
              id="token-dialog-title"
              className="text-base font-semibold tracking-tight text-slate-900"
            >
              {hasToken ? "Change write token" : "Add write token"}
            </h2>
            <p className="mt-0.5 text-sm text-slate-500">
              Needed to create and delete previews in the browser.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close dialog"
            className="-mr-1 -mt-1 inline-flex h-11 w-11 items-center justify-center rounded-lg text-slate-500 transition hover:bg-slate-100 hover:text-slate-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600"
          >
            <XIcon size={18} />
          </button>
        </div>
        <form onSubmit={handleSubmit} className="space-y-4 px-5 py-5">
          <div className="space-y-1.5">
            <label
              htmlFor="lab-write-token"
              className="block text-sm font-medium text-slate-700"
            >
              Write token
            </label>
            <input
              ref={inputRef}
              id="lab-write-token"
              name="token"
              type="password"
              value={token}
              onChange={(event) => setToken(event.target.value)}
              placeholder="lab_…"
              autoComplete="off"
              required
              className="h-11 w-full rounded-lg border border-slate-200 bg-white px-3 font-mono text-sm text-slate-900 placeholder:text-slate-500 focus:border-indigo-400 focus:outline-none focus:ring-2 focus:ring-indigo-100"
            />
            <p className="text-xs text-slate-500">
              Stored in this browser only. CLI and API callers use the same
              token.
            </p>
          </div>
          <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
            {hasToken ? (
              <button
                type="button"
                onClick={onRemove}
                className="mr-auto inline-flex h-11 items-center rounded-lg px-3 text-sm font-medium text-red-700 transition hover:bg-red-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-red-600"
              >
                Remove token
              </button>
            ) : null}
            <button
              type="button"
              onClick={onClose}
              className="inline-flex h-11 items-center rounded-lg border border-slate-200 bg-white px-4 text-sm font-medium text-slate-700 transition hover:bg-slate-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="inline-flex h-11 items-center rounded-lg bg-indigo-600 px-4 text-sm font-medium text-white transition hover:bg-indigo-500 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600"
            >
              Save token
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
