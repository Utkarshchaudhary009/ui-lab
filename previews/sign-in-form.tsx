import { useState } from "react";
import type { PreviewMeta } from "../src/lab/preview-types";

export const meta: PreviewMeta = {
  title: "Sign-in form",
  description: "Centered email and password form with validation states.",
  tags: ["auth", "form"],
};

export default function SignInFormPreview() {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [submitted, setSubmitted] = useState(false);

  const emailMissing = submitted && !email.includes("@");
  const passwordMissing = submitted && password.length < 8;

  return (
    <div className="flex min-h-screen items-center justify-center bg-slate-50 p-6">
      <form
        className="w-full max-w-sm rounded-2xl border border-slate-200 bg-white p-6 shadow-sm"
        onSubmit={(event) => {
          event.preventDefault();
          setSubmitted(true);
        }}
      >
        <h1 className="text-xl font-semibold tracking-tight text-slate-900">
          Welcome back
        </h1>
        <p className="mt-1 text-sm text-slate-600">
          Sign in to continue to your workspace.
        </p>

        <div className="mt-6 space-y-4">
          <div>
            <label
              htmlFor="email"
              className="block text-sm font-medium text-slate-700"
            >
              Email
            </label>
            <input
              id="email"
              type="email"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              placeholder="you@example.com"
              aria-invalid={emailMissing}
              className={`mt-1.5 h-10 w-full rounded-lg border px-3 text-sm outline-none transition focus:ring-2 ${
                emailMissing
                  ? "border-red-300 focus:border-red-400 focus:ring-red-100"
                  : "border-slate-200 focus:border-indigo-400 focus:ring-indigo-100"
              }`}
            />
            {emailMissing ? (
              <p className="mt-1.5 text-xs text-red-600">
                Enter a valid email address.
              </p>
            ) : null}
          </div>
          <div>
            <div className="flex items-center justify-between">
              <label
                htmlFor="password"
                className="block text-sm font-medium text-slate-700"
              >
                Password
              </label>
              <button
                type="button"
                className="text-xs font-medium text-indigo-600 hover:underline"
              >
                Forgot?
              </button>
            </div>
            <input
              id="password"
              type="password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              placeholder="At least 8 characters"
              aria-invalid={passwordMissing}
              className={`mt-1.5 h-10 w-full rounded-lg border px-3 text-sm outline-none transition focus:ring-2 ${
                passwordMissing
                  ? "border-red-300 focus:border-red-400 focus:ring-red-100"
                  : "border-slate-200 focus:border-indigo-400 focus:ring-indigo-100"
              }`}
            />
            {passwordMissing ? (
              <p className="mt-1.5 text-xs text-red-600">
                Use at least 8 characters.
              </p>
            ) : null}
          </div>
        </div>

        {submitted && !emailMissing && !passwordMissing ? (
          <p className="mt-4 rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-700">
            Looks good — demo only.
          </p>
        ) : null}

        <button
          type="submit"
          className="mt-5 h-10 w-full rounded-lg bg-slate-900 text-sm font-medium text-white transition hover:bg-slate-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600"
        >
          Sign in
        </button>
      </form>
    </div>
  );
}
