# ready-preflight

**Live demo: https://ready-preflight.vercel.app/**

Click **Load sample failing GHL agency**, then **Run preflight audit**.
A2P 10DLC and iMessage preflight audit for [Ready](https://tryready.com), the white-label SMS & iMessage API platform for GoHighLevel agencies and SaaS companies.

## The problem it solves

Carrier registration is the number one onboarding bottleneck for SMS and iMessage API platforms. Every new sub-account has to pass TCR (The Campaign Registry) and carrier review before it can send, and most first submissions are rejected for the same handful of reasons:

- The privacy policy does not say that SMS opt-in data and phone numbers are **not shared or sold to third parties or affiliates** for marketing. This is the most common rejection reason.
- No clear text opt-out instructions (`Reply STOP`) and no contact information in the policy.
- Opt-in copy with no consent statement, message frequency, `Msg & data rates may apply`, STOP/HELP, or links to the privacy policy and terms.
- Sample messages with public URL shorteners (`bit.ly`, `tinyurl`), no brand name, no opt-out language, SHAFT-C or high-risk wording, and spammy ALL-CAPS urgency.
- iMessage cold-spam patterns: scripted "Hey, it's Mike" openers, scraped-lead phrasing, link-first outreach.

Each rejection costs the customer days and costs Ready a support ticket. **Ready Preflight audits the submission before it reaches TCR**, returns a readiness score, and hands back copy-paste fixes for every blocker.

## What you get

- **Privacy policy audit** (`privacyPolicyUrl`): fetches the live page, strips it to readable text, and checks the no-sharing statement, STOP opt-out instructions, contact information, SMS section and brand identity. If the site blocks scraping, paste the text instead (`privacyPolicyText`). It generates the exact compliant clause and flags the contradicting sentences to remove.
- **Opt-in copy audit**: consent, message types, frequency, rates, STOP/HELP, privacy and terms links. Returns compliant replacement copy.
- **Sample message analyzer**: deterministic rules for shorteners, brand identifier, frequency, rates, STOP, SHAFT-C and high-risk terms, spam phrasing, ALL-CAPS, punctuation, emoji and encoding, segment count, plus iMessage cold-outreach patterns. Each message gets a 0 to 100 score, line-by-line fixes, an iMessage risk level, and a rewritten compliant version.
- **Verdicts**: 85 and above is *Pass*, 60 to 84 is *Needs fix*, below 60 is *High rejection risk*. Any blocker caps the score at 59.
- **Sub-account onboarding JSON**: a ready-to-use `onboarding` object (decision, blockers, TCR submission fields, rewritten samples) for the sub-account creation webhook.
- **Works without any API key.** Optionally set `GROQ_API_KEY` or `OPENAI_API_KEY`; the LLM proposes rewrites, and every rewrite is re-scored by the rule engine and only used if it scores at least as well as the deterministic rewrite and has no blockers.

## Run it

```bash
npm install
npm run build
npm run start      # or: npm run dev
```

Open http://localhost:3000 and click **Load sample failing GHL agency**.

Optional environment variables (see `.env.example`):

| Variable | Purpose |
| --- | --- |
| `GROQ_API_KEY` | Enables LLM rewrite enhancement via Groq (`GROQ_MODEL`, default `llama-3.3-70b-versatile`) |
| `OPENAI_API_KEY` | Enables LLM rewrite enhancement via OpenAI (`OPENAI_MODEL`, default `gpt-4o-mini`) |

## Deploy to Vercel

Push the folder to a Git repository and import it in Vercel. No configuration is required; the framework is detected automatically. Add the optional environment variables in the project settings if you want LLM rewrites.

## API

`POST /api/audit` with `content-type: application/json`:

```json
{
  "brandName": "Apex Roofing & Solar",
  "privacyPolicyUrl": "https://apexroofingsolar.com/privacy-policy",
  "privacyPolicyText": "(optional) pasted policy text, used instead of fetching",
  "optInText": "Enter your number to get texts about our roofing deals!",
  "sampleMessages": ["HUGE SALE!!! 50% OFF now: bit.ly/3Xk9Roof"],
  "contactEmail": "(optional) used in generated clauses"
}
```

| Field | Required | Notes |
| --- | --- | --- |
| `brandName` | yes | 2 to 120 characters |
| `sampleMessages` | yes | 1 to 10 strings, up to 1,600 characters each |
| `privacyPolicyUrl` | no | http(s) only. Private and local addresses are refused |
| `privacyPolicyText` | no | Paste fallback. When 40 or more characters are present it is used instead of fetching |
| `optInText` | no | Skipped from scoring when empty; compliant copy is still returned |
| `contactEmail` | no | Defaults to an email found in the policy, then `privacy@<domain>` |

Response (abridged):

```json
{
  "ok": true,
  "overall": { "score": 21, "verdict": "HIGH_REJECTION_RISK", "blockers": 12, "projected": { "score": 99, "verdict": "PASS" } },
  "privacyPolicy": { "status": "analyzed", "checks": [], "fixClause": "SMS / Text Messaging Program ...", "conflictingSentences": [] },
  "optIn": { "checks": [], "suggestedCopy": "By checking this box ..." },
  "messages": [{ "score": 0, "issues": [], "imessage": { "score": 100, "level": "high" }, "rewritten": { "text": "Apex Roofing & Solar: ...", "score": 100 } }],
  "onboarding": { "event": "ready.preflight.completed", "decision": "apply_autofixes" },
  "llm": { "enabled": false, "used": false }
}
```

Errors return `{ "ok": false, "errors": [...] }` with status 400 (validation), 429 (rate limit: 30 requests per minute per IP) or 500. CORS is open, so the endpoint can be called from a browser or server.

If the policy URL cannot be read (blocked, timeout, PDF, JavaScript-rendered), the response still succeeds with `privacyPolicy.status: "unverified"`, a `fetchMessage` explaining why, and the full compliant clause, so the caller can prompt for pasted text.

## Embedding in Ready's sub-account creation flow

Call the endpoint when a customer submits their brand details, before registering with TCR:

```ts
const res = await fetch("https://YOUR-DEPLOYMENT.vercel.app/api/audit", {
  method: "POST",
  headers: { "content-type": "application/json" },
  body: JSON.stringify({
    brandName: subAccount.brandName,
    privacyPolicyUrl: subAccount.privacyPolicyUrl,
    optInText: subAccount.optInText,
    sampleMessages: subAccount.sampleMessages,
  }),
});
const report = await res.json();

switch (report.onboarding.decision) {
  case "approve":
    await submitToTcr(report.onboarding.tcrSubmission);
    break;
  case "apply_autofixes":
    // Show customer the fixClause, suggestedCopy and rewritten samples,
    // then submit the rewritten samples in report.onboarding.tcrSubmission.
    break;
  case "manual_review":
    // Remaining blockers need a human edit (for example a prohibited category).
    break;
}
```

Useful fields for the webhook payload:

- `onboarding.readyToSubmit`: `true` only when the original submission already passes.
- `onboarding.blockers[]`: `{ area, messageIndex, code, severity, detail, fix }` for every blocker and warning.
- `onboarding.tcrSubmission`: `useCase`, `campaignDescription`, `messageFlow`, `sampleMessages` (rewritten), `privacyPolicyClause`.
- `onboarding.imessage`: iMessage spam risk before and after auto-fixes, with a sending recommendation.

## Project layout

```
src/lib/complianceEngine.ts   deterministic TCR/10DLC + iMessage rule engine, HTML text extractor
src/lib/fetchPolicy.ts        policy fetcher (public hosts only, redirect-safe, 8s timeout, 2 MB cap)
src/lib/llm.ts                optional Groq / OpenAI rewrite step
src/lib/preset.ts             the "sample failing GHL agency" preset
src/app/api/audit/route.ts    POST /api/audit
src/app/page.tsx              developer UI
```
