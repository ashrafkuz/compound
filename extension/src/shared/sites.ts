// Which pages Compound may check besides Google Docs, and how a page is named.
//
// A page is read only when the student is on it, it is the focused tab, the site is turned on in
// settings, and Compound is not paused. The background asks the page script for the visible text of
// the editor or assignment at check time; nothing is read continuously and keystrokes are never seen.
// The server keeps paragraph hashes only, keyed by a hash of the page address.

export type BuiltInSiteId = 'docs' | 'slides' | 'canvas' | 'word' | 'notion' | 'overleaf';

export interface BuiltInSite {
  id: BuiltInSiteId;
  label: string;
  /** Shown under the toggle in settings. */
  note: string;
}

export const BUILT_IN_SITES: readonly BuiltInSite[] = [
  { id: 'docs', label: 'Google Docs', note: 'Read through Drive with your own Google account.' },
  { id: 'slides', label: 'Google Slides', note: 'Read through Drive with your own Google account.' },
  { id: 'canvas', label: 'Canvas', note: 'Assignment and page text on instructure.com and bCourses.' },
  { id: 'word', label: 'Word on the web', note: 'The document text in Word for the web (Office, OneDrive, SharePoint).' },
  { id: 'notion', label: 'Notion', note: 'The text of the Notion page you have open.' },
  { id: 'overleaf', label: 'Overleaf', note: 'The part of the LaTeX source on screen.' },
];

/** Local-only site choices. The server never sees them. */
export interface SiteSettings {
  /** Built-in sites the student turned off. All are on by default. */
  disabled: BuiltInSiteId[];
  /** Origins the student added from the side panel, e.g. "https://canvas.school.edu". */
  custom: string[];
}

export const DEFAULT_SITE_SETTINGS: SiteSettings = { disabled: [], custom: [] };
export const SITES_KEY = 'sites';
export const MAX_CUSTOM_SITES = 20;

const isHost = (host: string, domain: string) => host === domain || host.endsWith(`.${domain}`);

/** Where a URL is, for checking. `doc` pages go through Drive; `page` pages send their visible text. */
export type SiteMatch = { kind: 'doc'; site: 'docs' | 'slides'; fileId: string } | { kind: 'page'; site: BuiltInSiteId | 'custom'; briefHint: boolean };

const GOOGLE_FILE = /^\/(document|presentation)\/(?:u\/\d+\/)?d\/([a-zA-Z0-9_-]{20,})(?:\/|$)/;
const CANVAS_BRIEF = /\/courses\/\d+\/(assignments|discussion_topics|quizzes)\/\d+/;

/** The built-in site a URL belongs to, ignoring settings. Word's editor frame is matched by the page script. */
export function builtInSite(url: string): SiteMatch | null {
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return null;
  }
  if (u.protocol !== 'https:') return null;
  const host = u.hostname.toLowerCase();
  if (host === 'docs.google.com') {
    const m = u.pathname.match(GOOGLE_FILE);
    if (!m) return null;
    return { kind: 'doc', site: m[1] === 'document' ? 'docs' : 'slides', fileId: m[2]! };
  }
  if (isHost(host, 'instructure.com') || host === 'bcourses.berkeley.edu') return { kind: 'page', site: 'canvas', briefHint: CANVAS_BRIEF.test(u.pathname) };
  if (isWordPage(u)) return { kind: 'page', site: 'word', briefHint: false };
  if (host === 'www.notion.so' || host === 'notion.so') return { kind: 'page', site: 'notion', briefHint: false };
  if (host === 'www.overleaf.com' && u.pathname.startsWith('/project/')) return { kind: 'page', site: 'overleaf', briefHint: false };
  return null;
}

function isWordPage(u: URL): boolean {
  const host = u.hostname.toLowerCase();
  const path = u.pathname.toLowerCase();
  if (host === 'word.cloud.microsoft' || host === 'word.office.com') return true;
  if (host === 'onedrive.live.com') return path.startsWith('/edit') || path.includes('/personal/') || u.searchParams.has('resid');
  if (isHost(host, 'sharepoint.com')) return path.includes('/_layouts/15/doc.aspx') || path.includes('/_layouts/15/doc2.aspx') || path.startsWith('/:w:/');
  return false;
}

/** Hosts of Word's editor frame. The text lives there, not in the page around it. */
export function isWordEditorFrame(url: string): boolean {
  try {
    const host = new URL(url).hostname.toLowerCase();
    return isHost(host, 'officeapps.live.com') || isHost(host, 'officeapps.cloud.microsoft');
  } catch {
    return false;
  }
}

/** Origin of an https URL, or null. */
export function originOf(url: string): string | null {
  try {
    const u = new URL(url);
    return u.protocol === 'https:' ? u.origin.toLowerCase() : null;
  } catch {
    return null;
  }
}

/** The site a URL belongs to, honoring the student's choices. Null when Compound must not read it. */
export function siteFor(url: string, sites: SiteSettings): SiteMatch | null {
  const builtIn = builtInSite(url);
  if (builtIn) return sites.disabled.includes(builtIn.site as BuiltInSiteId) ? null : builtIn;
  const origin = originOf(url);
  if (origin && sites.custom.includes(origin)) {
    let path = '';
    try {
      path = new URL(url).pathname;
    } catch {
      /* unreachable: originOf parsed it */
    }
    return { kind: 'page', site: 'custom', briefHint: CANVAS_BRIEF.test(path) };
  }
  return null;
}

/** Query parameters that name the document itself on some sites (Word on OneDrive/SharePoint). */
const IDENTITY_PARAMS = ['resid', 'sourcedoc', 'docid', 'id', 'file', 'cid'];

/**
 * The page's address without anything that changes while the same page stays open: no fragment, no
 * session parameters, lower-case host, no trailing slash. Two visits to one assignment give one key.
 */
export function normalizePageUrl(url: string): string | null {
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return null;
  }
  if (u.protocol !== 'https:') return null;
  const keep = IDENTITY_PARAMS.filter((p) => u.searchParams.has(p))
    .map((p) => `${p}=${u.searchParams.get(p)}`)
    .sort();
  const path = u.pathname.replace(/\/+$/, '') || '/';
  return `https://${u.hostname.toLowerCase()}${path}${keep.length ? `?${keep.join('&')}` : ''}`;
}

/** A page's key on the server: "page_" and 40 hex characters of SHA-256 of its normalized address. */
export async function pageKey(url: string): Promise<string | null> {
  const norm = normalizePageUrl(url);
  if (!norm) return null;
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(norm));
  const hex = [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
  return `page_${hex.slice(0, 40)}`;
}

export const PAGE_KEY = /^page_[0-9a-f]{40}$/;
export const isPageKey = (x: unknown): x is string => typeof x === 'string' && PAGE_KEY.test(x);

/** What is sent for a page: origin and path only (no query), so tokens in URLs never leave the browser. */
export function pageAddress(url: string): string | null {
  try {
    const u = new URL(url);
    return u.protocol === 'https:' ? `${u.origin}${u.pathname}`.slice(0, 500) : null;
  } catch {
    return null;
  }
}

// --- Page text ------------------------------------------------------------------------------

/** Most text a page sends. Enough for a long essay; the server keeps only the newest part anyway. */
export const MAX_PAGE_CHARS = 60_000;

/**
 * Tidies text taken from the page (innerText): collapses runs of spaces, drops empty and very short
 * menu-like lines at the edges, keeps paragraph breaks, and caps the size.
 */
export function cleanPageText(raw: string, max = MAX_PAGE_CHARS): string {
  const lines = raw
    .replace(/\u00a0/g, ' ')
    .split(/\r?\n/)
    .map((l) => l.replace(/[ \t\f\v]+/g, ' ').trim());
  const out: string[] = [];
  for (const line of lines) {
    if (!line) {
      if (out.length && out[out.length - 1] !== '') out.push('');
      continue;
    }
    out.push(line);
  }
  while (out.length && out[out.length - 1] === '') out.pop();
  const text = out.join('\n');
  return text.length > max ? text.slice(0, max) : text;
}

/** CSS selectors for the main text of each site, best first. The first that has text wins. */
export const SITE_SELECTORS: Record<BuiltInSiteId | 'custom' | 'wordFrame', string[]> = {
  docs: [],
  slides: [],
  canvas: ['#assignment_show .description', '.show-content.user_content', '#wiki_page_show .user_content', '.discussion-section .message.user_content', '#content .user_content', '#content'],
  word: [],
  wordFrame: ['#PageContentContainer', '.WACViewPanel_EditingElement', '#WACViewPanel_EditingElement', '[contenteditable="true"]', '.PageContent', '#WACViewPanel'],
  notion: ['.notion-page-content', 'main .notion-frame', 'main'],
  overleaf: ['.cm-content', '.ace_text-layer'],
  custom: ['main', 'article', '[role="main"]', '#content', 'body'],
};

/** Elements never read, wherever they are. Form fields are skipped so nothing typed into a form is sent. */
export const SKIP_SELECTOR = 'input, textarea, select, script, style, noscript, nav, header, footer, aside, [aria-hidden="true"], [type="password"], [role="navigation"], [role="banner"], [role="dialog"]';

/** Least text worth sending. Below this, the page is a menu or a login screen. */
export const MIN_PAGE_WORDS = 30;
