/**
 * ready-preflight compliance engine
 *
 * Pure TypeScript with no Node or DOM APIs, so it runs identically in the
 * API route (server) and in the browser. Everything here is deterministic:
 * the audit works 100% without any LLM key.
 */

/* -------------------------------------------------------------------------- */
/* Types                                                                      */
/* -------------------------------------------------------------------------- */

export type Severity = "critical" | "warning" | "info";
export type CheckStatus = "pass" | "weak" | "fail";
export type Verdict = "PASS" | "NEEDS_FIX" | "HIGH_REJECTION_RISK";
export type MessageKind = "promotional" | "transactional" | "mixed" | "conversational";
export type RiskLevel = "low" | "medium" | "high";

export interface AuditInput {
  brandName: string;
  privacyPolicyUrl?: string;
  privacyPolicyText?: string;
  optInText?: string;
  sampleMessages: string[];
  contactEmail?: string;
}

export interface PolicyInput {
  source: "url" | "pasted" | "none";
  status:
    | "analyzed"
    | "blocked"
    | "unreachable"
    | "invalid_url"
    | "not_html"
    | "thin_content"
    | "none";
  url: string | null;
  finalUrl: string | null;
  text: string | null;
  message: string;
}

export interface AuditContext {
  brandName: string;
  domain: string | null;
  policyUrl: string | null;
  contactEmail: string | null;
}

export interface ComplianceCheck {
  id: string;
  title: string;
  required: boolean;
  status: CheckStatus;
  severity: Severity;
  weight: number;
  detail: string;
  evidence: string | null;
  fix: string | null;
}

export interface PrivacyAnalysis {
  status: "analyzed" | "unverified";
  source: PolicyInput["source"];
  fetchStatus: PolicyInput["status"];
  fetchMessage: string;
  url: string | null;
  finalUrl: string | null;
  wordCount: number;
  score: number | null;
  scoreAfterFix: number | null;
  checks: ComplianceCheck[];
  fixNeeded: boolean;
  fixClause: string | null;
  conflictingSentences: string[];
}

export interface OptInAnalysis {
  status: "analyzed" | "skipped";
  score: number | null;
  scoreAfterFix: number;
  checks: ComplianceCheck[];
  suggestedCopy: string;
}

export interface MessageIssue {
  id: string;
  channel: "carrier" | "imessage";
  severity: Severity;
  line: number;
  excerpt: string | null;
  message: string;
  fix: string;
  autoFixed: boolean;
  imessageImpact: number;
}

export interface ImessageRisk {
  score: number;
  level: RiskLevel;
  reasons: string[];
}

export interface RewrittenMessage {
  text: string;
  source: "rules" | "llm";
  score: number;
  verdict: Verdict;
  segments: number;
  encoding: "GSM-7" | "UCS-2";
  imessage: ImessageRisk;
  remainingIssues: MessageIssue[];
}

export interface MessageAnalysis {
  index: number;
  original: string;
  kind: MessageKind;
  score: number;
  verdict: Verdict;
  characters: number;
  segments: number;
  encoding: "GSM-7" | "UCS-2";
  issues: MessageIssue[];
  imessage: ImessageRisk;
  rewritten: RewrittenMessage;
}

export interface BlockerItem {
  area: "privacy_policy" | "opt_in" | "sample_message";
  messageIndex: number | null;
  code: string;
  severity: Severity;
  detail: string;
  fix: string;
}

export interface OnboardingPayload {
  event: "ready.preflight.completed";
  version: "1.0";
  generatedAt: string;
  brand: { name: string; domain: string | null; privacyPolicyUrl: string | null };
  decision: "approve" | "apply_autofixes" | "manual_review";
  readyToSubmit: boolean;
  verdict: Verdict;
  readinessScore: number;
  projectedScoreAfterAutofix: number;
  blockers: BlockerItem[];
  tcrSubmission: {
    useCase: string;
    campaignDescription: string;
    messageFlow: string;
    privacyPolicyUrl: string | null;
    privacyPolicyClause: string | null;
    sampleMessages: string[];
  };
  imessage: {
    originalRisk: { level: RiskLevel; score: number };
    afterAutofixRisk: { level: RiskLevel; score: number };
    recommendation: string;
  };
}

export interface AuditReport {
  ok: true;
  brandName: string;
  generatedAt: string;
  overall: {
    score: number;
    verdict: Verdict;
    label: string;
    blockers: number;
    warnings: number;
    incomplete: boolean;
    projected: { score: number; verdict: Verdict };
    breakdown: {
      privacyPolicy: number | null;
      optIn: number | null;
      messages: number;
      imessageRisk: number;
    };
  };
  privacyPolicy: PrivacyAnalysis;
  optIn: OptInAnalysis;
  messages: MessageAnalysis[];
  onboarding: OnboardingPayload;
  llm: LlmMeta;
}

export interface LlmMeta {
  enabled: boolean;
  provider: "groq" | "openai" | null;
  model: string | null;
  used: boolean;
  rewritesAccepted: number;
  error: string | null;
}

/* -------------------------------------------------------------------------- */
/* Small helpers                                                              */
/* -------------------------------------------------------------------------- */

export function verdictFromScore(score: number): Verdict {
  if (score >= 85) return "PASS";
  if (score >= 60) return "NEEDS_FIX";
  return "HIGH_REJECTION_RISK";
}

export function verdictLabel(v: Verdict): string {
  if (v === "PASS") return "Pass";
  if (v === "NEEDS_FIX") return "Needs fix";
  return "High rejection risk";
}

function clamp(n: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, n));
}

function truncate(s: string, n: number): string {
  const t = s.replace(/\s+/g, " ").trim();
  return t.length > n ? `${t.slice(0, n - 1)}…` : t;
}

export function normalizeChars(s: string): string {
  return s
    .replace(/[\u2018\u2019\u201A\u201B\u2032]/g, "'")
    .replace(/[\u201C\u201D\u201E\u201F\u2033]/g, '"')
    .replace(/[\u2013\u2014\u2212]/g, "-")
    .replace(/\u2026/g, "...")
    .replace(/[\u00A0\u2007\u202F\u2009\u200A]/g, " ")
    .replace(/[\u200B\uFEFF]/g, "");
}

function lineOf(text: string, index: number): number {
  return text.slice(0, Math.max(0, index)).split("\n").length;
}

export function domainFromUrl(url: string | null | undefined): string | null {
  if (!url) return null;
  try {
    const u = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(url) ? url : `https://${url}`);
    const host = u.hostname.toLowerCase().replace(/^www\./, "");
    return host.includes(".") ? host : null;
  } catch {
    return null;
  }
}

/* -------------------------------------------------------------------------- */
/* HTML → text extractor                                                      */
/* -------------------------------------------------------------------------- */

const NAMED_ENTITIES: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
  rsquo: "'",
  lsquo: "'",
  ldquo: '"',
  rdquo: '"',
  ndash: "-",
  mdash: "-",
  hellip: "...",
  copy: "(c)",
  reg: "(R)",
  trade: "(TM)",
  bull: "-",
  middot: "-",
};

function decodeEntities(s: string): string {
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z][a-z0-9]*);/gi, (m, body: string) => {
    if (body[0] === "#") {
      const code =
        body[1] === "x" || body[1] === "X" ? parseInt(body.slice(2), 16) : parseInt(body.slice(1), 10);
      if (!Number.isFinite(code) || code <= 0 || code > 0x10ffff) return " ";
      try {
        return String.fromCodePoint(code);
      } catch {
        return " ";
      }
    }
    const named = NAMED_ENTITIES[body.toLowerCase()];
    return named !== undefined ? named : m;
  });
}

/** Converts raw HTML into readable plain text, preserving mailto:/tel: contact info. */
export function htmlToText(html: string): string {
  const contacts: string[] = [];
  const hrefRe = /href\s*=\s*["']\s*(mailto|tel):([^"'?>\s]+)/gi;
  let hm: RegExpExecArray | null;
  while ((hm = hrefRe.exec(html)) !== null) {
    try {
      contacts.push(decodeURIComponent(hm[2]));
    } catch {
      contacts.push(hm[2]);
    }
  }

  let s = html;
  s = s.replace(/<!--[\s\S]*?-->/g, " ");
  s = s.replace(/<(script|style|noscript|svg|template|head|iframe|canvas)\b[\s\S]*?<\/\1\s*>/gi, " ");
  s = s.replace(/<br\s*\/?>/gi, "\n");
  s = s.replace(/<\/(p|div|section|article|li|ul|ol|h[1-6]|tr|table|header|footer|main|blockquote|form|dd|dt)\s*>/gi, "\n");
  s = s.replace(/<[^>]*>/g, " ");
  s = decodeEntities(s);
  s = s.replace(/[ \t\f\v\u00a0]+/g, " ");
  s = s.replace(/ *\n */g, "\n").replace(/\n{3,}/g, "\n\n").trim();

  const uniqueContacts = Array.from(new Set(contacts));
  if (uniqueContacts.length > 0 && !uniqueContacts.every((c) => s.includes(c))) {
    s += `\n\nContact links: ${uniqueContacts.join(" ")}`;
  }
  return s;
}

/* -------------------------------------------------------------------------- */
/* Brand + URL utilities                                                      */
/* -------------------------------------------------------------------------- */

const BRAND_STOP = new Set(["and", "the", "llc", "inc", "co", "ltd", "corp", "corporation", "company", "group", "pllc", "lp", "llp"]);

function words(s: string): string[] {
  return s
    .toLowerCase()
    .replace(/&/g, " ")
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .split(" ")
    .filter(Boolean);
}

export function brandMentioned(text: string, brand: string): boolean {
  let b = words(brand).filter((w) => !BRAND_STOP.has(w));
  if (b.length === 0) b = words(brand);
  if (b.length === 0) return true;
  const hay = ` ${words(text).filter((w) => !BRAND_STOP.has(w)).join(" ")} `;
  if (hay.includes(` ${b.join(" ")} `)) return true;
  if (b.length >= 3 && hay.includes(` ${b.slice(0, 2).join(" ")} `)) return true;
  return false;
}

const SHORTENERS = [
  "bit.ly", "bitly.com", "tinyurl.com", "t.co", "goo.gl", "ow.ly", "is.gd", "buff.ly", "cutt.ly",
  "rebrand.ly", "rb.gy", "shorturl.at", "tiny.cc", "bl.ink", "lnkd.in", "t.ly", "s.id", "v.gd",
  "soo.gd", "clck.ru", "adf.ly", "tr.im", "snip.ly", "short.io", "shorte.st", "x.co", "ift.tt",
  "dlvr.it", "wp.me", "fb.me", "t2m.io", "qr.ae", "j.mp", "bit.do", "mcaf.ee", "su.pr", "po.st",
  "tny.im", "trib.al", "ln.is", "shr.lc", "urlz.fr", "0rz.tw", "hyperurl.co",
];

export function isShortener(host: string): boolean {
  const h = host.toLowerCase();
  return SHORTENERS.some((d) => h === d || h.endsWith(`.${d}`));
}

const SHORT_ALT = SHORTENERS.map((d) => d.replace(/\./g, "\\.")).join("|");
const TLDS =
  "com|net|org|io|co|us|ai|app|link|biz|info|dev|xyz|online|site|store|shop|ly|gl|ink|page|click|health|care|tech|cloud|gg|tv|cc|sh|ws|uk|ca|au|ae|sg|nz|ie|club|live|pro|top|vip|wiki|today|agency|solutions|services|digital|media|email|world|life|fun|space|website|bio|run|team|group|studio|design|marketing|finance|money";
const HOST_LABELS = String.raw`(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+`;
const URL_PATH = String.raw`(?::\d+)?(?:[/?#][^\s<>"']*)?`;
const URL_SRC =
  String.raw`(?<![@\w./-])(https?:\/\/${HOST_LABELS}[a-z]{2,}${URL_PATH}` +
  String.raw`|(?:www\.)?(?:(?:${SHORT_ALT})|${HOST_LABELS}(?:${TLDS}))(?![a-z0-9-])${URL_PATH})`;

export interface FoundUrl {
  raw: string;
  host: string;
  index: number;
}

export function extractUrls(text: string): FoundUrl[] {
  const re = new RegExp(URL_SRC, "gi");
  const out: FoundUrl[] = [];
  let m: RegExpExecArray | null;
  while ((m = re.exec(text)) !== null) {
    const raw = m[1].replace(/[.,;:!?)\]}"']+$/, "");
    if (!raw) continue;
    const host = raw
      .replace(/^https?:\/\//i, "")
      .replace(/^www\./i, "")
      .split(/[/?#:]/)[0]
      .toLowerCase();
    out.push({ raw, host, index: m.index });
  }
  return out;
}

function hostMatchesDomain(host: string, domain: string): boolean {
  return host === domain || host.endsWith(`.${domain}`);
}

/* -------------------------------------------------------------------------- */
/* Context                                                                    */
/* -------------------------------------------------------------------------- */

const EMAIL_RE = /[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/gi;

function firstEmail(text: string): string | null {
  const re = new RegExp(EMAIL_RE.source, "gi");
  let m: RegExpExecArray | null;
  while ((m = re.exec(text)) !== null) {
    if (!/\.(png|jpe?g|gif|svg|webp)$/i.test(m[0])) return m[0];
  }
  return null;
}

export function buildContext(input: AuditInput, policy: PolicyInput): AuditContext {
  const domain = domainFromUrl(policy.finalUrl ?? policy.url ?? input.privacyPolicyUrl ?? null);
  const explicit = input.contactEmail && /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(input.contactEmail.trim()) ? input.contactEmail.trim() : null;
  const detected = policy.text ? firstEmail(policy.text) : null;
  const contactEmail = explicit ?? detected ?? (domain ? `privacy@${domain}` : null);
  return {
    brandName: input.brandName.trim(),
    domain,
    policyUrl: policy.finalUrl ?? policy.url ?? null,
    contactEmail,
  };
}

/* -------------------------------------------------------------------------- */
/* Privacy policy analysis                                                    */
/* -------------------------------------------------------------------------- */

const SMS_STRICT =
  /\b(?:sms|mms|text messag(?:e|es|ing)|texting|texts|text alerts?|text (?:program|notifications?)|mobile (?:phone )?(?:number|information|opt-?in|data|messag\w*|originator)|opt-?in data|short ?codes?|messaging program)\b/i;
const NEG = /\b(?:not|never|no|neither|nor|without|cannot)\b|n't\b/i;
const SHARE_VERB = /\b(?:shar(?:e|ed|es|ing)|sell|sold|selling|sale of|rent(?:ed|ing)?|disclos\w*|transfer\w*)\b/i;
const THIRD = /\b(?:third[- ]part(?:y|ies)|affiliates?|subsidiar(?:y|ies)|unaffiliated|any(?:one| other) (?:compan|organi|entit)\w*)\b/i;
const MKT = /\b(?:market\w*|promot\w*|advertis\w*)\b/i;
const CONFLICT = /\b(?:we|company|us)\s+(?:(?:may|will|can|also)\s+)*(?:share|sell|disclose|rent|transfer)\b/i;
const STOP_RE = /\b(?:reply(?:ing)?|text(?:ing)?|send(?:ing)?|respond(?:ing)?|type|answer)\b[^.\n]{0,40}\bstop\b/i;
const GENERIC_OPTOUT = /\b(?:opt[- ]?out|unsubscribe|stop receiving|withdraw (?:your )?consent|revoke (?:your )?consent)\b/i;
const PHONE_RE = /(?:\+?\d{1,2}[\s.-]?)?\(?\d{3}\)?[\s.-]?\d{3}[\s.-]?\d{4}/;
const ADDRESS_RE = /\b\d{1,6}\s+[A-Za-z0-9 .]{3,40}\s+(?:street|st|avenue|ave|road|rd|blvd|boulevard|suite|ste|drive|dr|lane|ln|way)\b/i;

function splitSentences(text: string): string[] {
  return normalizeChars(text)
    .split(/(?<=[.!?])\s+|\n+/)
    .map((s) => s.trim())
    .filter((s) => s.length > 0)
    .map((s) => (s.length > 1500 ? s.slice(0, 1500) : s));
}

function windowAround(sentences: string[], i: number): string {
  return sentences.slice(Math.max(0, i - 1), Math.min(sentences.length, i + 2)).join(" ");
}

function checkSeverity(status: CheckStatus, onFail: Severity, onWeak: Severity): Severity {
  if (status === "pass") return "info";
  return status === "fail" ? onFail : onWeak;
}

function statusCredit(s: CheckStatus): number {
  return s === "pass" ? 1 : s === "weak" ? 0.5 : 0;
}

function scoreChecks(checks: ComplianceCheck[]): number {
  const total = checks.reduce((a, c) => a + c.weight, 0);
  if (total === 0) return 100;
  const earned = checks.reduce((a, c) => a + c.weight * statusCredit(c.status), 0);
  return Math.round((earned / total) * 100);
}

interface PolicyEvaluation {
  checks: ComplianceCheck[];
  score: number;
  conflicts: string[];
}

function evaluatePolicy(rawText: string, ctx: AuditContext): PolicyEvaluation {
  const text = normalizeChars(rawText);
  const sentences = splitSentences(text);
  const checks: ComplianceCheck[] = [];

  /* 1. No sharing of SMS opt-in data with third parties / affiliates */
  let shareStatus: CheckStatus = "fail";
  let shareEvidence: string | null = null;
  let shareDetail = "No statement found that SMS opt-in data and phone numbers are not shared with third parties or affiliates.";
  let strongIdx = -1;
  let weakIdx = -1;
  for (let i = 0; i < sentences.length; i++) {
    const s = sentences[i];
    if (NEG.test(s) && SHARE_VERB.test(s) && THIRD.test(s)) {
      if (SMS_STRICT.test(windowAround(sentences, i))) {
        strongIdx = i;
        break;
      }
      if (weakIdx === -1) weakIdx = i;
    }
  }
  const conflicts: string[] = [];
  for (const sent of sentences) {
    if (CONFLICT.test(sent) && THIRD.test(sent) && MKT.test(sent) && conflicts.length < 5) conflicts.push(sent);
  }
  const conflictSentence: string | null = conflicts.length > 0 ? conflicts[0] : null;
  if (strongIdx !== -1) {
    shareStatus = "pass";
    shareEvidence = truncate(sentences[strongIdx], 240);
    shareDetail = "Policy explicitly says mobile/SMS data is not shared with third parties or affiliates.";
  } else if (weakIdx !== -1) {
    shareStatus = "weak";
    shareEvidence = truncate(sentences[weakIdx], 240);
    shareDetail =
      "A generic no-sharing statement exists, but it does not name SMS opt-in data or mobile numbers. TCR reviewers look for the SMS-specific wording.";
  }
  if (conflictSentence && shareStatus !== "fail") {
    shareStatus = "weak";
    shareDetail +=
      " The policy also says data may be shared with affiliates or partners for marketing, which contradicts the SMS promise.";
    shareEvidence = shareEvidence ?? truncate(conflictSentence, 240);
  } else if (conflictSentence && shareStatus === "fail") {
    shareDetail =
      "The policy says information may be shared with affiliates, partners, or third parties for marketing, and has no SMS exception. This is the most common 10DLC rejection reason.";
    shareEvidence = truncate(conflictSentence, 240);
  }
  checks.push({
    id: "no_third_party_sharing",
    title: "SMS opt-in data is not shared with third parties or affiliates",
    required: true,
    status: shareStatus,
    severity: checkSeverity(shareStatus, "critical", "warning"),
    weight: 45,
    detail: shareDetail,
    evidence: shareEvidence,
    fix:
      shareStatus === "pass"
        ? null
        : conflictSentence
          ? "Publish the SMS section below, and remove or rewrite the sentence that shares data with affiliates or partners for marketing so it excludes SMS data."
          : "Publish the SMS section below. It contains the exact no-sharing language carriers expect.",
  });

  /* 2. Opt-out instructions */
  let optStatus: CheckStatus = "fail";
  let optEvidence: string | null = null;
  let optDetail = "No instructions for opting out of text messages were found.";
  const stopIdx = sentences.findIndex((s) => STOP_RE.test(s));
  if (stopIdx !== -1) {
    optStatus = "pass";
    optEvidence = truncate(sentences[stopIdx], 240);
    optDetail = "Policy tells subscribers how to opt out of texts with the STOP keyword.";
  } else {
    const genericIdx = sentences.findIndex((s) => GENERIC_OPTOUT.test(s));
    if (genericIdx !== -1) {
      optStatus = "weak";
      optEvidence = truncate(sentences[genericIdx], 240);
      optDetail = SMS_STRICT.test(text)
        ? "An opt-out is mentioned, but without the STOP keyword instruction."
        : "The only opt-out language found looks email-oriented. It does not explain how to stop text messages.";
    }
  }
  checks.push({
    id: "opt_out_instructions",
    title: "Clear text opt-out instructions (reply STOP)",
    required: true,
    status: optStatus,
    severity: checkSeverity(optStatus, "critical", "warning"),
    weight: 20,
    detail: optDetail,
    evidence: optEvidence,
    fix: optStatus === "pass" ? null : "Add the opt-out paragraph from the SMS section below.",
  });

  /* 3. Contact information */
  const email = firstEmail(text);
  const phoneMatch = PHONE_RE.exec(text);
  const addressMatch = ADDRESS_RE.exec(text);
  let contactStatus: CheckStatus = "fail";
  let contactEvidence: string | null = null;
  let contactDetail = "No contact information (email, phone number, or address) was found.";
  if (email || phoneMatch || addressMatch) {
    contactStatus = "pass";
    contactEvidence = email ?? (phoneMatch ? phoneMatch[0] : addressMatch ? truncate(addressMatch[0], 120) : null);
    contactDetail = "Policy lists a way to contact the business.";
  } else if (/\b(?:contact us|reach us|get in touch|contact form)\b/i.test(text)) {
    contactStatus = "weak";
    contactDetail = "Policy says to contact the business but gives no email, phone number, or address.";
  }
  checks.push({
    id: "contact_information",
    title: "Contact information for privacy questions",
    required: true,
    status: contactStatus,
    severity: checkSeverity(contactStatus, "warning", "warning"),
    weight: 15,
    detail: contactDetail,
    evidence: contactEvidence,
    fix: contactStatus === "pass" ? null : "Add the contact line from the SMS section below with a monitored email address.",
  });

  /* 4. SMS program disclosure (recommended) */
  const smsIdx = sentences.findIndex((s) => SMS_STRICT.test(s) && /\b(?:collect|use|process|store|send|receive|opt|consent|messag\w*)\b/i.test(s));
  let smsStatus: CheckStatus = "fail";
  let smsEvidence: string | null = null;
  let smsDetail = "The policy never mentions SMS or text messaging, so reviewers cannot tell the SMS program is covered.";
  if (smsIdx !== -1) {
    smsStatus = "pass";
    smsEvidence = truncate(sentences[smsIdx], 240);
    smsDetail = "Policy has a section covering the SMS or text messaging program.";
  } else if (SMS_STRICT.test(text)) {
    smsStatus = "weak";
    smsDetail = "SMS is mentioned but without describing what is collected or how it is used.";
  }
  checks.push({
    id: "sms_program_disclosure",
    title: "Dedicated SMS / text messaging section",
    required: false,
    status: smsStatus,
    severity: checkSeverity(smsStatus, "warning", "info"),
    weight: 10,
    detail: smsDetail,
    evidence: smsEvidence,
    fix: smsStatus === "pass" ? null : "Publish the SMS section below as its own heading in your policy.",
  });

  /* 5. Brand identity (recommended) */
  const brandOk = brandMentioned(text, ctx.brandName);
  checks.push({
    id: "brand_identity",
    title: "Policy names the brand that sends the texts",
    required: false,
    status: brandOk ? "pass" : "fail",
    severity: brandOk ? "info" : "warning",
    weight: 10,
    detail: brandOk
      ? `The policy references ${ctx.brandName}.`
      : `The policy never mentions ${ctx.brandName}. TCR vetting compares the policy owner to the registered brand.`,
    evidence: null,
    fix: brandOk ? null : `Name ${ctx.brandName} as the business responsible for the policy.`,
  });

  return { checks, score: scoreChecks(checks), conflicts };
}

export function buildPrivacyClause(ctx: AuditContext): string {
  const brand = ctx.brandName;
  const contact = ctx.contactEmail ? `contact us at ${ctx.contactEmail}` : "contact us using the contact details on this website";
  const contactLine = ctx.contactEmail
    ? `Questions about this policy or our text messaging program? Contact ${brand} at ${ctx.contactEmail}.`
    : `Questions about this policy or our text messaging program? Contact ${brand} using the contact details on this website.`;
  return [
    "SMS / Text Messaging Program",
    "",
    `When you opt in to receive text messages from ${brand}, we collect your mobile phone number and a record of your consent (the date, time, and the form or keyword you used). We use this information only to send the text messages you requested, to respond to you, and to keep the consent records required by wireless carriers and applicable law.`,
    "",
    "No mobile information will be shared with third parties or affiliates for marketing or promotional purposes. Text messaging originator opt-in data and consent will not be shared with any third parties. We may share information only with service providers that help us deliver our messages (for example, our messaging platform and wireless carriers), and only to deliver those messages or where required by law.",
    "",
    `Opting out: You can opt out of text messages at any time by replying STOP to any message. We will confirm your opt-out with one final message, and you will not receive further messages from us unless you opt in again. For help, reply HELP or ${contact}.`,
    "",
    "Message frequency varies. Message and data rates may apply.",
    "",
    `Contact us: ${contactLine}`,
  ].join("\n");
}

export function analyzePrivacyPolicy(policy: PolicyInput, ctx: AuditContext): PrivacyAnalysis {
  const clause = buildPrivacyClause(ctx);
  const base = {
    source: policy.source,
    fetchStatus: policy.status,
    fetchMessage: policy.message,
    url: policy.url,
    finalUrl: policy.finalUrl,
  };

  if (!policy.text) {
    const after = evaluatePolicy(clause, ctx);
    return {
      ...base,
      status: "unverified",
      wordCount: 0,
      score: null,
      scoreAfterFix: after.score,
      checks: [],
      fixNeeded: true,
      fixClause: clause,
      conflictingSentences: [],
    };
  }

  const evaluation = evaluatePolicy(policy.text, ctx);
  const requiredOk = evaluation.checks.filter((c) => c.required).every((c) => c.status === "pass");
  const fixNeeded = !requiredOk || evaluation.conflicts.length > 0 || evaluation.checks.some((c) => c.id === "sms_program_disclosure" && c.status !== "pass");
  let cleaned = normalizeChars(policy.text);
  for (const c of evaluation.conflicts) cleaned = cleaned.replace(c, " ");
  const after = evaluatePolicy(`${cleaned}\n\n${clause}`, ctx);
  return {
    ...base,
    status: "analyzed",
    wordCount: policy.text.split(/\s+/).filter(Boolean).length,
    score: evaluation.score,
    scoreAfterFix: fixNeeded ? after.score : evaluation.score,
    checks: evaluation.checks,
    fixNeeded,
    fixClause: fixNeeded ? clause : null,
    conflictingSentences: evaluation.conflicts.map((c) => truncate(c, 300)),
  };
}

/* -------------------------------------------------------------------------- */
/* Opt-in copy analysis                                                       */
/* -------------------------------------------------------------------------- */

const RATES_RE = /\b(?:msg|message)s?\s*(?:&|and)?\s*data\s*rates?\b|\bdata rates? (?:may|might) apply\b/i;
const FREQ_RE =
  /\b(?:msg|message)s?\s*(?:freq|frequency)\b|\bfrequency varies\b|\b\d+\s*(?:msgs?|messages?|texts?)\s*(?:\/|per|a|each)\s*(?:mo|month|wk|week|day)\b|\bup to \d+\s*(?:msgs?|messages?|texts?)\b|\bmsgs?\s*\/\s*(?:mo|month|wk|week)\b|\b(?:messages?|texts?) (?:per|a|each) (?:day|week|month)\b/i;
const STOP_ANY = /\b(?:reply(?:ing)?|text(?:ing)?|send(?:ing)?|respond(?:ing)?|type)\s+(?:with\s+)?"?stop\b|\bstop\s+to\s+(?:cancel|opt|unsubscribe|end|quit)|\bstop\b[^.\n]{0,25}\b(?:opt|cancel|unsubscribe|end|quit)/i;
const HELP_ANY = /\b(?:reply(?:ing)?|text(?:ing)?|send(?:ing)?)\s+(?:with\s+)?"?help\b|\bhelp\s+for\s+help\b|\bfor\s+help\b/i;

function listMessageTypes(kinds: MessageKind[]): string {
  const promo = kinds.some((k) => k === "promotional" || k === "mixed" || k === "conversational");
  const trans = kinds.some((k) => k === "transactional" || k === "mixed");
  if (promo && trans) return "appointment reminders, service updates, and promotional offers";
  if (promo) return "promotional offers and service updates";
  if (trans) return "appointment reminders and service updates";
  return "service updates and offers";
}

export function buildOptInCopy(ctx: AuditContext, messageTypes: string): string {
  const privacy = ctx.policyUrl ? `Privacy Policy (${ctx.policyUrl})` : "Privacy Policy";
  return (
    `By checking this box or submitting this form, I agree to receive recurring automated text messages from ${ctx.brandName} (${messageTypes}) at the mobile number provided. ` +
    "Consent is not a condition of any purchase. Message frequency varies. Msg & data rates may apply. " +
    "Reply STOP to opt out at any time or HELP for help. " +
    `View our ${privacy} and Terms of Service. ` +
    "Mobile information will not be shared with third parties or affiliates for marketing or promotional purposes."
  );
}

function evaluateOptIn(rawText: string, ctx: AuditContext): { checks: ComplianceCheck[]; score: number } {
  const text = normalizeChars(rawText);
  const checks: ComplianceCheck[] = [];
  const push = (c: Omit<ComplianceCheck, "required" | "evidence"> & { required?: boolean; evidence?: string | null }) =>
    checks.push({ required: true, evidence: null, ...c });

  const brandOk = brandMentioned(text, ctx.brandName);
  push({
    id: "optin_brand",
    title: "Names the brand sending the texts",
    status: brandOk ? "pass" : "fail",
    severity: brandOk ? "info" : "critical",
    weight: 10,
    detail: brandOk ? "Brand name appears in the opt-in copy." : `The opt-in copy never names ${ctx.brandName}.`,
    fix: brandOk ? null : `Say who will text the person: "...from ${ctx.brandName}".`,
  });

  const strongConsent = /\b(?:agree|consent|authori[sz]e)\b/i.test(text) && /\b(?:receive|texts?|sms|messages?)\b/i.test(text);
  const weakConsent = /\b(?:get|receive|sign up|subscribe|opt[- ]?in|join)\b[^.\n]*\b(?:texts?|sms|text messages?|alerts?)\b/i.test(text);
  const consentStatus: CheckStatus = strongConsent ? "pass" : weakConsent ? "weak" : "fail";
  push({
    id: "optin_consent",
    title: "Explicit consent statement",
    status: consentStatus,
    severity: checkSeverity(consentStatus, "critical", "warning"),
    weight: 20,
    detail:
      consentStatus === "pass"
        ? "Copy states that the person agrees to receive text messages."
        : consentStatus === "weak"
          ? "Copy invites people to get texts but never states that they agree or consent. Reviewers want an explicit agreement."
          : "No consent language found.",
    fix: consentStatus === "pass" ? null : 'Use "By submitting this form, I agree to receive recurring automated text messages from [brand]".',
  });

  const typeOk = /\b(?:appointments?|reminders?|alerts?|notifications?|updates?|offers?|promotions?|promotional|marketing|orders?|service|support|confirmations?|customer care|news|coupons?|deals?|discounts?|quotes?|estimates?)\b/i.test(text);
  push({
    id: "optin_message_types",
    title: "Describes what kinds of messages to expect",
    status: typeOk ? "pass" : "fail",
    severity: typeOk ? "info" : "warning",
    weight: 15,
    detail: typeOk ? "Copy describes the type of messages." : "Copy does not say what the person will receive.",
    fix: typeOk ? null : "List the message types, for example appointment reminders, service updates, and promotional offers.",
  });

  const freqStrong = FREQ_RE.test(text);
  const freqStatus: CheckStatus = freqStrong ? "pass" : /\brecurring\b/i.test(text) ? "weak" : "fail";
  push({
    id: "optin_frequency",
    title: "Message frequency disclosure",
    status: freqStatus,
    severity: checkSeverity(freqStatus, "critical", "warning"),
    weight: 12,
    detail:
      freqStatus === "pass"
        ? "Message frequency is disclosed."
        : freqStatus === "weak"
          ? 'The word "recurring" appears, but no frequency statement does.'
          : "No message frequency disclosure.",
    fix: freqStatus === "pass" ? null : 'Add "Message frequency varies." or a number such as "Up to 4 msgs/month."',
  });

  const ratesOk = RATES_RE.test(text);
  push({
    id: "optin_rates",
    title: '"Msg & data rates may apply"',
    status: ratesOk ? "pass" : "fail",
    severity: ratesOk ? "info" : "critical",
    weight: 12,
    detail: ratesOk ? "Rates disclosure present." : "No message and data rates disclosure.",
    fix: ratesOk ? null : 'Add "Msg & data rates may apply."',
  });

  const stopStatus: CheckStatus = STOP_ANY.test(text) ? "pass" : /\b(?:opt[- ]?out|unsubscribe|cancel)\b/i.test(text) ? "weak" : "fail";
  push({
    id: "optin_stop",
    title: "Opt-out instruction (reply STOP)",
    status: stopStatus,
    severity: checkSeverity(stopStatus, "critical", "warning"),
    weight: 12,
    detail:
      stopStatus === "pass"
        ? "STOP opt-out instruction present."
        : stopStatus === "weak"
          ? "Opting out is mentioned but not with the STOP keyword."
          : "No opt-out instruction.",
    fix: stopStatus === "pass" ? null : 'Add "Reply STOP to opt out."',
  });

  const helpOk = HELP_ANY.test(text);
  push({
    id: "optin_help",
    title: "HELP instruction",
    status: helpOk ? "pass" : "fail",
    severity: helpOk ? "info" : "warning",
    weight: 6,
    detail: helpOk ? "HELP keyword instruction present." : "No HELP instruction.",
    fix: helpOk ? null : 'Add "Reply HELP for help."',
  });

  const hasPrivacy = /\bprivacy\b/i.test(text);
  const hasTerms = /\bterms\b|\bT&Cs?\b/i.test(text);
  const linksStatus: CheckStatus = hasPrivacy && hasTerms ? "pass" : hasPrivacy || hasTerms ? "weak" : "fail";
  push({
    id: "optin_links",
    title: "Links to Privacy Policy and Terms",
    status: linksStatus,
    severity: checkSeverity(linksStatus, "warning", "warning"),
    weight: 8,
    detail:
      linksStatus === "pass"
        ? "Both Privacy Policy and Terms are referenced."
        : linksStatus === "weak"
          ? "Only one of Privacy Policy or Terms is referenced."
          : "Neither Privacy Policy nor Terms is referenced.",
    fix: linksStatus === "pass" ? null : "Link both the Privacy Policy and the Terms of Service next to the consent checkbox.",
  });

  const condOk = /\b(?:not (?:a )?(?:required|condition)|consent is not (?:a )?condition|isn'?t (?:a )?condition|no purchase (?:is )?necessary)\b/i.test(text);
  push({
    id: "optin_not_condition",
    title: "Consent is not a condition of purchase",
    required: false,
    status: condOk ? "pass" : "fail",
    severity: condOk ? "info" : "info",
    weight: 5,
    detail: condOk ? "States consent is not a condition of purchase." : "Does not say consent is optional. Recommended by CTIA guidelines.",
    fix: condOk ? null : 'Add "Consent is not a condition of any purchase."',
  });

  const shareOk = /\b(?:will not|won'?t|never)\b[^.\n]*\b(?:shared?|sold|sell)\b[^.\n]*\b(?:third|affiliates)/i.test(text);
  push({
    id: "optin_no_sharing",
    title: "No-sharing statement for mobile information",
    required: false,
    status: shareOk ? "pass" : "fail",
    severity: "info",
    weight: 0,
    detail: shareOk ? "States mobile information is not shared." : "Recommended: repeat the no-sharing promise next to the checkbox.",
    fix: shareOk ? null : "Add: Mobile information will not be shared with third parties or affiliates for marketing or promotional purposes.",
  });

  return { checks, score: scoreChecks(checks.filter((c) => c.weight > 0)) };
}

export function analyzeOptIn(text: string | undefined, ctx: AuditContext, kinds: MessageKind[]): OptInAnalysis {
  const suggestedCopy = buildOptInCopy(ctx, listMessageTypes(kinds));
  const afterScore = evaluateOptIn(suggestedCopy, ctx).score;
  const trimmed = (text ?? "").trim();
  if (!trimmed) {
    return { status: "skipped", score: null, scoreAfterFix: afterScore, checks: [], suggestedCopy };
  }
  const ev = evaluateOptIn(trimmed, ctx);
  return { status: "analyzed", score: ev.score, scoreAfterFix: afterScore, checks: ev.checks, suggestedCopy };
}

/* -------------------------------------------------------------------------- */
/* SMS encoding                                                               */
/* -------------------------------------------------------------------------- */

const GSM_BASIC = "@£$¥èéùìòÇ\nØø\rÅåΔ_ΦΓΛΩΠΨΣΘΞÆæßÉ !\"#¤%&'()*+,-./0123456789:;<=>?¡ABCDEFGHIJKLMNOPQRSTUVWXYZÄÖÑÜ§¿abcdefghijklmnopqrstuvwxyzäöñüà";
const GSM_EXT = "^{}\\[~]|€";

export function smsStats(text: string): { characters: number; segments: number; encoding: "GSM-7" | "UCS-2" } {
  let units = 0;
  let gsm = true;
  for (const ch of text) {
    if (GSM_BASIC.includes(ch)) units += 1;
    else if (GSM_EXT.includes(ch)) units += 2;
    else {
      gsm = false;
      break;
    }
  }
  if (gsm) {
    const segments = units === 0 ? 0 : units <= 160 ? 1 : Math.ceil(units / 153);
    return { characters: units, segments, encoding: "GSM-7" };
  }
  const length = Array.from(text).reduce((a, ch) => a + (ch.codePointAt(0)! > 0xffff ? 2 : 1), 0);
  const segments = length === 0 ? 0 : length <= 70 ? 1 : Math.ceil(length / 67);
  return { characters: length, segments, encoding: "UCS-2" };
}

/* -------------------------------------------------------------------------- */
/* Message rules                                                              */
/* -------------------------------------------------------------------------- */

const PROMO_RE =
  /\b(?:sale|discounts?|deals?|offers?|promos?|promotions?|coupons?|save|savings|bogo|clearance|limited[- ]time|special offer|off|free)\b|\b\d+\s?%\s?off\b/i;
const TRANS_RE =
  /\b(?:appointment|reminder|confirm(?:ation|ed)?|scheduled?|reschedule|receipt|order|delivery|shipped|tracking|verification|verify|code|invoice|payment|booking|booked)\b/i;

export function classifyMessage(text: string): MessageKind {
  const promo = PROMO_RE.test(text);
  const trans = TRANS_RE.test(text);
  if (promo && trans) return "mixed";
  if (promo) return "promotional";
  if (trans) return "transactional";
  return "conversational";
}

const HAS_STOP_RE = /\b(?:reply|text|send|respond|txt)\s+(?:with\s+)?"?stop\b|\bstop\s*(?:2|to)\s*(?:end|cancel|opt|unsubscribe|quit)|\bstop\b[^.\n]{0,30}\b(?:opt|unsub|cancel|end|quit)/i;

const SPAM_PHRASES: { key: string; src: string; label: string; fix: string }[] = [
  {
    key: "click-here",
    src: String.raw`\b(?:click (?:here|below|the link below)|tap here)\b`,
    label: "Generic call-to-action",
    fix: 'Name the destination plainly, for example "Book your estimate:" followed by the link.',
  },
  {
    key: "urgency",
    src: String.raw`\b(?:act (?:now|fast|today)|hurry(?: up)?|don'?t miss out|last chance|final notice|limited[- ]time(?: only)?|urgent(?:ly)?|expires? (?:soon|today|tonight)|ends (?:soon|today|tonight))\b`,
    label: "Pressure or urgency phrasing",
    fix: "Remove artificial urgency. State a real date if the offer expires.",
  },
  {
    key: "prize",
    src: String.raw`\b(?:you(?:'ve| have| just) (?:won|been selected|been chosen)|winner|congratulations|cash prize|claim your (?:prize|reward|gift)|free gift)\b`,
    label: "Prize or giveaway phrasing",
    fix: "Remove prize language. It is a top carrier-filter trigger.",
  },
  {
    key: "money",
    src: String.raw`\b(?:make money|earn \$?\d+|get rich|double your|extra income|free money|cash bonus|easy money)\b`,
    label: "Get-rich or free-money phrasing",
    fix: "Remove income or free-money claims.",
  },
  {
    key: "guarantee",
    src: String.raw`\b(?:100% (?:free|guaranteed|satisfaction)|guaranteed|risk[- ]free|no obligation|no strings attached)\b`,
    label: "Guarantee or no-risk claim",
    fix: "Drop absolute guarantees. State the actual terms instead.",
  },
  {
    key: "spam-meta",
    src: String.raw`\b(?:this is not (?:spam|a scam)|dear (?:customer|friend|sir|madam)|as seen on|once in a lifetime|exclusive deal)\b`,
    label: "Classic spam phrasing",
    fix: "Address the person by name and describe the offer in plain words.",
  },
];

const PROHIBITED_TERMS: { key: string; label: string; re: RegExp; severity: Severity }[] = [
  { key: "cannabis", label: "Cannabis (SHAFT-C)", re: /\b(?:cannabis|marijuana|weed|thc|cbd|dispensary|edibles?|420)\b/i, severity: "critical" },
  { key: "tobacco", label: "Tobacco / vape (SHAFT-C)", re: /\b(?:tobacco|cigarettes?|cigars?|vap(?:e|es|ing)|e-?cigs?|nicotine|hookah)\b/i, severity: "critical" },
  { key: "firearms", label: "Firearms (SHAFT-C)", re: /\b(?:firearms?|guns?|ammo|ammunition|rifles?|pistols?|handguns?|ar-?15|shotguns?)\b/i, severity: "critical" },
  { key: "sex", label: "Sex / adult (SHAFT-C)", re: /\b(?:porn\w*|xxx|escorts?|nudes?|erotic|sexy|hookups?|onlyfans|adult (?:content|entertainment|toys?)|sex)\b/i, severity: "critical" },
  { key: "hate", label: "Hate (SHAFT-C)", re: /\b(?:nazi|white power|kkk|hate speech)\b/i, severity: "critical" },
  { key: "payday", label: "Payday / title lending", re: /\b(?:payday loans?|cash advance|title loans?)\b/i, severity: "critical" },
  { key: "alcohol", label: "Alcohol (SHAFT-C, age-gating required)", re: /\b(?:alcohol|beer|wine|vodka|whiskey|whisky|liquor|bourbon|tequila|cocktails?)\b/i, severity: "warning" },
  { key: "gambling", label: "Gambling", re: /\b(?:casino|gambl\w*|sportsbook|betting|lottery|sweepstakes|poker|slots)\b/i, severity: "warning" },
  { key: "crypto", label: "Crypto / speculative investing", re: /\b(?:bitcoin|crypto\w*|forex|nft|penny stocks?|binary options?|investment opportunit\w+)\b/i, severity: "warning" },
  { key: "lending", label: "High-risk lending / debt", re: /\b(?:loans?|no credit check|guaranteed approval|pre-?approved|debt (?:relief|consolidation|settlement)|credit repair|bad credit)\b/i, severity: "warning" },
  { key: "income", label: "Work-from-home / income schemes", re: /\b(?:work from home|passive income|mlm|multi-level|side hustle)\b/i, severity: "warning" },
  { key: "health", label: "Health claims / controlled substances", re: /\b(?:weight loss|lose weight|diet pills?|miracle cure|viagra|cialis|opioids?|oxycodone|adderall)\b/i, severity: "warning" },
];

const COLD_PATTERNS: { key: string; re: RegExp; label: string }[] = [
  { key: "persona-opener", re: /^\s*(?:[Hh]ey|[Hh]i|[Hh]ello)\b[^.!?\n]{0,40}?[,!.]?\s+(?:[Ii]t'?s|[Tt]his is)\s+[A-Z][a-z]+\b(?!\s+(?:from|with|at|of)\b)/, label: 'Personal-style cold opener ("Hey, it\'s Mike")' },
  { key: "i-saw-your", re: /\bI (?:saw|noticed|came across|found) (?:your|you)\b/i, label: 'Scraped-lead phrasing ("I saw your ...")' },
  { key: "qualifier", re: /\b(?:quick question|do you have a (?:minute|sec|second)|got a minute|are you (?:still )?(?:the )?(?:owner|decision[- ]?maker)|is this (?:still )?(?:your|the right) (?:number|person))\b/i, label: "Cold-qualifier question" },
  { key: "reaching-out", re: /\b(?:reaching out|following up|circling back|touching base)\b/i, label: "Cold-outreach filler" },
  { key: "interest-check", re: /\b(?:did you get my|have you seen my|wanted to (?:see|check) if you'?re (?:still )?interested)\b/i, label: "Interest-check bait" },
];

const KEEP_CAPS = new Set(["STOP", "HELP", "YES", "SMS", "MMS", "USA", "LLC", "INC", "HVAC", "CANCEL", "START", "END", "QUIT", "UNSUBSCRIBE", "UNSTOP"]);
const EMOJI_G = /[\p{Extended_Pictographic}\uFE0F\u200D]/gu;

interface ProtectedText {
  text: string;
  restore: (s: string) => string;
}

function protect(input: string): ProtectedText {
  const store: string[] = [];
  const stash = (m: string): string => {
    store.push(m);
    return `\uE000${store.length - 1}\uE001`;
  };
  const s = input.replace(/\{\{[^}]*\}\}/g, stash);
  const urls = extractUrls(s);
  let out = "";
  let last = 0;
  for (const u of urls) {
    out += s.slice(last, u.index) + stash(s.slice(u.index, u.index + u.raw.length));
    last = u.index + u.raw.length;
  }
  out += s.slice(last);
  return {
    text: out,
    restore: (x: string) => x.replace(/\uE000(\d+)\uE001/g, (_m, i: string) => store[Number(i)] ?? ""),
  };
}

function detectIssues(text: string, ctx: AuditContext): { issues: MessageIssue[]; kind: MessageKind } {
  const kind = classifyMessage(text);
  const strict = kind !== "transactional";
  const issues: MessageIssue[] = [];
  const seen = new Set<string>();

  const add = (
    id: string,
    channel: "carrier" | "imessage",
    severity: Severity,
    line: number,
    excerpt: string | null,
    message: string,
    fix: string,
    imessageImpact: number,
  ) => {
    if (seen.has(id)) return;
    seen.add(id);
    issues.push({ id, channel, severity, line, excerpt, message, fix, autoFixed: false, imessageImpact });
  };

  /* Links */
  const urls = extractUrls(text);
  for (const u of urls) {
    if (isShortener(u.host)) {
      add(
        `shortener:${u.host}`,
        "carrier",
        "critical",
        lineOf(text, u.index),
        u.raw,
        `Public URL shortener (${u.host}). Carriers filter these instantly because they hide the destination.`,
        ctx.domain
          ? `Replace it with a full link on your own domain, for example https://${ctx.domain}/your-landing-page.`
          : "Replace it with a full link on your own branded domain.",
        30,
      );
    } else if (ctx.domain && !hostMatchesDomain(u.host, ctx.domain)) {
      add(
        `link-domain:${u.host}`,
        "carrier",
        "info",
        lineOf(text, u.index),
        u.raw,
        `Link goes to ${u.host}, which differs from the brand domain (${ctx.domain}).`,
        `Prefer a link on ${ctx.domain}. If you use a third-party scheduler, make sure the page shows your brand name.`,
        0,
      );
    }
  }
  if (urls.length > 1) {
    add("multi-links", "carrier", "warning", lineOf(text, urls[1].index), urls[1].raw, `${urls.length} links in one message. Multiple links raise filtering risk.`, "Keep a single link per message.", 12);
  }
  if (urls.length >= 1) {
    add(
      "imsg:link-first-contact",
      "imessage",
      "info",
      lineOf(text, urls[0].index),
      urls[0].raw,
      "iMessage filters are stricter on links sent to people who have not replied yet.",
      "Send the link after the contact replies or has clearly opted in.",
      12,
    );
  }

  /* Brand identifier */
  if (!brandMentioned(text, ctx.brandName)) {
    add("brand-missing", "carrier", "critical", 1, null, `Message never identifies the sender (${ctx.brandName}).`, `Start the message with the brand name, for example "${ctx.brandName}: ...".`, 10);
  }

  /* Compliance footer pieces */
  if (!HAS_STOP_RE.test(text)) {
    add(
      "stop-missing",
      "carrier",
      strict ? "critical" : "warning",
      1,
      null,
      'Missing opt-out language ("Reply STOP to opt out").',
      'Add "Reply STOP to opt out."',
      6,
    );
  }
  if (!RATES_RE.test(text)) {
    add("rates-missing", "carrier", strict ? "warning" : "info", 1, null, 'Missing "Msg & data rates may apply".', 'Add "Msg & data rates may apply."', 0);
  }
  if (!FREQ_RE.test(text)) {
    add("frequency-missing", "carrier", strict ? "warning" : "info", 1, null, "Missing message frequency disclosure.", 'Add "Msg freq varies."', 0);
  }

  /* Spam phrasing */
  for (const sp of SPAM_PHRASES) {
    const re = new RegExp(sp.src, "gi");
    let m: RegExpExecArray | null;
    while ((m = re.exec(text)) !== null) {
      add(`spam:${sp.key}:${m[0].toLowerCase()}`, "carrier", "warning", lineOf(text, m.index), m[0], `${sp.label}: "${m[0]}".`, sp.fix, 10);
    }
  }

  /* SHAFT-C and high-risk categories */
  for (const t of PROHIBITED_TERMS) {
    const m = t.re.exec(text);
    if (m) {
      add(
        `shaft:${t.key}`,
        "carrier",
        t.severity,
        lineOf(text, m.index),
        m[0],
        `${t.label} term "${m[0]}". Carrier filters match keywords regardless of context.`,
        t.severity === "critical"
          ? "Remove the term. If the business is genuinely in this category, it needs a specialised registration with age-gating and manual vetting."
          : "Remove or rephrase it. If it is core to the business, expect manual vetting and make sure the campaign use case is registered accurately.",
        t.severity === "critical" ? 25 : 10,
      );
    }
  }

  /* Style signals */
  const prot = protect(text);
  const plain = prot.text;
  const capsRe = /\b[A-Z][A-Z0-9']{2,}\b/g;
  const caps: string[] = [];
  let cm: RegExpExecArray | null;
  let firstCapsIdx = 0;
  while ((cm = capsRe.exec(plain)) !== null) {
    if (!KEEP_CAPS.has(cm[0]) && !words(ctx.brandName).includes(cm[0].toLowerCase())) {
      if (caps.length === 0) firstCapsIdx = cm.index;
      caps.push(cm[0]);
    }
  }
  if (caps.length >= 3) {
    add("all-caps", "carrier", "warning", lineOf(plain, firstCapsIdx), caps.slice(0, 5).join(" "), `${caps.length} ALL-CAPS words read as shouting and are a spam signal.`, "Use sentence case.", 12);
  } else if (caps.length === 2) {
    add("all-caps", "carrier", "info", lineOf(plain, firstCapsIdx), caps.join(" "), "Two ALL-CAPS words. Fine in moderation.", "Use sentence case.", 5);
  }

  const bangs = (text.match(/!/g) ?? []).length;
  if (bangs >= 3 || /!{2,}/.test(text)) {
    add("exclamations", "carrier", "warning", lineOf(text, text.indexOf("!")), "!".repeat(Math.min(bangs, 3)), `${bangs} exclamation marks read as hype.`, "Use at most one exclamation mark.", 8);
  }

  const emojiCount = (text.match(EMOJI_G) ?? []).filter((c) => c !== "\uFE0F" && c !== "\u200D").length;
  if (emojiCount >= 3) {
    add("emoji-overload", "carrier", "warning", 1, null, `${emojiCount} emoji in one message.`, "Remove emoji from compliance samples.", 6);
  }

  const stats = smsStats(text);
  if (stats.encoding === "UCS-2") {
    add("ucs2", "carrier", "info", 1, null, "Non-GSM characters (emoji or smart quotes) switch the message to UCS-2: 70 characters per segment instead of 160.", "Use plain ASCII punctuation and no emoji.", 0);
  }
  if (stats.segments >= 3) {
    add("long-message", "carrier", "warning", 1, null, `Message is ${stats.segments} segments long. Long messages cost more and are filtered more often.`, "Aim for 2 segments or fewer.", 0);
  }

  /* iMessage cold-spam patterns */
  for (const cp of COLD_PATTERNS) {
    const m = cp.re.exec(text);
    if (m) {
      add(`imsg:cold:${cp.key}`, "imessage", "warning", lineOf(text, m.index), truncate(m[0], 60), `${cp.label}. iMessage filters flag templated cold outreach.`, "Open with your business name and the reason the person is hearing from you, and only message people who opted in.", 14);
    }
  }

  return { issues, kind };
}

function carrierScore(issues: MessageIssue[]): { score: number; criticals: number } {
  let score = 100;
  let criticals = 0;
  for (const i of issues) {
    if (i.channel !== "carrier") continue;
    if (i.severity === "critical") {
      score -= 22;
      criticals += 1;
    } else if (i.severity === "warning") score -= 9;
    else score -= 2;
  }
  score = clamp(score, 0, 100);
  if (criticals > 0) score = Math.min(score, 59);
  return { score, criticals };
}

function imessageRisk(issues: MessageIssue[]): ImessageRisk {
  const caps: Record<string, number> = { spam: 30, "imsg:cold": 42 };
  const buckets = new Map<string, number>();
  for (const i of issues) {
    if (i.imessageImpact <= 0) continue;
    const bucket = i.id.startsWith("spam:") ? "spam" : i.id.startsWith("imsg:cold") ? "imsg:cold" : i.id;
    buckets.set(bucket, (buckets.get(bucket) ?? 0) + i.imessageImpact);
  }
  let total = 0;
  buckets.forEach((v, k) => {
    total += Math.min(v, caps[k] ?? 100);
  });
  const score = clamp(total, 0, 100);
  const level: RiskLevel = score < 25 ? "low" : score < 50 ? "medium" : "high";
  const reasons = issues
    .filter((i) => i.imessageImpact > 0)
    .sort((a, b) => b.imessageImpact - a.imessageImpact)
    .slice(0, 5)
    .map((i) => i.message);
  return { score, level, reasons };
}

/* -------------------------------------------------------------------------- */
/* Rewrite engine                                                             */
/* -------------------------------------------------------------------------- */

function fixLinks(text: string, ctx: AuditContext): string {
  const urls = extractUrls(text);
  if (urls.length === 0) return text;
  const firstNonShort = urls.findIndex((u) => !isShortener(u.host));
  let keep = -1;
  let replacement: string | null = null;
  if (firstNonShort !== -1) keep = firstNonShort;
  else if (ctx.domain) {
    keep = 0;
    replacement = `https://${ctx.domain}`;
  }
  let out = "";
  let last = 0;
  urls.forEach((u, i) => {
    out += text.slice(last, u.index);
    if (i === keep) out += replacement ?? text.slice(u.index, u.index + u.raw.length);
    last = u.index + u.raw.length;
  });
  return out + text.slice(last);
}

function normalizeOpener(text: string, ctx: AuditContext): string {
  const re = /^(?:[Hh]ey|[Hh]i|[Hh]ello)(\s+[^,!]{1,40})?[,!.]?\s+(?:[Ii]t'?s|[Tt]his is)\s+([A-Z][a-z]{1,15})((?:\s+(?:from|with|at)\s+[^.!?]{1,50})?)[.!,]?\s*/;
  return text.replace(re, (_m, who: string | undefined, name: string, rest: string) => {
    const greeting = `Hi${who ?? ""},`;
    return rest ? `${greeting} this is ${name}${rest}. ` : `${greeting} this is ${name} from ${ctx.brandName}. `;
  });
}

export function rewriteMessage(original: string, ctx: AuditContext): string {
  let t = normalizeChars(original).trim();
  const kind = classifyMessage(t);
  const strict = kind !== "transactional";

  t = fixLinks(t, ctx);
  t = normalizeOpener(t, ctx);

  const prot = protect(t);
  let s = prot.text;

  s = s.replace(/\b(?:click (?:here|below|the link below)|tap here)\b\s*:?/gi, "Details:");
  s = s.replace(
    /\b(?:act (?:now|fast|today)|hurry(?: up)?|don'?t miss out|last chance|final notice|limited[- ]time(?: only)?(?: offer)?|urgent(?:ly)?|expires? (?:soon|today|tonight)|ends (?:soon|today|tonight))\b[\s,;:!.\-]*/gi,
    " ",
  );
  s = s.replace(/\b100%\s+(?:free|guaranteed|satisfaction)\b/gi, " ");
  s = s.replace(/\b(?:fully\s+)?guaranteed\b|\brisk[- ]free\b|\bno obligation\b/gi, " ");
  s = s.replace(EMOJI_G, " ");

  const keep = new Set(KEEP_CAPS);
  words(ctx.brandName).forEach((w) => keep.add(w.toUpperCase()));
  let lowered = false;
  s = s.replace(/\b[A-Z][A-Z0-9']{2,}\b/g, (w) => {
    if (keep.has(w)) return w;
    lowered = true;
    return w.toLowerCase();
  });
  s = s.trim();
  if (lowered) {
    s = s.replace(/(^|[.!?]\s+|\n\s*)([a-z])/g, (_m, p: string, c: string) => p + c.toUpperCase());
  }

  s = s.replace(/!{2,}/g, "!").replace(/\?{2,}/g, "?").replace(/\.{2,}/g, ".");
  let bangSeen = 0;
  s = s.replace(/!/g, () => {
    bangSeen += 1;
    return bangSeen === 1 ? "!" : ".";
  });

  s = s.replace(/[ \t]{2,}/g, " ");
  s = s.replace(/\s+([.,!?;:])/g, "$1");
  s = s.replace(/([.,;:])\s*([.,;:])+/g, "$1");
  s = s.replace(/\b(here|at|via|on)\s+(?:or|and)\s+(?=(?:here|at|via|on)\b)/gi, "");
  s = s.replace(/\s*\b(?:or|and)\b\s*(?:here|at|via|on)?\s*[:,]?\s*$/i, "");
  s = s.replace(/[\s,;:-]+$/, "");
  s = s.replace(/^[\s,;:.-]+/, "");
  s = s.replace(/\s{2,}/g, " ").trim();
  if (/[A-Za-z0-9)]$/.test(s)) s += ".";

  let body = prot.restore(s).replace(/\s{2,}/g, " ").trim();

  if (!brandMentioned(body, ctx.brandName)) body = `${ctx.brandName}: ${body}`;

  const parts: string[] = [];
  if (strict && !FREQ_RE.test(body)) parts.push("Msg freq varies.");
  if (strict && !RATES_RE.test(body)) parts.push("Msg & data rates may apply.");
  if (!HAS_STOP_RE.test(body)) parts.push(strict ? "Reply STOP to opt out, HELP for help." : "Reply STOP to opt out.");
  if (parts.length > 0) body = `${body} ${parts.join(" ")}`;

  return body.replace(/[ \t]{2,}/g, " ").trim();
}

/* -------------------------------------------------------------------------- */
/* Per-message analysis                                                       */
/* -------------------------------------------------------------------------- */

interface Evaluated {
  kind: MessageKind;
  issues: MessageIssue[];
  score: number;
  verdict: Verdict;
  criticals: number;
  imessage: ImessageRisk;
  stats: ReturnType<typeof smsStats>;
}

function evaluateText(text: string, ctx: AuditContext): Evaluated {
  const { issues, kind } = detectIssues(text, ctx);
  const { score, criticals } = carrierScore(issues);
  return {
    kind,
    issues,
    score,
    verdict: verdictFromScore(score),
    criticals,
    imessage: imessageRisk(issues),
    stats: smsStats(text),
  };
}

export function analyzeMessage(original: string, index: number, ctx: AuditContext, llmCandidate: string | null): MessageAnalysis {
  const base = evaluateText(original, ctx);

  const ruleText = rewriteMessage(original, ctx);
  const ruleEval = evaluateText(ruleText, ctx);

  let chosenText = ruleText;
  let chosenEval = ruleEval;
  let source: "rules" | "llm" = "rules";

  if (llmCandidate && llmCandidate.trim().length > 0) {
    const candText = normalizeChars(llmCandidate).trim();
    const candEval = evaluateText(candText, ctx);
    if (candEval.criticals === 0 && candEval.score >= ruleEval.score) {
      chosenText = candText;
      chosenEval = candEval;
      source = "llm";
    }
  }

  const remainingIds = new Set(chosenEval.issues.map((i) => i.id));
  const issues = base.issues.map((i) => ({ ...i, autoFixed: !remainingIds.has(i.id) }));

  return {
    index,
    original,
    kind: base.kind,
    score: base.score,
    verdict: base.verdict,
    characters: base.stats.characters,
    segments: base.stats.segments,
    encoding: base.stats.encoding,
    issues,
    imessage: base.imessage,
    rewritten: {
      text: chosenText,
      source,
      score: chosenEval.score,
      verdict: chosenEval.verdict,
      segments: chosenEval.stats.segments,
      encoding: chosenEval.stats.encoding,
      imessage: chosenEval.imessage,
      remainingIssues: chosenEval.issues,
    },
  };
}

/* -------------------------------------------------------------------------- */
/* Orchestration                                                              */
/* -------------------------------------------------------------------------- */

function combineScores(privacy: number | null, optIn: number | null, messages: number[], criticals: number): number {
  const msgAvg = messages.reduce((a, b) => a + b, 0) / messages.length;
  const msgMin = Math.min(...messages);
  const msgScore = msgAvg * 0.6 + msgMin * 0.4;
  let weighted = msgScore * 40;
  let total = 40;
  if (privacy !== null) {
    weighted += privacy * 35;
    total += 35;
  }
  if (optIn !== null) {
    weighted += optIn * 25;
    total += 25;
  }
  let score = Math.round(weighted / total);
  if (criticals > 0) score = Math.min(score, 59);
  return clamp(score, 0, 100);
}

function inferUseCase(kinds: MessageKind[]): string {
  const promo = kinds.some((k) => k === "promotional" || k === "mixed");
  const trans = kinds.some((k) => k === "transactional" || k === "mixed");
  if (promo && trans) return "MIXED";
  if (promo) return "MARKETING";
  if (trans) return "CUSTOMER_CARE";
  return "MIXED";
}

function describeCampaign(ctx: AuditContext, kinds: MessageKind[]): string {
  const types = listMessageTypes(kinds);
  return (
    `${ctx.brandName} sends ${types} by text message to customers and leads who explicitly opt in by providing their mobile number and agreeing to the consent language in the message flow. ` +
    "Every message identifies the brand, and recipients can reply STOP at any time to opt out or HELP for help. Mobile information is not shared with third parties or affiliates for marketing."
  );
}

function imessageRecommendation(level: RiskLevel): string {
  if (level === "high")
    return "Do not send these as first-contact iMessages. Remove links and scripted outreach phrasing, and only message contacts who have opted in or replied.";
  if (level === "medium")
    return "Send the link-free version first and add the link after the contact replies. Keep the brand name in the opening line.";
  return "Low iMessage spam risk. Keep the brand name up front and keep sending only to opted-in contacts.";
}

export function runAudit(input: AuditInput, policy: PolicyInput, llmRewrites: (string | null)[] | null = null): AuditReport {
  const ctx = buildContext(input, policy);
  const generatedAt = new Date().toISOString();

  const rawMessages = input.sampleMessages.map((m) => m.trim()).filter((m) => m.length > 0);
  const messages = rawMessages.map((m, i) => analyzeMessage(m, i, ctx, llmRewrites ? llmRewrites[i] ?? null : null));
  const kinds = messages.map((m) => m.kind);

  const privacy = analyzePrivacyPolicy(policy, ctx);
  const optIn = analyzeOptIn(input.optInText, ctx, kinds);

  /* Blockers and warnings from the original submission */
  const blockers: BlockerItem[] = [];
  for (const c of privacy.checks) {
    if (c.status !== "pass" && c.severity !== "info") {
      blockers.push({ area: "privacy_policy", messageIndex: null, code: c.id, severity: c.severity, detail: c.detail, fix: c.fix ?? "" });
    }
  }
  for (const c of optIn.checks) {
    if (c.status !== "pass" && c.severity !== "info") {
      blockers.push({ area: "opt_in", messageIndex: null, code: c.id, severity: c.severity, detail: c.detail, fix: c.fix ?? "" });
    }
  }
  for (const m of messages) {
    for (const i of m.issues) {
      if (i.channel === "carrier" && i.severity !== "info") {
        blockers.push({ area: "sample_message", messageIndex: m.index, code: i.id, severity: i.severity, detail: i.message, fix: i.fix });
      }
    }
  }
  const criticalCount = blockers.filter((b) => b.severity === "critical").length;
  const warningCount = blockers.filter((b) => b.severity === "warning").length;

  const msgScores = messages.map((m) => m.score);
  const score = combineScores(privacy.score, optIn.score, msgScores, criticalCount);
  const verdict = verdictFromScore(score);

  /* Projected readiness after all auto-fixes are applied */
  const afterMsgEvals = messages.map((m) => m.rewritten);
  const afterCriticals = afterMsgEvals.reduce(
    (a, m) => a + m.remainingIssues.filter((i) => i.channel === "carrier" && i.severity === "critical").length,
    0,
  );
  const projectedScore = combineScores(
    privacy.scoreAfterFix,
    optIn.scoreAfterFix,
    afterMsgEvals.map((m) => m.score),
    afterCriticals,
  );
  const projectedVerdict = verdictFromScore(projectedScore);

  const origRisk = Math.max(...messages.map((m) => m.imessage.score));
  const afterRisk = Math.max(...messages.map((m) => m.rewritten.imessage.score));
  const level = (n: number): RiskLevel => (n < 25 ? "low" : n < 50 ? "medium" : "high");

  const optInRequiredOk = optIn.checks.filter((c) => c.required).every((c) => c.status === "pass");
  const messageFlow = optIn.status === "analyzed" && optInRequiredOk ? (input.optInText ?? "").trim() : optIn.suggestedCopy;

  const incomplete = privacy.status === "unverified" || optIn.status === "skipped";

  const decision: OnboardingPayload["decision"] =
    verdict === "PASS" ? "approve" : projectedVerdict === "PASS" ? "apply_autofixes" : "manual_review";

  const onboarding: OnboardingPayload = {
    event: "ready.preflight.completed",
    version: "1.0",
    generatedAt,
    brand: { name: ctx.brandName, domain: ctx.domain, privacyPolicyUrl: ctx.policyUrl },
    decision,
    readyToSubmit: verdict === "PASS",
    verdict,
    readinessScore: score,
    projectedScoreAfterAutofix: projectedScore,
    blockers,
    tcrSubmission: {
      useCase: inferUseCase(kinds),
      campaignDescription: describeCampaign(ctx, kinds),
      messageFlow,
      privacyPolicyUrl: ctx.policyUrl,
      privacyPolicyClause: privacy.fixClause,
      sampleMessages: messages.map((m) => m.rewritten.text),
    },
    imessage: {
      originalRisk: { level: level(origRisk), score: origRisk },
      afterAutofixRisk: { level: level(afterRisk), score: afterRisk },
      recommendation: imessageRecommendation(level(afterRisk)),
    },
  };

  return {
    ok: true,
    brandName: ctx.brandName,
    generatedAt,
    overall: {
      score,
      verdict,
      label: verdictLabel(verdict),
      blockers: criticalCount,
      warnings: warningCount,
      incomplete,
      projected: { score: projectedScore, verdict: projectedVerdict },
      breakdown: {
        privacyPolicy: privacy.score,
        optIn: optIn.score,
        messages: Math.round(msgScores.reduce((a, b) => a + b, 0) / msgScores.length),
        imessageRisk: origRisk,
      },
    },
    privacyPolicy: privacy,
    optIn,
    messages,
    onboarding,
    llm: { enabled: false, provider: null, model: null, used: false, rewritesAccepted: 0, error: null },
  };
}
