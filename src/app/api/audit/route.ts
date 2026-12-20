import { NextRequest, NextResponse } from "next/server";
import { htmlToText, runAudit, type AuditInput, type PolicyInput } from "@/lib/complianceEngine";
import { fetchPolicyPage, normalizeUrl } from "@/lib/fetchPolicy";
import { getLlmConfig, requestLlmRewrites } from "@/lib/llm";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 30;

const CORS: Record<string, string> = {
  "access-control-allow-origin": "*",
  "access-control-allow-methods": "POST, GET, OPTIONS",
  "access-control-allow-headers": "content-type, authorization",
  "access-control-max-age": "86400",
};

const LIMIT = 30;
const WINDOW_MS = 60_000;
const hits = new Map<string, { count: number; reset: number }>();

function rateLimit(key: string): { allowed: boolean; retryAfter: number } {
  const now = Date.now();
  if (hits.size > 5000) {
    hits.forEach((v, k) => {
      if (v.reset <= now) hits.delete(k);
    });
  }
  const entry = hits.get(key);
  if (!entry || entry.reset <= now) {
    hits.set(key, { count: 1, reset: now + WINDOW_MS });
    return { allowed: true, retryAfter: 0 };
  }
  entry.count += 1;
  if (entry.count > LIMIT) return { allowed: false, retryAfter: Math.max(1, Math.ceil((entry.reset - now) / 1000)) };
  return { allowed: true, retryAfter: 0 };
}

function json(body: unknown, status = 200, extra: Record<string, string> = {}): NextResponse {
  return NextResponse.json(body, { status, headers: { ...CORS, "cache-control": "no-store", ...extra } });
}

export async function OPTIONS(): Promise<NextResponse> {
  return new NextResponse(null, { status: 204, headers: CORS });
}

export async function GET(): Promise<NextResponse> {
  return json({
    name: "ready-preflight",
    description: "A2P 10DLC and iMessage preflight audit. POST a brand, privacy policy, opt-in copy and sample messages.",
    method: "POST",
    body: {
      brandName: "string (required)",
      privacyPolicyUrl: "string (optional if privacyPolicyText is given)",
      privacyPolicyText: "string (optional paste fallback, used instead of fetching when present)",
      optInText: "string (optional)",
      sampleMessages: "string[] (required, 1 to 10)",
      contactEmail: "string (optional, used in generated clauses)",
    },
  });
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

type Validated = { ok: true; value: AuditInput; urlGiven: boolean } | { ok: false; errors: string[] };

function validate(body: unknown): Validated {
  const errors: string[] = [];
  if (!isRecord(body)) return { ok: false, errors: ["Request body must be a JSON object."] };

  const optString = (key: string, max: number): string => {
    const v = body[key];
    if (v === undefined || v === null) return "";
    if (typeof v !== "string") {
      errors.push(`${key} must be a string.`);
      return "";
    }
    if (v.length > max) {
      errors.push(`${key} is too long (max ${max} characters).`);
      return "";
    }
    return v.trim();
  };

  const brandName = optString("brandName", 120);
  if (!brandName) errors.push("brandName is required.");
  else if (brandName.length < 2) errors.push("brandName must be at least 2 characters.");

  const privacyPolicyUrl = optString("privacyPolicyUrl", 2048);
  const privacyPolicyText = optString("privacyPolicyText", 200_000);
  const optInText = optString("optInText", 5000);
  const contactEmail = optString("contactEmail", 200);
  if (contactEmail && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(contactEmail)) errors.push("contactEmail must be a valid email address.");

  const rawMessages = body.sampleMessages;
  const messages: string[] = [];
  if (!Array.isArray(rawMessages)) {
    errors.push("sampleMessages must be an array of strings.");
  } else {
    rawMessages.forEach((m, i) => {
      if (typeof m !== "string") {
        errors.push(`sampleMessages[${i}] must be a string.`);
        return;
      }
      const t = m.trim();
      if (!t) return;
      if (t.length > 1600) errors.push(`sampleMessages[${i}] is too long (max 1600 characters).`);
      else messages.push(t);
    });
    if (messages.length === 0 && errors.length === 0) errors.push("Provide at least one non-empty sample message.");
    if (messages.length > 10) errors.push("A maximum of 10 sample messages is supported.");
  }

  if (privacyPolicyUrl && !normalizeUrl(privacyPolicyUrl)) errors.push("privacyPolicyUrl is not a valid http(s) URL.");

  if (errors.length > 0) return { ok: false, errors };
  return {
    ok: true,
    urlGiven: privacyPolicyUrl.length > 0,
    value: {
      brandName,
      privacyPolicyUrl: privacyPolicyUrl || undefined,
      privacyPolicyText: privacyPolicyText || undefined,
      optInText: optInText || undefined,
      contactEmail: contactEmail || undefined,
      sampleMessages: messages,
    },
  };
}

async function resolvePolicy(input: AuditInput): Promise<PolicyInput> {
  const url = input.privacyPolicyUrl ? normalizeUrl(input.privacyPolicyUrl) : null;
  const pasted = input.privacyPolicyText?.trim() ?? "";

  if (pasted.length >= 40) {
    const looksHtml = /<\s*(html|body|div|p|h1|h2|section|article)\b/i.test(pasted);
    return {
      source: "pasted",
      status: "analyzed",
      url,
      finalUrl: null,
      text: looksHtml ? htmlToText(pasted) : pasted,
      message: "Analyzed the pasted policy text.",
    };
  }

  if (url) {
    const res = await fetchPolicyPage(url);
    if (res.status === "fetched" && res.text !== null) {
      if (res.text.length < 300) {
        return {
          source: "url",
          status: "thin_content",
          url,
          finalUrl: res.finalUrl,
          text: null,
          message:
            "The page loaded but contains almost no readable text, which usually means it is rendered with JavaScript. Paste the policy text to continue.",
        };
      }
      return { source: "url", status: "analyzed", url, finalUrl: res.finalUrl, text: res.text, message: res.message };
    }
    const status: PolicyInput["status"] =
      res.status === "blocked" ? "blocked" : res.status === "not_html" ? "not_html" : res.status === "invalid_url" ? "invalid_url" : "unreachable";
    return { source: "url", status, url, finalUrl: res.finalUrl, text: null, message: res.message };
  }

  return { source: "none", status: "none", url: null, finalUrl: null, text: null, message: "No privacy policy URL or text was provided." };
}

export async function POST(req: NextRequest): Promise<NextResponse> {
  const ip = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || req.headers.get("x-real-ip") || "anonymous";
  const rl = rateLimit(ip);
  if (!rl.allowed) {
    return json({ ok: false, errors: ["Rate limit exceeded. Try again shortly."] }, 429, { "retry-after": String(rl.retryAfter) });
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return json({ ok: false, errors: ["Request body must be valid JSON."] }, 400);
  }

  const parsed = validate(body);
  if (!parsed.ok) return json({ ok: false, errors: parsed.errors }, 400);
  const input = parsed.value;

  try {
    const policy = await resolvePolicy(input);
    let report = runAudit(input, policy);

    const cfg = getLlmConfig();
    if (cfg) {
      const result = await requestLlmRewrites(cfg, {
        brandName: report.brandName,
        domain: report.onboarding.brand.domain,
        messages: report.messages,
      });
      const hasAny = result.rewrites.some((r) => r !== null);
      if (hasAny) report = runAudit(input, policy, result.rewrites);
      const accepted = report.messages.filter((m) => m.rewritten.source === "llm").length;
      report.llm = {
        enabled: true,
        provider: cfg.provider,
        model: cfg.model,
        used: accepted > 0,
        rewritesAccepted: accepted,
        error: result.error,
      };
    }

    return json(report);
  } catch {
    return json({ ok: false, errors: ["The audit failed unexpectedly. Please try again."] }, 500);
  }
}
