import { lookup } from "node:dns/promises";
import net from "node:net";
import { htmlToText } from "@/lib/complianceEngine";

export type FetchStatus = "fetched" | "blocked" | "unreachable" | "invalid_url" | "not_html";

export interface PolicyFetchResult {
  status: FetchStatus;
  finalUrl: string | null;
  httpStatus: number | null;
  text: string | null;
  message: string;
}

const MAX_BYTES = 2_000_000;
const TIMEOUT_MS = 8_000;
const MAX_REDIRECTS = 5;
const BROWSER_UA =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36 ReadyPreflight/1.0";

export function normalizeUrl(input: string): string | null {
  const trimmed = input.trim();
  if (!trimmed) return null;
  try {
    const u = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`);
    if (u.protocol !== "http:" && u.protocol !== "https:") return null;
    if (!u.hostname.includes(".") && !net.isIP(u.hostname.replace(/^\[|\]$/g, ""))) return null;
    return u.toString();
  } catch {
    return null;
  }
}

function ipv4IsPrivate(ip: string): boolean {
  const p = ip.split(".").map((n) => parseInt(n, 10));
  if (p.length !== 4 || p.some((n) => Number.isNaN(n))) return true;
  const [a, b] = p;
  if (a === 0 || a === 10 || a === 127) return true;
  if (a === 169 && b === 254) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  if (a === 192 && b === 0) return true;
  if (a === 100 && b >= 64 && b <= 127) return true;
  if (a === 198 && (b === 18 || b === 19)) return true;
  if (a >= 224) return true;
  return false;
}

function ipv6IsPrivate(ip: string): boolean {
  const lower = ip.toLowerCase();
  if (lower === "::" || lower === "::1") return true;
  if (lower.startsWith("::ffff:")) {
    const rest = lower.slice(7);
    if (rest.includes(".")) return ipv4IsPrivate(rest);
    const hextets = rest.split(":");
    if (hextets.length === 2) {
      const hi = parseInt(hextets[0], 16);
      const lo = parseInt(hextets[1], 16);
      if (Number.isNaN(hi) || Number.isNaN(lo)) return true;
      return ipv4IsPrivate(`${hi >> 8}.${hi & 255}.${lo >> 8}.${lo & 255}`);
    }
    return true;
  }
  if (/^f[cd]/.test(lower)) return true;
  if (/^fe[89ab]/.test(lower)) return true;
  if (lower.startsWith("ff")) return true;
  if (lower.startsWith("64:ff9b:")) return true;
  return false;
}

export function isPrivateIp(ip: string): boolean {
  const kind = net.isIP(ip);
  if (kind === 4) return ipv4IsPrivate(ip);
  if (kind === 6) return ipv6IsPrivate(ip);
  return true;
}

async function assertPublicHost(hostname: string): Promise<void> {
  const host = hostname.replace(/^\[|\]$/g, "").toLowerCase();
  if (
    host === "localhost" ||
    host.endsWith(".localhost") ||
    host.endsWith(".local") ||
    host.endsWith(".internal") ||
    host.endsWith(".lan") ||
    host.endsWith(".home.arpa")
  ) {
    throw new Error("Private or local addresses cannot be audited.");
  }
  if (net.isIP(host)) {
    if (isPrivateIp(host)) throw new Error("Private or local addresses cannot be audited.");
    return;
  }
  let records: { address: string }[];
  try {
    records = await lookup(host, { all: true });
  } catch {
    throw new Error("DNS lookup failed. Check the domain spelling.");
  }
  if (records.length === 0) throw new Error("DNS lookup returned no addresses.");
  for (const r of records) {
    if (isPrivateIp(r.address)) throw new Error("This domain resolves to a private address and cannot be audited.");
  }
}

async function readCapped(res: Response): Promise<string> {
  if (!res.body) return await res.text();
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    if (value) {
      total += value.byteLength;
      chunks.push(value);
      if (total >= MAX_BYTES) {
        await reader.cancel();
        break;
      }
    }
  }
  const merged = new Uint8Array(Math.min(total, MAX_BYTES));
  let offset = 0;
  for (const c of chunks) {
    const room = merged.byteLength - offset;
    if (room <= 0) break;
    merged.set(c.byteLength > room ? c.subarray(0, room) : c, offset);
    offset += Math.min(c.byteLength, room);
  }
  return new TextDecoder("utf-8", { fatal: false }).decode(merged);
}

export async function fetchPolicyPage(rawUrl: string): Promise<PolicyFetchResult> {
  const start = normalizeUrl(rawUrl);
  if (!start) {
    return { status: "invalid_url", finalUrl: null, httpStatus: null, text: null, message: "That does not look like a valid http(s) URL." };
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);

  try {
    let current = start;
    for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
      const u = new URL(current);
      if (u.protocol !== "http:" && u.protocol !== "https:") throw new Error("Redirected to an unsupported protocol.");
      if (u.port && u.port !== "80" && u.port !== "443") throw new Error("Only standard web ports can be audited.");
      await assertPublicHost(u.hostname);

      const res = await fetch(u.toString(), {
        method: "GET",
        redirect: "manual",
        signal: controller.signal,
        cache: "no-store",
        headers: {
          "user-agent": BROWSER_UA,
          accept: "text/html,application/xhtml+xml,text/plain;q=0.9,*/*;q=0.5",
          "accept-language": "en-US,en;q=0.9",
        },
      });

      if (res.status >= 300 && res.status < 400) {
        const loc = res.headers.get("location");
        if (!loc) {
          return { status: "unreachable", finalUrl: u.toString(), httpStatus: res.status, text: null, message: `Redirect (${res.status}) without a destination.` };
        }
        current = new URL(loc, u).toString();
        continue;
      }

      if (res.status === 401 || res.status === 403 || res.status === 429 || res.status === 503) {
        return {
          status: "blocked",
          finalUrl: u.toString(),
          httpStatus: res.status,
          text: null,
          message: `The site refused automated access (HTTP ${res.status}). Paste the policy text below to continue.`,
        };
      }
      if (!res.ok) {
        return {
          status: "unreachable",
          finalUrl: u.toString(),
          httpStatus: res.status,
          text: null,
          message: `The page returned HTTP ${res.status}. Check the URL or paste the policy text.`,
        };
      }

      const type = (res.headers.get("content-type") ?? "").toLowerCase();
      if (type && !/(text\/html|application\/xhtml|text\/plain)/.test(type)) {
        return {
          status: "not_html",
          finalUrl: u.toString(),
          httpStatus: res.status,
          text: null,
          message: "The URL is not an HTML page (for example, it may be a PDF). Paste the policy text to continue.",
        };
      }

      const body = await readCapped(res);
      const text = type.includes("text/plain") ? body.trim() : htmlToText(body);
      return { status: "fetched", finalUrl: u.toString(), httpStatus: res.status, text, message: "Fetched live from the URL." };
    }
    return { status: "unreachable", finalUrl: current, httpStatus: null, text: null, message: "Too many redirects." };
  } catch (err) {
    const aborted = err instanceof Error && err.name === "AbortError";
    const msg = aborted ? "The request timed out after 8 seconds." : err instanceof Error ? err.message : "Unknown network error.";
    return {
      status: "unreachable",
      finalUrl: null,
      httpStatus: null,
      text: null,
      message: `${msg} Paste the policy text below to continue.`,
    };
  } finally {
    clearTimeout(timer);
  }
}
