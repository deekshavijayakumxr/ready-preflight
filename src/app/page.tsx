"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { ReactNode } from "react";
import type {
  AuditReport,
  CheckStatus,
  ComplianceCheck,
  MessageAnalysis,
  MessageIssue,
  RiskLevel,
  Severity,
  Verdict,
} from "@/lib/complianceEngine";
import { SAMPLE_FAILING_AGENCY, type AuditFormState } from "@/lib/preset";

/* -------------------------------------------------------------------------- */
/* Helpers                                                                    */
/* -------------------------------------------------------------------------- */

const EMPTY_FORM: AuditFormState = {
  brandName: "",
  privacyPolicyUrl: "",
  privacyPolicyText: "",
  optInText: "",
  sampleMessages: [""],
};

const MAX_MESSAGES = 5;

const AUTHOR_NAME = "Deeksha VR";
const GITHUB_URL = "https://github.com/deekshavijayakumxr";

const VERDICT_STYLE: Record<Verdict, { text: string; chip: string; hex: string }> = {
  PASS: { text: "text-pass", chip: "border-pass/40 bg-pass/10 text-pass", hex: "#3ddc97" },
  NEEDS_FIX: { text: "text-warn", chip: "border-warn/40 bg-warn/10 text-warn", hex: "#ffb84d" },
  HIGH_REJECTION_RISK: { text: "text-fail", chip: "border-fail/40 bg-fail/10 text-fail", hex: "#ff6b6b" },
};

const VERDICT_LABEL: Record<Verdict, string> = {
  PASS: "Pass",
  NEEDS_FIX: "Needs fix",
  HIGH_REJECTION_RISK: "High rejection risk",
};

const STATUS_STYLE: Record<CheckStatus, { label: string; chip: string }> = {
  pass: { label: "Pass", chip: "border-pass/40 bg-pass/10 text-pass" },
  weak: { label: "Weak", chip: "border-warn/40 bg-warn/10 text-warn" },
  fail: { label: "Missing", chip: "border-fail/40 bg-fail/10 text-fail" },
};

const SEVERITY_STYLE: Record<Severity, { bar: string; text: string; label: string }> = {
  critical: { bar: "border-l-fail", text: "text-fail", label: "Blocker" },
  warning: { bar: "border-l-warn", text: "text-warn", label: "Warning" },
  info: { bar: "border-l-ink-500", text: "text-slate-400", label: "Note" },
};

const RISK_STYLE: Record<RiskLevel, { chip: string; label: string }> = {
  low: { chip: "border-pass/40 bg-pass/10 text-pass", label: "Low" },
  medium: { chip: "border-warn/40 bg-warn/10 text-warn", label: "Medium" },
  high: { chip: "border-fail/40 bg-fail/10 text-fail", label: "High" },
};

function buildPayload(f: AuditFormState): Record<string, unknown> {
  const payload: Record<string, unknown> = {
    brandName: f.brandName.trim(),
    sampleMessages: f.sampleMessages.map((m) => m.trim()).filter((m) => m.length > 0),
  };
  if (f.privacyPolicyUrl.trim()) payload.privacyPolicyUrl = f.privacyPolicyUrl.trim();
  if (f.privacyPolicyText.trim()) payload.privacyPolicyText = f.privacyPolicyText.trim();
  if (f.optInText.trim()) payload.optInText = f.optInText.trim();
  return payload;
}

async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    try {
      const ta = document.createElement("textarea");
      ta.value = text;
      ta.setAttribute("readonly", "");
      ta.style.position = "fixed";
      ta.style.opacity = "0";
      document.body.appendChild(ta);
      ta.select();
      const ok = document.execCommand("copy");
      document.body.removeChild(ta);
      return ok;
    } catch {
      return false;
    }
  }
}

function isReport(data: unknown): data is AuditReport {
  return typeof data === "object" && data !== null && (data as { ok?: unknown }).ok === true;
}

function extractErrors(data: unknown): string {
  if (typeof data === "object" && data !== null) {
    const errs = (data as { errors?: unknown }).errors;
    if (Array.isArray(errs)) return errs.filter((e): e is string => typeof e === "string").join(" ");
  }
  return "The audit could not be completed.";
}

/* -------------------------------------------------------------------------- */
/* Small UI pieces                                                            */
/* -------------------------------------------------------------------------- */

function CopyButton({ text, label = "Copy" }: { text: string; label?: string }) {
  const [done, setDone] = useState(false);
  const onClick = async () => {
    const ok = await copyText(text);
    if (ok) {
      setDone(true);
      window.setTimeout(() => setDone(false), 1600);
    }
  };
  return (
    <button
      type="button"
      onClick={onClick}
      className="border border-ink-600 bg-ink-800 px-2.5 py-1 font-mono text-xs text-slate-300 transition-colors hover:border-signal hover:text-white"
    >
      {done ? "Copied" : label}
    </button>
  );
}

function Panel({ title, aside, children }: { title: string; aside?: ReactNode; children: ReactNode }) {
  return (
    <section className="border border-ink-700 bg-ink-900">
      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-ink-700 px-4 py-3">
        <h2 className="text-sm font-semibold text-white">{title}</h2>
        {aside ? <div className="flex flex-wrap items-center gap-2">{aside}</div> : null}
      </header>
      <div className="p-4">{children}</div>
    </section>
  );
}

function Chip({ className, children }: { className: string; children: ReactNode }) {
  return <span className={`inline-flex items-center border px-2 py-0.5 text-xs font-medium ${className}`}>{children}</span>;
}

function CodeBlock({ text, label, maxHeight = "max-h-96" }: { text: string; label: string; maxHeight?: string }) {
  return (
    <div className="border border-ink-700 bg-ink-950">
      <div className="flex items-center justify-between border-b border-ink-700 px-3 py-1.5">
        <span className="font-mono text-xs text-slate-400">{label}</span>
        <CopyButton text={text} />
      </div>
      <pre className={`${maxHeight} overflow-auto whitespace-pre-wrap break-words p-3 font-mono text-xs leading-relaxed text-slate-200`}>{text}</pre>
    </div>
  );
}

function ScoreRing({ score, hex }: { score: number; hex: string }) {
  const r = 54;
  const c = 2 * Math.PI * r;
  return (
    <div className="relative h-36 w-36 shrink-0">
      <svg viewBox="0 0 128 128" className="h-full w-full -rotate-90" aria-hidden="true">
        <circle cx="64" cy="64" r={r} fill="none" stroke="#1e2430" strokeWidth="10" />
        <circle
          cx="64"
          cy="64"
          r={r}
          fill="none"
          stroke={hex}
          strokeWidth="10"
          strokeDasharray={c}
          strokeDashoffset={c * (1 - Math.min(100, Math.max(0, score)) / 100)}
        />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center">
        <span className="font-mono text-4xl font-semibold text-white">{score}</span>
        <span className="text-xs text-slate-400">out of 100</span>
      </div>
    </div>
  );
}

function Bar({ label, value, invert = false, note }: { label: string; value: number | null; invert?: boolean; note?: string }) {
  const good = value === null ? 0 : invert ? 100 - value : value;
  const color = value === null ? "bg-ink-600" : good >= 85 ? "bg-pass" : good >= 60 ? "bg-warn" : "bg-fail";
  return (
    <div>
      <div className="mb-1 flex items-baseline justify-between text-xs">
        <span className="text-slate-300">{label}</span>
        <span className="font-mono text-slate-400">{value === null ? "not scored" : note ?? value}</span>
      </div>
      <div className="h-1.5 w-full bg-ink-700">
        <div className={`h-full ${color}`} style={{ width: `${value === null ? 0 : value}%` }} />
      </div>
    </div>
  );
}

function CheckRow({ check }: { check: ComplianceCheck }) {
  const st = STATUS_STYLE[check.status];
  return (
    <li className="border border-ink-700 bg-ink-850 p-3">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <p className="text-sm font-medium text-white">
          {check.title}
          {!check.required ? <span className="ml-2 text-xs font-normal text-slate-500">recommended</span> : null}
        </p>
        <Chip className={st.chip}>{st.label}</Chip>
      </div>
      <p className="mt-1 text-sm text-slate-400">{check.detail}</p>
      {check.evidence ? (
        <p className="mt-2 border-l-2 border-ink-500 pl-3 font-mono text-xs text-slate-300">{check.evidence}</p>
      ) : null}
      {check.fix ? <p className="mt-2 text-sm text-signal-strong">Fix: {check.fix}</p> : null}
    </li>
  );
}

function IssueRow({ issue }: { issue: MessageIssue }) {
  const sev = SEVERITY_STYLE[issue.severity];
  return (
    <li className={`border border-ink-700 border-l-2 ${sev.bar} bg-ink-850 p-3`}>
      <div className="flex flex-wrap items-center gap-2 text-xs">
        <span className={`font-semibold ${sev.text}`}>{sev.label}</span>
        <span className="text-slate-500">{issue.channel === "imessage" ? "iMessage" : "Carrier"}</span>
        <span className="font-mono text-slate-500">line {issue.line}</span>
        {issue.autoFixed ? <Chip className="border-pass/40 bg-pass/10 text-pass">Auto-fixed</Chip> : null}
        {issue.excerpt ? <span className="font-mono text-slate-300">&quot;{issue.excerpt}&quot;</span> : null}
      </div>
      <p className="mt-1 text-sm text-slate-300">{issue.message}</p>
      <p className="mt-1 text-sm text-slate-400">Fix: {issue.fix}</p>
    </li>
  );
}

function MessageCard({ m }: { m: MessageAnalysis }) {
  const v = VERDICT_STYLE[m.verdict];
  const rv = VERDICT_STYLE[m.rewritten.verdict];
  const risk = RISK_STYLE[m.imessage.level];
  const riskAfter = RISK_STYLE[m.rewritten.imessage.level];
  const issues = [...m.issues].sort((a, b) => {
    const order: Record<Severity, number> = { critical: 0, warning: 1, info: 2 };
    return order[a.severity] - order[b.severity];
  });
  const manual = m.rewritten.remainingIssues.filter((i) => i.channel === "carrier" && i.severity !== "info");
  return (
    <div className="border border-ink-700 bg-ink-850">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-ink-700 px-4 py-3">
        <div className="flex flex-wrap items-center gap-2">
          <h3 className="text-sm font-semibold text-white">Message {m.index + 1}</h3>
          <span className="text-xs text-slate-500">{m.kind}</span>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Chip className={v.chip}>
            {VERDICT_LABEL[m.verdict]} · {m.score}
          </Chip>
          <Chip className={risk.chip}>iMessage risk {risk.label.toLowerCase()} · {m.imessage.score}</Chip>
        </div>
      </div>

      <div className="grid gap-4 p-4 lg:grid-cols-2">
        <div>
          <p className="mb-1 text-xs text-slate-400">
            Original · {m.characters} chars · {m.segments} segment{m.segments === 1 ? "" : "s"} · {m.encoding}
          </p>
          <pre className="whitespace-pre-wrap break-words border border-ink-700 bg-ink-950 p-3 font-mono text-xs leading-relaxed text-slate-300">{m.original}</pre>
        </div>
        <div>
          <div className="mb-1 flex items-center justify-between gap-2">
            <p className="text-xs text-slate-400">
              Rewritten ({m.rewritten.source === "llm" ? "LLM, rule-verified" : "rule engine"}) · {m.rewritten.segments} segment
              {m.rewritten.segments === 1 ? "" : "s"} · {m.rewritten.encoding}
            </p>
            <CopyButton text={m.rewritten.text} />
          </div>
          <pre className="whitespace-pre-wrap break-words border border-pass/30 bg-ink-950 p-3 font-mono text-xs leading-relaxed text-white">{m.rewritten.text}</pre>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <Chip className={rv.chip}>
              {VERDICT_LABEL[m.rewritten.verdict]} · {m.rewritten.score}
            </Chip>
            <Chip className={riskAfter.chip}>iMessage risk {riskAfter.label.toLowerCase()} · {m.rewritten.imessage.score}</Chip>
          </div>
          {manual.length > 0 ? (
            <p className="mt-2 text-xs text-warn">
              Needs a human edit: {manual.map((i) => i.message).join(" ")}
            </p>
          ) : null}
        </div>
      </div>

      {issues.length > 0 ? (
        <div className="border-t border-ink-700 p-4">
          <p className="mb-2 text-xs text-slate-400">Line-by-line findings ({issues.length})</p>
          <ul className="space-y-2">
            {issues.map((i) => (
              <IssueRow key={`${i.id}:${i.line}`} issue={i} />
            ))}
          </ul>
        </div>
      ) : (
        <p className="border-t border-ink-700 p-4 text-sm text-pass">No issues found in this message.</p>
      )}
    </div>
  );
}

const textareaClass =
  "w-full resize-y border border-ink-600 bg-ink-950 px-3 py-2 font-mono text-sm text-slate-100 placeholder:text-slate-600 focus:border-signal focus:outline-none";
const inputClass =
  "w-full border border-ink-600 bg-ink-950 px-3 py-2 text-sm text-slate-100 placeholder:text-slate-600 focus:border-signal focus:outline-none";

/* -------------------------------------------------------------------------- */
/* Page                                                                       */
/* -------------------------------------------------------------------------- */

export default function Page() {
  const [form, setForm] = useState<AuditFormState>(EMPTY_FORM);
  const [report, setReport] = useState<AuditReport | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pasteOpen, setPasteOpen] = useState(false);
  const [origin, setOrigin] = useState("https://ready-preflight.vercel.app");
  const resultsRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    setOrigin(window.location.origin);
  }, []);

  const run = useCallback(async (f: AuditFormState) => {
    if (!f.brandName.trim()) {
      setError("Enter the brand name that will appear on the campaign.");
      return;
    }
    if (f.sampleMessages.every((m) => !m.trim())) {
      setError("Add at least one sample message.");
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/audit", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(buildPayload(f)),
      });
      const data: unknown = await res.json();
      if (!res.ok || !isReport(data)) {
        setReport(null);
        setError(extractErrors(data));
      } else {
        setReport(data);
        if (data.privacyPolicy.status === "unverified") setPasteOpen(true);
        if (window.innerWidth < 1024) {
          window.setTimeout(() => resultsRef.current?.scrollIntoView({ block: "start" }), 50);
        }
      }
    } catch {
      setReport(null);
      setError("Could not reach the audit API. Check your connection and try again.");
    } finally {
      setLoading(false);
    }
  }, []);

  const loadPreset = () => {
    setForm({ ...SAMPLE_FAILING_AGENCY, sampleMessages: [...SAMPLE_FAILING_AGENCY.sampleMessages] });
    setPasteOpen(true);
    setReport(null);
    setError(null);
  };

  const clearAll = () => {
    setForm(EMPTY_FORM);
    setReport(null);
    setError(null);
    setPasteOpen(false);
  };

  const setMessage = (i: number, value: string) =>
    setForm((f) => ({ ...f, sampleMessages: f.sampleMessages.map((m, idx) => (idx === i ? value : m)) }));
  const addMessage = () =>
    setForm((f) => (f.sampleMessages.length >= MAX_MESSAGES ? f : { ...f, sampleMessages: [...f.sampleMessages, ""] }));
  const removeMessage = (i: number) =>
    setForm((f) => ({
      ...f,
      sampleMessages: f.sampleMessages.length <= 1 ? [""] : f.sampleMessages.filter((_, idx) => idx !== i),
    }));

  const curl = useMemo(() => {
    const body = JSON.stringify(buildPayload(form), null, 2).replace(/'/g, "'\\''");
    return `curl -X POST ${origin}/api/audit \\\n  -H 'content-type: application/json' \\\n  -d '${body}'`;
  }, [form, origin]);

  const onboardingJson = useMemo(() => (report ? JSON.stringify(report.onboarding, null, 2) : ""), [report]);

  const v = report ? VERDICT_STYLE[report.overall.verdict] : null;
  const pv = report ? VERDICT_STYLE[report.overall.projected.verdict] : null;

  return (
    <main className="mx-auto max-w-7xl px-4 pb-24 pt-6 sm:px-6">
      <nav className="flex items-center justify-between border-b border-ink-700 pb-4">
        <div className="flex items-baseline gap-2">
          <span className="font-mono text-lg font-semibold text-white">ready</span>
          <span className="font-mono text-lg text-signal">/preflight</span>
        </div>
        <a
          href="https://tryready.com"
          target="_blank"
          rel="noreferrer"
          className="text-sm text-slate-400 transition-colors hover:text-white"
        >
          tryready.com
        </a>
      </nav>

      <header className="max-w-3xl py-10">
        <h1 className="text-3xl font-semibold leading-tight text-white sm:text-4xl">Catch carrier rejections before you submit the campaign.</h1>
        <p className="mt-4 text-base leading-relaxed text-slate-400">
          Audit a brand&apos;s privacy policy, opt-in copy and sample messages against A2P 10DLC and iMessage filtering rules. Every blocker comes with a
          copy-paste fix, so the first TCR submission is the one that passes.
        </p>
      </header>

      <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,420px)_minmax(0,1fr)]">
        {/* ------------------------------ Form ------------------------------ */}
        <form
          className="space-y-4 border border-ink-700 bg-ink-900 p-4 lg:sticky lg:top-4"
          onSubmit={(e) => {
            e.preventDefault();
            void run(form);
          }}
        >
          <button
            type="button"
            onClick={loadPreset}
            disabled={loading}
            className="w-full border border-signal/50 bg-signal/10 px-4 py-3 text-left text-sm font-medium text-signal-strong transition-colors hover:bg-signal/20 disabled:opacity-60"
          >
            Load sample failing GHL agency
            <span className="mt-0.5 block text-xs font-normal text-slate-400">Fills every field. Then click Run preflight audit.</span>
          </button>

          <div>
            <label htmlFor="brand" className="mb-1 block text-xs text-slate-400">
              Brand name
            </label>
            <input
              id="brand"
              className={inputClass}
              value={form.brandName}
              onChange={(e) => setForm({ ...form, brandName: e.target.value })}
              placeholder="Apex Roofing & Solar"
              autoComplete="off"
            />
          </div>

          <div>
            <label htmlFor="policy-url" className="mb-1 block text-xs text-slate-400">
              Privacy policy URL
            </label>
            <input
              id="policy-url"
              className={inputClass}
              value={form.privacyPolicyUrl}
              onChange={(e) => setForm({ ...form, privacyPolicyUrl: e.target.value })}
              placeholder="https://example.com/privacy"
              autoComplete="off"
              inputMode="url"
            />
            <button
              type="button"
              onClick={() => setPasteOpen((o) => !o)}
              className="mt-2 text-xs text-signal hover:text-signal-strong"
              aria-expanded={pasteOpen}
            >
              {pasteOpen ? "Hide pasted policy text" : "Site blocks scraping? Paste the policy text instead"}
            </button>
            {pasteOpen ? (
              <textarea
                className={`${textareaClass} mt-2 h-40`}
                value={form.privacyPolicyText}
                onChange={(e) => setForm({ ...form, privacyPolicyText: e.target.value })}
                placeholder="Paste the full privacy policy text. When present, it is used instead of fetching the URL."
                aria-label="Pasted privacy policy text"
              />
            ) : null}
          </div>

          <div>
            <label htmlFor="optin" className="mb-1 block text-xs text-slate-400">
              Opt-in copy (the consent text next to the form or checkbox)
            </label>
            <textarea
              id="optin"
              className={`${textareaClass} h-24`}
              value={form.optInText}
              onChange={(e) => setForm({ ...form, optInText: e.target.value })}
              placeholder="By submitting this form, I agree to receive text messages from..."
            />
          </div>

          <div>
            <div className="mb-1 flex items-center justify-between">
              <span className="text-xs text-slate-400">
                Sample messages ({form.sampleMessages.length}/{MAX_MESSAGES})
              </span>
              <button
                type="button"
                onClick={addMessage}
                disabled={form.sampleMessages.length >= MAX_MESSAGES}
                className="text-xs text-signal hover:text-signal-strong disabled:text-slate-600"
              >
                Add message
              </button>
            </div>
            <div className="space-y-2">
              {form.sampleMessages.map((m, i) => (
                <div key={i} className="relative">
                  <textarea
                    className={`${textareaClass} h-24 pr-16`}
                    value={m}
                    onChange={(e) => setMessage(i, e.target.value)}
                    placeholder={`Sample message ${i + 1}`}
                    aria-label={`Sample message ${i + 1}`}
                  />
                  {form.sampleMessages.length > 1 || m ? (
                    <button
                      type="button"
                      onClick={() => removeMessage(i)}
                      className="absolute right-2 top-2 text-xs text-slate-500 hover:text-fail"
                    >
                      Remove
                    </button>
                  ) : null}
                </div>
              ))}
            </div>
          </div>

          {error ? (
            <p role="alert" className="border border-fail/40 bg-fail/10 px-3 py-2 text-sm text-fail">
              {error}
            </p>
          ) : null}

          <div className="flex gap-2">
            <button
              type="submit"
              disabled={loading}
              className="flex-1 bg-signal px-4 py-2.5 text-sm font-semibold text-ink-950 transition-colors hover:bg-signal-strong disabled:opacity-60"
            >
              {loading ? "Auditing..." : "Run preflight audit"}
            </button>
            <button
              type="button"
              onClick={clearAll}
              className="border border-ink-600 px-4 py-2.5 text-sm text-slate-300 transition-colors hover:border-slate-400 hover:text-white"
            >
              Clear
            </button>
          </div>
        </form>

        {/* ----------------------------- Results ---------------------------- */}
        <div ref={resultsRef} className="min-w-0 space-y-6 scroll-mt-4">
          {!report && !loading ? (
            <div className="border border-dashed border-ink-600 p-8">
              <h2 className="text-lg font-semibold text-white">Your audit appears here</h2>
              <p className="mt-2 max-w-xl text-sm leading-relaxed text-slate-400">
                Fill in the form, or load the sample failing agency to see a realistic rejection: a policy that shares data with affiliates, an opt-in with no
                disclosures, and messages with shorteners and spam phrasing.
              </p>
              <CodeBlock label="Call it from code" text={curl} maxHeight="max-h-56" />
            </div>
          ) : null}

          {loading ? (
            <div className="border border-ink-700 bg-ink-900 p-8 text-sm text-slate-400" role="status">
              Fetching the policy and running the rule engine...
            </div>
          ) : null}

          {report && v && pv ? (
            <>
              {/* Scorecard */}
              <Panel
                title="Compliance scorecard"
                aside={
                  <span className="text-xs text-slate-500">
                    {report.llm.used
                      ? `Rule engine + ${report.llm.provider} rewrites (${report.llm.rewritesAccepted} accepted)`
                      : "Deterministic rule engine"}
                  </span>
                }
              >
                <div className="flex flex-col gap-6 sm:flex-row sm:items-center">
                  <ScoreRing score={report.overall.score} hex={v.hex} />
                  <div className="min-w-0 flex-1 space-y-4">
                    <div className="flex flex-wrap items-center gap-2">
                      <Chip className={v.chip}>{report.overall.label}</Chip>
                      <span className="text-sm text-slate-400">
                        {report.overall.blockers} blocker{report.overall.blockers === 1 ? "" : "s"} · {report.overall.warnings} warning
                        {report.overall.warnings === 1 ? "" : "s"}
                      </span>
                    </div>
                    <p className="text-sm text-slate-300">
                      After applying every auto-fix below, projected readiness is{" "}
                      <span className={`font-mono font-semibold ${pv.text}`}>{report.overall.projected.score}</span> ({VERDICT_LABEL[report.overall.projected.verdict]}).
                    </p>
                    <div className="grid gap-3 sm:grid-cols-2">
                      <Bar label="Privacy policy" value={report.overall.breakdown.privacyPolicy} />
                      <Bar label="Opt-in copy" value={report.overall.breakdown.optIn} />
                      <Bar label="Sample messages" value={report.overall.breakdown.messages} />
                      <Bar
                        label="iMessage spam risk (worst message)"
                        value={report.overall.breakdown.imessageRisk}
                        invert
                        note={`${RISK_STYLE[report.onboarding.imessage.originalRisk.level].label.toLowerCase()} · ${report.overall.breakdown.imessageRisk}`}
                      />
                    </div>
                    {report.overall.incomplete ? (
                      <p className="text-xs text-warn">
                        Some sections were not scored (missing or unreadable policy, or no opt-in copy). The score covers what was provided.
                      </p>
                    ) : null}
                    {report.llm.enabled && report.llm.error ? (
                      <p className="text-xs text-slate-500">LLM enhancement skipped ({report.llm.error}). Rule-engine rewrites were used.</p>
                    ) : null}
                  </div>
                </div>
              </Panel>

              {/* Privacy policy */}
              <Panel
                title="Privacy policy"
                aside={
                  report.privacyPolicy.score !== null ? (
                    <>
                      <Chip className="border-ink-500 text-slate-300">Score {report.privacyPolicy.score}</Chip>
                      {report.privacyPolicy.fixNeeded && report.privacyPolicy.scoreAfterFix !== null ? (
                        <Chip className="border-pass/40 bg-pass/10 text-pass">{report.privacyPolicy.scoreAfterFix} after fix</Chip>
                      ) : null}
                    </>
                  ) : (
                    <Chip className="border-warn/40 bg-warn/10 text-warn">Not verified</Chip>
                  )
                }
              >
                <p className="text-sm text-slate-400">
                  {report.privacyPolicy.source === "pasted" ? "Source: pasted text. " : report.privacyPolicy.source === "url" ? "Source: live URL. " : ""}
                  {report.privacyPolicy.fetchMessage}
                  {report.privacyPolicy.wordCount > 0 ? ` ${report.privacyPolicy.wordCount.toLocaleString()} words analyzed.` : ""}
                </p>
                {report.privacyPolicy.status === "unverified" ? (
                  <p className="mt-3 border border-warn/40 bg-warn/10 px-3 py-2 text-sm text-warn">
                    The policy could not be read, so the checks below were skipped. Paste the policy text in the form and run the audit again, or publish the
                    clause below.
                  </p>
                ) : (
                  <ul className="mt-3 space-y-2">
                    {report.privacyPolicy.checks.map((c) => (
                      <CheckRow key={c.id} check={c} />
                    ))}
                  </ul>
                )}
                {report.privacyPolicy.conflictingSentences.length > 0 ? (
                  <div className="mt-4 border border-fail/40 bg-fail/10 p-3">
                    <p className="text-sm font-medium text-fail">Remove or rewrite these sentences. They contradict the SMS no-sharing promise:</p>
                    <ul className="mt-2 space-y-1">
                      {report.privacyPolicy.conflictingSentences.map((c) => (
                        <li key={c} className="border-l-2 border-fail/60 pl-3 font-mono text-xs text-slate-300">
                          {c}
                        </li>
                      ))}
                    </ul>
                  </div>
                ) : null}
                {report.privacyPolicy.fixClause ? (
                  <div className="mt-4">
                    <p className="mb-2 text-sm text-white">Add this section to the privacy policy page, word for word:</p>
                    <CodeBlock label="Compliant SMS clause" text={report.privacyPolicy.fixClause} />
                  </div>
                ) : (
                  <p className="mt-4 text-sm text-pass">The policy already contains every required SMS clause.</p>
                )}
              </Panel>

              {/* Opt-in */}
              <Panel
                title="Opt-in copy"
                aside={
                  report.optIn.score !== null ? (
                    <>
                      <Chip className="border-ink-500 text-slate-300">Score {report.optIn.score}</Chip>
                      <Chip className="border-pass/40 bg-pass/10 text-pass">{report.optIn.scoreAfterFix} after fix</Chip>
                    </>
                  ) : (
                    <Chip className="border-ink-500 text-slate-400">Not provided</Chip>
                  )
                }
              >
                {report.optIn.status === "skipped" ? (
                  <p className="text-sm text-slate-400">No opt-in copy was provided, so it was not scored. Use the compliant version below on the sign-up form.</p>
                ) : (
                  <ul className="space-y-2">
                    {report.optIn.checks.map((c) => (
                      <CheckRow key={c.id} check={c} />
                    ))}
                  </ul>
                )}
                <div className="mt-4">
                  <p className="mb-2 text-sm text-white">Compliant opt-in language:</p>
                  <CodeBlock label="Opt-in copy" text={report.optIn.suggestedCopy} maxHeight="max-h-60" />
                </div>
              </Panel>

              {/* Messages */}
              <Panel
                title="Sample messages"
                aside={<CopyButton label="Copy all rewritten" text={report.messages.map((m) => m.rewritten.text).join("\n\n")} />}
              >
                <div className="space-y-4">
                  {report.messages.map((m) => (
                    <MessageCard key={m.index} m={m} />
                  ))}
                </div>
              </Panel>

              {/* Onboarding JSON */}
              <Panel title="Sub-account onboarding JSON" aside={<CopyButton label="Copy sub-account onboarding JSON" text={onboardingJson} />}>
                <p className="mb-3 text-sm text-slate-400">
                  This is the <span className="font-mono text-slate-300">onboarding</span> object returned by every <span className="font-mono text-slate-300">/api/audit</span> response. Post it
                  to the sub-account creation webhook to gate or auto-fix the TCR submission.
                </p>
                <CodeBlock label="ready.preflight.completed" text={onboardingJson} maxHeight="max-h-[28rem]" />
              </Panel>

              {/* API snippet */}
              <Panel title="Call it from your onboarding flow" aside={<CopyButton label="Copy curl" text={curl} />}>
                <CodeBlock label="curl" text={curl} maxHeight="max-h-72" />
              </Panel>
              {report.overall.verdict === "PASS" || report.overall.projected.verdict === "PASS" ? (
  <a
    href="https://tryready.com"
    target="_blank"
    rel="noreferrer"
    className="block border border-signal/50 bg-signal/10 p-4 transition-colors hover:bg-signal/20"
  >
    <p className="text-sm font-semibold text-white">Compliant and ready to register?</p>
    <p className="mt-1 text-sm text-slate-300">Ready files this in 1 call and hosts your opt-in page →</p>
  </a>
) : null}
            </>
          ) : null}
        </div>
      </div>
            <footer className="mt-16 border-t border-ink-700 pt-4 text-sm text-slate-500">
        Built by {AUTHOR_NAME} •{" "}
        <a href={GITHUB_URL} target="_blank" rel="noreferrer" className="text-slate-400 hover:text-white">
          GitHub
        </a>
      </footer>
    </main>
  );
}
