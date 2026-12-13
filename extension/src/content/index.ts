// Runs on docs.google.com/document/*. It reads the doc ID from the URL and nothing else:
// no page text, no keystrokes. Milestone 5: it also draws the notification card the background sends.
import { parseBriefCard, parseCard } from '../shared/card';
import { docIdFromUrl } from '../shared/googleDoc';
import type { Message, TabMessage } from '../shared/messages';
import { type MountedCard, mountBriefCard, mountCard } from './card';

let lastDocId: string | null = null;
let current: (MountedCard & { docId: string }) | null = null;

function sendToBackground(message: Message): void {
  chrome.runtime.sendMessage(message).catch(() => undefined);
}

function report() {
  const docId = docIdFromUrl(location.href);
  if (current && current.docId !== docId) {
    current.remove(); // a card belongs to the doc it was found for
    current = null;
  }
  if (!docId || docId === lastDocId) return;
  lastDocId = docId;
  sendToBackground({ type: 'doc/active', docId });
}

chrome.runtime.onMessage.addListener((raw: TabMessage) => {
  if (raw?.type === 'card/hide') {
    if (current && (!raw.matchId || current.matchId === raw.matchId)) {
      current.remove();
      current = null;
    }
    return;
  }
  if (raw?.type === 'brief/show') {
    const brief = parseBriefCard(raw.brief);
    if (!brief || brief.docId !== docIdFromUrl(location.href)) return;
    current?.remove();
    const docId = brief.docId;
    const mounted = mountBriefCard(brief, {
      onOpen: () => sendToBackground({ type: 'brief/start', docId }),
      onNotUseful: () => sendToBackground({ type: 'brief/decline', docId }),
      onDismiss: () => sendToBackground({ type: 'brief/dismiss', docId }),
    });
    current = { ...mounted, docId };
    return;
  }
  if (raw?.type !== 'card/show') return;
  const card = parseCard(raw.card);
  if (!card || card.docId !== docIdFromUrl(location.href)) return;
  current?.remove();
  const matchId = card.matchId;
  const mounted = mountCard(card, {
    // "open" must reach the background inside the click, so it can open the side panel (a user gesture).
    onOpen: () => sendToBackground({ type: 'card/open', matchId }),
    onNotUseful: () => sendToBackground({ type: 'card/notUseful', matchId }),
    onDismiss: () => sendToBackground({ type: 'card/dismiss', matchId }),
  });
  current = { ...mounted, docId: card.docId };
});

report();
// Docs changes the URL without a reload when you switch docs from inside the editor.
window.addEventListener('popstate', report);
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') {
    lastDocId = null;
    report();
  }
});
