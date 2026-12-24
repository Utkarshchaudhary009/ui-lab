import { Component, type ErrorInfo, type ReactNode } from "react";

type ErrorBoundaryProps = {
  children: ReactNode;
  file: string;
};

type ErrorBoundaryState = {
  error: Error | null;
  componentStack: string;
};

export class ErrorBoundary extends Component<
  ErrorBoundaryProps,
  ErrorBoundaryState
> {
  state: ErrorBoundaryState = { error: null, componentStack: "" };

  static getDerivedStateFromError(error: unknown): Partial<ErrorBoundaryState> {
    return {
      error: error instanceof Error ? error : new Error(String(error)),
    };
  }

  componentDidCatch(error: unknown, info: ErrorInfo): void {
    console.error(
      `Preview crashed: ${this.props.file}`,
      error,
      info.componentStack,
    );
    this.setState({ componentStack: info.componentStack ?? "" });
  }

  render(): ReactNode {
    if (this.state.error) {
      return (
        <PreviewCrash
          error={this.state.error}
          file={this.props.file}
          componentStack={this.state.componentStack}
        />
      );
    }
    return this.props.children;
  }
}

function PreviewCrash({
  error,
  file,
  componentStack,
}: {
  error: Error;
  file: string;
  componentStack: string;
}) {
  return (
    <div className="flex min-h-screen items-start justify-center bg-slate-50 p-6 sm:p-10">
      <div className="w-full max-w-2xl overflow-hidden rounded-xl border border-red-200 bg-white shadow-sm">
        <div className="border-b border-red-100 bg-red-50 px-5 py-4">
          <p className="text-xs font-semibold uppercase tracking-wide text-red-600">
            Preview crashed
          </p>
          <p className="mt-1 text-base font-semibold text-slate-900">
            {error.name === "Error" ? "Runtime error" : error.name}
          </p>
        </div>
        <div className="space-y-4 p-5">
          <p className="break-words font-mono text-sm text-red-700">
            {error.message}
          </p>
          <p className="text-sm text-slate-600">
            Fix the source in{" "}
            <code className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[13px] text-slate-800">
              {file}
            </code>{" "}
            and reload, or remove it with{" "}
            <code className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[13px] text-slate-800">
              bun run lab rm{" "}
              {file.replace(/^previews\//, "").replace(/\.tsx$/, "")}
            </code>
            .
          </p>
          {error.stack ? (
            <details className="rounded-lg border border-slate-200 bg-slate-50">
              <summary className="cursor-pointer select-none px-3 py-2 text-sm font-medium text-slate-700">
                Stack trace
              </summary>
              <pre className="max-h-64 overflow-auto border-t border-slate-200 p-3 font-mono text-xs leading-relaxed text-slate-600">
                {error.stack}
                {componentStack ? `\n\nComponent stack:${componentStack}` : ""}
              </pre>
            </details>
          ) : null}
        </div>
      </div>
    </div>
  );
}
