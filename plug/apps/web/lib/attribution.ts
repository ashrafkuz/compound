/** First-touch attribution captured from landing URLs (UTMs + creator/referral codes). Pure helpers. */
export const ATTR_COOKIE = "plug_attr";
export const UTM_KEYS = ["utm_source", "utm_medium", "utm_campaign", "utm_content", "utm_term"] as const;

export interface Attribution {
  utm: Record<string, string>;
  code?: string;
  source?: "creator" | "ambassador" | "friend";
  landing?: string;
  at?: string;
}

const CODE_RE = /^[a-z0-9][a-z0-9_-]{1,39}$/i;

export function cleanCode(code: string | null | undefined): string | undefined {
  if (!code) return undefined;
  const c = code.trim().toLowerCase();
  return CODE_RE.test(c) ? c : undefined;
}

/** Read UTMs and a code (?ref= / ?code= / ?c=) from a URL. Returns null when there's nothing to keep. */
export function attributionFromUrl(url: URL, extra: Partial<Attribution> = {}): Attribution | null {
  const utm: Record<string, string> = {};
  for (const k of UTM_KEYS) {
    const v = url.searchParams.get(k);
    if (v) utm[k] = v.slice(0, 100);
  }
  const code = cleanCode(url.searchParams.get("ref") ?? url.searchParams.get("code") ?? url.searchParams.get("c")) ?? extra.code;
  if (!Object.keys(utm).length && !code) return null;
  return { utm, code, source: extra.source, landing: url.pathname.slice(0, 100), at: new Date().toISOString() };
}

function toB64url(s: string): string {
  const bytes = new TextEncoder().encode(s);
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function fromB64url(s: string): string {
  const bin = atob(s.replace(/-/g, "+").replace(/_/g, "/"));
  return new TextDecoder().decode(Uint8Array.from(bin, (c) => c.charCodeAt(0)));
}

/** Works in both the edge (middleware) and Node runtimes. */
export function encodeAttribution(a: Attribution): string {
  return toB64url(JSON.stringify(a));
}

export function decodeAttribution(raw: string | undefined | null): Attribution | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(fromB64url(raw)) as Attribution;
    if (!parsed || typeof parsed !== "object" || typeof parsed.utm !== "object") return null;
    const utm: Record<string, string> = {};
    for (const k of UTM_KEYS) if (typeof parsed.utm[k] === "string") utm[k] = parsed.utm[k]!.slice(0, 100);
    const source = parsed.source === "creator" || parsed.source === "ambassador" || parsed.source === "friend" ? parsed.source : undefined;
    return { utm, code: cleanCode(parsed.code), source, landing: typeof parsed.landing === "string" ? parsed.landing.slice(0, 100) : undefined, at: parsed.at };
  } catch {
    return null;
  }
}
