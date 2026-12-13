// Which sites Compound reads, kept in chrome.storage.local (never sent to the server), and the page
// script registered on sites the student added. Adding a site needs the student to grant that origin
// in Chrome's own prompt (optional host permission), which the side panel asks for.
import { type BuiltInSiteId, DEFAULT_SITE_SETTINGS, MAX_CUSTOM_SITES, SITES_KEY, type SiteMatch, type SiteSettings, builtInSite, originOf, pageKey, siteFor } from '../shared/sites';

export async function readSites(): Promise<SiteSettings> {
  const got = (await chrome.storage.local.get(SITES_KEY))[SITES_KEY] as Partial<SiteSettings> | undefined;
  return { disabled: got?.disabled ?? DEFAULT_SITE_SETTINGS.disabled, custom: got?.custom ?? DEFAULT_SITE_SETTINGS.custom };
}

async function writeSites(next: SiteSettings): Promise<void> {
  await chrome.storage.local.set({ [SITES_KEY]: next });
}

export async function setBuiltIn(site: BuiltInSiteId, enabled: boolean): Promise<void> {
  const s = await readSites();
  const disabled = new Set(s.disabled);
  if (enabled) disabled.delete(site);
  else disabled.add(site);
  await writeSites({ ...s, disabled: [...disabled] });
}

const scriptId = (origin: string) => `site-${origin.replace(/[^a-z0-9]/gi, '_')}`.slice(0, 120);

/** Registers the page script on an added site (if Chrome granted it) and runs it in tabs already open there. */
async function register(origin: string): Promise<boolean> {
  const pattern = `${origin}/*`;
  if (!(await chrome.permissions.contains({ origins: [pattern] }))) return false;
  const id = scriptId(origin);
  const existing = await chrome.scripting.getRegisteredContentScripts({ ids: [id] });
  if (!existing.length) {
    await chrome.scripting.registerContentScripts([{ id, matches: [pattern], js: ['content.js'], runAt: 'document_idle', persistAcrossSessions: true }]);
  }
  const tabs = await chrome.tabs.query({ url: pattern });
  await Promise.all(tabs.map((t) => (t.id === undefined ? undefined : chrome.scripting.executeScript({ target: { tabId: t.id }, files: ['content.js'] }).catch(() => undefined))));
  return true;
}

/** "Read this site" from the side panel, after Chrome's permission prompt said yes. */
export async function addSite(rawOrigin: string): Promise<{ ok: boolean; error?: string }> {
  const origin = originOf(rawOrigin);
  if (!origin) return { ok: false, error: 'Only https sites can be added.' };
  if (builtInSite(`${origin}/`)) return { ok: true };
  const s = await readSites();
  if (!s.custom.includes(origin) && s.custom.length >= MAX_CUSTOM_SITES) return { ok: false, error: `You can add up to ${MAX_CUSTOM_SITES} sites.` };
  if (!(await register(origin))) return { ok: false, error: 'Chrome did not allow Compound to read that site.' };
  if (!s.custom.includes(origin)) await writeSites({ ...s, custom: [...s.custom, origin] });
  return { ok: true };
}

export async function removeSite(rawOrigin: string): Promise<void> {
  const origin = originOf(rawOrigin);
  if (!origin) return;
  const s = await readSites();
  await writeSites({ ...s, custom: s.custom.filter((o) => o !== origin) });
  await chrome.scripting.unregisterContentScripts({ ids: [scriptId(origin)] }).catch(() => undefined);
  await chrome.permissions.remove({ origins: [`${origin}/*`] }).catch(() => undefined);
}

/** After an update or a browser restart: make sure every added site still has its script. */
export async function restoreSites(): Promise<void> {
  const s = await readSites();
  for (const origin of s.custom) await register(origin).catch(() => undefined);
}

/** A tab's doc or page: its key and site, honoring settings. Null when Compound must not read it. */
export async function targetFor(url: string | undefined): Promise<{ key: string; site: SiteMatch } | null> {
  if (!url) return null;
  const site = siteFor(url, await readSites());
  if (!site) return null;
  if (site.kind === 'doc') return { key: site.fileId, site };
  const key = await pageKey(url);
  return key ? { key, site } : null;
}

/** Tabs showing this doc or page, the active one first. */
export async function tabsForKey(key: string): Promise<chrome.tabs.Tab[]> {
  const out: chrome.tabs.Tab[] = [];
  for (const tab of await chrome.tabs.query({})) {
    if (tab.id === undefined || !tab.url) continue;
    if ((await targetFor(tab.url))?.key === key) out.push(tab);
  }
  return out.sort((a, b) => Number(b.active) - Number(a.active));
}

/**
 * Sends a message to a tab, putting the page script back first if it is missing. Tabs opened before
 * Compound was installed, updated or reloaded have no live script, so without this every card sent to
 * them was lost (the server had already counted it as shown).
 */
export async function sendToTab<T>(tabId: number, message: unknown): Promise<T | undefined> {
  try {
    return (await chrome.tabs.sendMessage(tabId, message)) as T;
  } catch {
    try {
      await chrome.scripting.executeScript({ target: { tabId, allFrames: true }, files: ['content.js'] });
    } catch {
      // Not allowed on this tab (a chrome:// page, or a site Compound may not read)
      throw new Error('no_content_script');
    }
    await new Promise((r) => setTimeout(r, 300));
    return (await chrome.tabs.sendMessage(tabId, message)) as T;
  }
}

/** After install or update: put the page script into tabs that are already open on readable sites. */
export async function injectIntoOpenTabs(): Promise<void> {
  for (const tab of await readableTabs()) {
    await chrome.scripting.executeScript({ target: { tabId: tab.id!, allFrames: true }, files: ['content.js'] }).catch(() => undefined);
  }
}

/** Every tab Compound may have a card in. */
export async function readableTabs(): Promise<chrome.tabs.Tab[]> {
  const out: chrome.tabs.Tab[] = [];
  for (const tab of await chrome.tabs.query({})) if (tab.id !== undefined && (await targetFor(tab.url))) out.push(tab);
  return out;
}
