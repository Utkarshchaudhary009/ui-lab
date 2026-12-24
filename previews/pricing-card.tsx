import { useState } from "react";
import type { PreviewMeta } from "../src/lab/preview-types";

export const meta: PreviewMeta = {
  title: "Pricing card",
  description: "Plan card with monthly and annual billing toggle.",
  tags: ["marketing", "card", "interactive"],
};

const plans = [
  {
    name: "Starter",
    monthly: 0,
    blurb: "For side projects and quick experiments.",
  },
  {
    name: "Pro",
    monthly: 24,
    blurb: "For teams shipping products every week.",
  },
] as const;

export default function PricingCardPreview() {
  const [annual, setAnnual] = useState(true);
  const plan = plans[1];

  return (
    <div className="flex min-h-screen items-center justify-center bg-slate-950 p-6">
      <div className="w-full max-w-sm rounded-2xl border border-white/10 bg-slate-900 p-6 text-white shadow-2xl">
        <div className="flex items-start justify-between gap-4">
          <div>
            <p className="text-xs font-semibold uppercase tracking-widest text-indigo-300">
              {plan.name}
            </p>
            <p className="mt-1 text-sm text-slate-400">{plan.blurb}</p>
          </div>
          <span className="whitespace-nowrap rounded-full bg-indigo-500/15 px-2.5 py-1 text-xs font-medium text-indigo-300">
            {annual ? "Save 20%" : "Monthly"}
          </span>
        </div>

        <div className="mt-6 flex items-baseline gap-1">
          <span className="text-4xl font-semibold tracking-tight">
            ${annual ? Math.round(plan.monthly * 0.8) : plan.monthly}
          </span>
          <span className="text-sm text-slate-400">/ month</span>
        </div>

        <ul className="mt-6 space-y-2.5 text-sm text-slate-300">
          {[
            "Unlimited previews",
            "Shared team workspace",
            "Priority support",
          ].map((feature) => (
            <li key={feature} className="flex items-center gap-2">
              <svg
                viewBox="0 0 20 20"
                fill="currentColor"
                className="h-4 w-4 shrink-0 text-indigo-400"
                aria-hidden="true"
              >
                <path
                  fillRule="evenodd"
                  d="M16.7 5.3a1 1 0 0 1 0 1.4l-7.5 7.5a1 1 0 0 1-1.4 0L3.3 9.7a1 1 0 1 1 1.4-1.4l3.8 3.8 6.8-6.8a1 1 0 0 1 1.4 0Z"
                  clipRule="evenodd"
                />
              </svg>
              {feature}
            </li>
          ))}
        </ul>

        <div className="mt-6 flex rounded-lg bg-slate-800 p-1 text-xs font-medium">
          {[
            { label: "Monthly", value: false },
            { label: "Annual", value: true },
          ].map((option) => (
            <button
              key={option.label}
              type="button"
              onClick={() => setAnnual(option.value)}
              aria-pressed={annual === option.value}
              className={`flex-1 rounded-md px-3 py-1.5 transition ${
                annual === option.value
                  ? "bg-white text-slate-900 shadow-sm"
                  : "text-slate-300 hover:text-white"
              }`}
            >
              {option.label}
            </button>
          ))}
        </div>

        <button
          type="button"
          className="mt-4 h-11 w-full rounded-xl bg-indigo-500 font-medium text-white transition hover:bg-indigo-400 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-300"
        >
          Start free trial
        </button>
      </div>
    </div>
  );
}
