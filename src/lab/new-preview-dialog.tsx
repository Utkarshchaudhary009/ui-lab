import { type FormEvent, useEffect, useRef, useState } from "react";
import { createPreview } from "./api";
import {
  type PreviewStack,
  STACK_PRESETS,
  slugify,
  templateForStack,
} from "./core";
import { PlusIcon, XIcon } from "./icons";
import { resolveRegistryItems } from "./shadcn";

type NewPreviewDialogProps = {
  onClose: () => void;
};

export function NewPreviewDialog({ onClose }: NewPreviewDialogProps) {
  const [title, setTitle] = useState("");
  const [tags, setTags] = useState("");
  const [stack, setStack] = useState<PreviewStack>("blank");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const dialogRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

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

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!title.trim()) {
      setError("Give the preview a title.");
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      const cleanTitle = title.trim();
      const tagList = tags
        .split(",")
        .map((item) => item.trim())
        .filter(Boolean);
      const id = slugify(cleanTitle);
      if (stack === "blank") {
        const preview = await createPreview({ title: cleanTitle, tags });
        window.location.assign(preview.url);
        return;
      }
      const starter = templateForStack(
        id,
        cleanTitle,
        tagList,
        undefined,
        stack,
      );
      let files: Record<string, string> | undefined;
      let dependencies = starter.dependencies;
      if (starter.shadcn && starter.shadcn.length > 0) {
        try {
          const bundle = await resolveRegistryItems(starter.shadcn);
          files = bundle.files;
          dependencies = { ...bundle.dependencies, ...(dependencies ?? {}) };
        } catch (cause) {
          throw new Error(
            cause instanceof Error
              ? `Could not load shadcn/ui starter components: ${cause.message}`
              : "Could not load shadcn/ui starter components.",
          );
        }
      }
      const preview = await createPreview({
        title: cleanTitle,
        tags,
        source: starter.source,
        dependencies,
        files,
        shadcnTheme: starter.shadcnTheme,
      });
      window.location.assign(preview.url);
    } catch (cause) {
      setError(
        cause instanceof Error ? cause.message : "Could not create preview.",
      );
      setSubmitting(false);
    }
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
        aria-labelledby="new-preview-title"
        className="relative w-full max-w-md rounded-2xl border border-slate-200 bg-white shadow-xl"
      >
        <div className="flex items-start justify-between gap-4 border-b border-slate-100 px-5 py-4">
          <div>
            <h2
              id="new-preview-title"
              className="text-base font-semibold tracking-tight text-slate-900"
            >
              New preview
            </h2>
            <p className="mt-0.5 text-sm text-slate-500">
              Creates a starter preview you can open right away.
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
              htmlFor="preview-title"
              className="block text-sm font-medium text-slate-700"
            >
              Title
            </label>
            <input
              ref={inputRef}
              id="preview-title"
              name="title"
              value={title}
              onChange={(event) => setTitle(event.target.value)}
              placeholder="Pricing card"
              autoComplete="off"
              maxLength={80}
              required
              className="h-11 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-900 placeholder:text-slate-500 focus:border-indigo-400 focus:outline-none focus:ring-2 focus:ring-indigo-100"
            />
          </div>
          <div className="space-y-1.5">
            <label
              htmlFor="preview-tags"
              className="block text-sm font-medium text-slate-700"
            >
              Tags <span className="font-normal text-slate-500">optional</span>
            </label>
            <input
              id="preview-tags"
              name="tags"
              value={tags}
              onChange={(event) => setTags(event.target.value)}
              placeholder="pricing, card"
              autoComplete="off"
              className="h-11 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-900 placeholder:text-slate-500 focus:border-indigo-400 focus:outline-none focus:ring-2 focus:ring-indigo-100"
            />
            <p className="text-xs text-slate-500">
              Comma separated. Used for search.
            </p>
          </div>
          <fieldset className="space-y-1.5">
            <legend className="block text-sm font-medium text-slate-700">
              Starter stack
            </legend>
            <div className="grid grid-cols-2 gap-2">
              {STACK_PRESETS.map((preset) => {
                const selected = stack === preset.id;
                return (
                  <button
                    key={preset.id}
                    type="button"
                    aria-pressed={selected}
                    onClick={() => setStack(preset.id)}
                    className={`rounded-xl border px-3 py-2.5 text-left transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600 ${
                      selected
                        ? "border-indigo-400 bg-indigo-50/70 ring-1 ring-indigo-200"
                        : "border-slate-200 bg-white hover:border-slate-300"
                    }`}
                  >
                    <span className="block text-xs font-semibold text-slate-900">
                      {preset.label}
                    </span>
                    <span className="mt-0.5 block text-[11px] text-slate-500">
                      {preset.description}
                    </span>
                  </button>
                );
              })}
            </div>
          </fieldset>
          {error ? (
            <p
              role="alert"
              className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700"
            >
              {error}
            </p>
          ) : null}
          <div className="flex items-center justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={onClose}
              className="inline-flex h-11 items-center rounded-lg border border-slate-200 bg-white px-4 text-sm font-medium text-slate-700 transition hover:bg-slate-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="inline-flex h-11 items-center gap-2 rounded-lg bg-indigo-600 px-4 text-sm font-medium text-white transition hover:bg-indigo-500 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600 disabled:cursor-not-allowed disabled:opacity-60"
            >
              <PlusIcon />
              {submitting ? "Creating…" : "Create preview"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
