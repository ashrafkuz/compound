// Runs on Google Docs and Slides, on the built-in sites (Canvas, Word on the web, Notion, Overleaf) and on
// sites the student added. It tells the background which doc or page is in front and draws the cards the
// background sends. On a Google Doc or Slides deck it never reads page text: the server reads those
// through Drive. On other sites it reads the visible main text only when the background asks at check
// time (page/read), and only from the frame that holds the editor. It never sees keystrokes.
import { parseBriefCard, parseCard } from '../shared/card';
import type { Message, TabMessage } from '../shared/messages';
import { builtInSite, isWordEditorFrame, pageKey } from '../shared/sites';
import { type MountedCard, mountBriefCard, mountCard } from './card';
import { pageTitle, readMainText } from './read';

// The background may inject this script again into a tab whose earlier copy died with an extension
// reload. Start only if no live copy is running, so a page never gets two cards.
const g = globalThis as { __compoundAlive?: () => boolean };
if (!g.__compoundAlive?.()) {
  g.__compoundAlive = () => {
    try {
      return Boolean(chrome.runtime?.id);
    } catch {
      return false;
    }
  };
  start();
}

function start() {
  const isTop = window === window.top;
  let lastKey: string | null = null;
  let current: (MountedCard & { key: string }) | null = null;

  function sendToBackground(message: Message): void {
    chrome.runtime.sendMessage(message).catch(() => undefined);
  }

  /** This tab's key: the Drive file ID on Google Docs/Slides, else the page key of the address. */
  async function ownKey(): Promise<string | null> {
    const site = builtInSite(location.href);
    if (site?.kind === 'doc') return site.fileId;
    return pageKey(location.href);
  }

  async function report() {
    if (!isTop) return;
    const key = await ownKey();
    if (current && current.key !== key) {
      current.remove(); // a card belongs to the doc or page it was found for
      current = null;
    }
    if (!key || key === lastKey) return;
    lastKey = key;
    sendToBackground({ type: 'doc/active', docId: key });
  }

  /** Which selectors read this frame, or null when this frame must not answer page/read. */
  function readerFor(): Parameters<typeof readMainText>[0] | null {
    if (isWordEditorFrame(location.href)) return 'wordFrame';
    if (!isTop) return null;
    const site = builtInSite(location.href);
    if (!site) return 'custom'; // a site the student added (the script is only registered there)
    if (site.kind === 'doc' || site.site === 'word') return null; // Drive reads docs; Word's text is in its editor frame
    return site.site;
  }

  chrome.runtime.onMessage.addListener((raw: TabMessage, _sender, sendResponse) => {
    if (raw?.type === 'page/read') {
      const reader = readerFor();
      if (!reader) return false; // another frame answers
      const text = readMainText(reader);
      if (!text && !isTop) return false; // an empty editor frame: let another frame answer
      sendResponse({ ok: true, title: pageTitle(), text });
      return false;
    }
    if (!isTop) return false;
    void (async () => {
      const key = await ownKey();
      if (raw?.type === 'card/hide') {
        if (current && (!raw.matchId || current.matchId === raw.matchId)) {
          current.remove();
          current = null;
        }
        return;
      }
      if (raw?.type === 'brief/show') {
        const brief = parseBriefCard(raw.brief);
        if (!brief || brief.docId !== key) return;
        current?.remove();
        const docId = brief.docId;
        const mounted = mountBriefCard(brief, {
          onOpen: () => sendToBackground({ type: 'brief/start', docId }),
          onNotUseful: () => sendToBackground({ type: 'brief/decline', docId }),
          onDismiss: () => sendToBackground({ type: 'brief/dismiss', docId }),
        });
        current = { ...mounted, key: docId };
        return;
      }
      if (raw?.type !== 'card/show') return;
      const card = parseCard(raw.card);
      if (!card || card.docId !== key) return;
      current?.remove();
      const matchId = card.matchId;
      const mounted = mountCard(card, {
        // "open" must reach the background inside the click, so it can open the side panel (a user gesture).
        onOpen: () => sendToBackground({ type: 'card/open', matchId }),
        onNotUseful: () => sendToBackground({ type: 'card/notUseful', matchId }),
        onDismiss: () => sendToBackground({ type: 'card/dismiss', matchId }),
      });
      current = { ...mounted, key: card.docId };
    })();
    return false;
  });

  void report();
  // Docs, Canvas and Notion change the URL without a reload.
  window.addEventListener('popstate', () => void report());
  let lastHref = location.href;
  setInterval(() => {
    if (location.href !== lastHref) {
      lastHref = location.href;
      void report();
    }
  }, 2000);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') {
      lastKey = null;
      void report();
    }
  });
}
