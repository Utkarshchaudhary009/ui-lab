import { ArrowLeftIcon } from "./icons";

export function NotFoundPage() {
  return (
    <main className="flex min-h-full items-center justify-center px-6 py-16">
      <div className="max-w-md text-center">
        <p className="text-xs font-semibold uppercase tracking-widest text-indigo-600">
          Not found
        </p>
        <h1 className="mt-2 text-2xl font-semibold tracking-tight text-slate-900">
          That page does not exist
        </h1>
        <p className="mt-2 text-sm leading-relaxed text-slate-600">
          Head back to the gallery to browse every preview in the lab.
        </p>
        <a
          href="#/"
          className="mt-6 inline-flex h-11 items-center gap-2 rounded-lg bg-slate-900 px-4 text-sm font-medium text-white transition hover:bg-slate-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600"
        >
          <ArrowLeftIcon />
          All previews
        </a>
      </div>
    </main>
  );
}

export function MissingPreview({
  id,
  embed = false,
}: {
  id: string;
  embed?: boolean;
}) {
  if (embed) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-white p-6 text-center">
        <div>
          <p className="text-sm font-semibold text-slate-900">
            Preview not found
          </p>
          <p className="mt-1 font-mono text-xs text-slate-500">
            previews/{id}.tsx
          </p>
        </div>
      </div>
    );
  }

  return (
    <main className="flex min-h-full items-center justify-center px-6 py-16">
      <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-8 text-center shadow-sm">
        <p className="text-xs font-semibold uppercase tracking-widest text-indigo-600">
          Missing preview
        </p>
        <h1 className="mt-2 text-xl font-semibold tracking-tight text-slate-900">
          No preview named <span className="font-mono text-lg">{id}</span>
        </h1>
        <p className="mt-2 text-sm leading-relaxed text-slate-600">
          It may have been removed. You can recreate it from the gallery or run
          the command below.
        </p>
        <code className="mt-4 block rounded-lg bg-slate-900 px-3 py-2.5 font-mono text-xs text-slate-100">
          bun run lab new "{id.replace(/-/g, " ")}"
        </code>
        <div className="mt-6 flex flex-wrap items-center justify-center gap-2">
          <a
            href="#/"
            className="inline-flex h-11 items-center gap-2 rounded-lg bg-slate-900 px-4 text-sm font-medium text-white transition hover:bg-slate-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600"
          >
            <ArrowLeftIcon />
            All previews
          </a>
        </div>
      </div>
    </main>
  );
}
