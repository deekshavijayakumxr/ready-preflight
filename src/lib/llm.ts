import type { MessageAnalysis } from "@/lib/complianceEngine";

export interface LlmConfig {
  provider: "groq" | "openai";
  apiKey: string;
  model: string;
  url: string;
}

export function getLlmConfig(): LlmConfig | null {
  const groq = process.env.GROQ_API_KEY?.trim();
  if (groq) {
    return {
      provider: "groq",
      apiKey: groq,
      model: process.env.GROQ_MODEL?.trim() || "llama-3.3-70b-versatile",
      url: "https://api.groq.com/openai/v1/chat/completions",
    };
  }
  const openai = process.env.OPENAI_API_KEY?.trim();
  if (openai) {
    return {
      provider: "openai",
      apiKey: openai,
      model: process.env.OPENAI_MODEL?.trim() || "gpt-4o-mini",
      url: "https://api.openai.com/v1/chat/completions",
    };
  }
  return null;
}

export interface LlmResult {
  rewrites: (string | null)[];
  error: string | null;
}

export async function requestLlmRewrites(
  cfg: LlmConfig,
  args: { brandName: string; domain: string | null; messages: MessageAnalysis[] },
): Promise<LlmResult> {
  const empty = args.messages.map(() => null as string | null);
  const system = [
    "You are a US A2P 10DLC and iMessage compliance copywriter.",
    "Rewrite each SMS so it passes TCR and carrier review and avoids iMessage spam filters, while keeping the original meaning.",
    `Brand name: ${args.brandName}.`,
    args.domain ? `Brand domain: ${args.domain}. If a link is kept it must be on this domain.` : "No brand domain is known, so remove links instead of inventing one.",
    "Hard rules: identify the brand in the message; never use public URL shorteners (bit.ly, tinyurl, t.co and similar); at most one link; no emoji; no ALL-CAPS words except STOP, HELP and acronyms; at most one exclamation mark; remove urgency, prize, guarantee and SHAFT-C or high-risk wording; keep merge tags such as {{contact.first_name}} unchanged.",
    'Promotional or conversational messages must end with: "Msg freq varies. Msg & data rates may apply. Reply STOP to opt out, HELP for help."',
    'Transactional messages (reminders, confirmations) must include "Reply STOP to opt out."',
    "Keep each message under 320 characters when possible.",
    'Respond with JSON only, in this exact shape: {"rewrites": ["...", "..."]}. The array must have the same length and order as the input.',
  ].join("\n");

  const user = JSON.stringify({
    messages: args.messages.map((m) => ({
      text: m.original,
      issues: m.issues.filter((i) => i.severity !== "info").map((i) => i.message),
    })),
  });

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 12_000);
  try {
    const res = await fetch(cfg.url, {
      method: "POST",
      signal: controller.signal,
      headers: { "content-type": "application/json", authorization: `Bearer ${cfg.apiKey}` },
      body: JSON.stringify({
        model: cfg.model,
        temperature: 0.2,
        max_tokens: 1500,
        response_format: { type: "json_object" },
        messages: [
          { role: "system", content: system },
          { role: "user", content: user },
        ],
      }),
    });
    if (!res.ok) {
      return { rewrites: empty, error: `${cfg.provider} returned HTTP ${res.status}` };
    }
    const data = (await res.json()) as { choices?: { message?: { content?: string } }[] };
    const content = data.choices?.[0]?.message?.content;
    if (!content) return { rewrites: empty, error: "Empty LLM response" };
    const parsed = JSON.parse(content) as { rewrites?: unknown };
    if (!Array.isArray(parsed.rewrites)) return { rewrites: empty, error: "LLM response had no rewrites array" };
    const rewrites = args.messages.map((_, i) => {
      const v = (parsed.rewrites as unknown[])[i];
      return typeof v === "string" && v.trim().length > 0 && v.length <= 1600 ? v.trim() : null;
    });
    return { rewrites, error: null };
  } catch (err) {
    const msg = err instanceof Error ? (err.name === "AbortError" ? "LLM request timed out" : err.message) : "LLM request failed";
    return { rewrites: empty, error: msg };
  } finally {
    clearTimeout(timer);
  }
}
