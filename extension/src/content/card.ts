// Milestone 5: the notification card, drawn in a closed shadow root so the page can't read or style it.
// It shows only what the background sent (file name and the "why" sentence). It never reads the doc.
import { type CardContent, cardText } from '../shared/card';

const FONT = 'compound-dm-sans';
let fontsAdded = false;

/**
 * DM Sans from the extension package (web_accessible_resources). @font-face does not apply inside a
 * shadow root, so the faces are registered on the page's FontFaceSet under a name only Compound uses.
 */
function addFonts(): void {
  if (fontsAdded || typeof FontFace === 'undefined') return;
  fontsAdded = true;
  for (const weight of ['400', '500', '600']) {
    try {
      const face = new FontFace(FONT, `url(${chrome.runtime.getURL(`fonts/dm-sans-latin-${weight}-normal.woff2`)}) format('woff2')`, { weight, style: 'normal' });
      document.fonts.add(face);
      void face.load().catch(() => undefined); // falls back to system sans
    } catch {
      /* fonts are a nicety */
    }
  }
}

// Brand tokens (brand-kit/tokens/tokens.css), inlined because page styles don't reach the shadow root.
const CSS = `
:host { all: initial; }
.card {
  position: fixed; right: 24px; bottom: 24px; z-index: 2147483646;
  width: 340px; max-width: calc(100vw - 48px); box-sizing: border-box;
  padding: 16px; display: flex; flex-direction: column; gap: 12px;
  background: #191A16; color: #F4F2E9; border: 1px solid #30312B; border-radius: 16px;
  box-shadow: 0 8px 32px rgba(0,0,0,0.35);
  font: 400 15px/1.45 '${FONT}', 'DM Sans', system-ui, -apple-system, 'Segoe UI', sans-serif;
  text-transform: lowercase; -webkit-font-smoothing: antialiased;
  animation: in 160ms cubic-bezier(0.2, 0, 0, 1);
}
@keyframes in { from { opacity: 0; transform: translateY(8px); } to { opacity: 1; transform: none; } }
@media (prefers-reduced-motion: reduce) { .card { animation: none; } }
.head { display: flex; align-items: flex-start; justify-content: space-between; gap: 12px; }
.title { margin: 0; font-weight: 600; font-size: 17px; line-height: 1.3; letter-spacing: -0.01em; }
.file { margin: 0; font-size: 13px; font-weight: 600; color: #F4F2E9; overflow-wrap: anywhere; }
.why { margin: 0; font-size: 13px; color: #A6A69D; }
.label { font-size: 12px; color: #A6A69D; }
.actions { display: flex; align-items: center; gap: 16px; }
button { font: inherit; text-transform: inherit; cursor: pointer; }
.open {
  height: 36px; padding: 0 16px; border-radius: 999px; border: 1px solid #D8F83D;
  background: #D8F83D; color: #141410; font-weight: 600; font-size: 13px;
}
.quiet { background: none; border: 0; padding: 0; color: #A6A69D; font-size: 13px; text-decoration: underline; text-underline-offset: 2px; }
.quiet:hover { color: #F4F2E9; }
.close {
  flex: none; width: 28px; height: 28px; margin: -4px -4px 0 0; border-radius: 999px; border: 0;
  background: transparent; color: #A6A69D; display: grid; place-items: center;
}
.close:hover { background: #20211C; color: #F4F2E9; }
button:focus-visible { outline: 2px solid #F4F2E9; outline-offset: 2px; }
.sr { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; }
`;

export interface CardHandlers {
  onOpen(): void;
  onNotUseful(): void;
  onDismiss(): void;
}

export interface MountedCard {
  matchId: string;
  remove(): void;
}

function el<K extends keyof HTMLElementTagNameMap>(tag: K, attrs: Record<string, string>, text?: string): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
  if (text !== undefined) node.textContent = text; // textContent only: server text is never parsed as HTML
  return node;
}

/** Draws the card bottom-right. It does not take focus, so typing in the doc is never interrupted. */
export function mountCard(content: CardContent, handlers: CardHandlers): MountedCard {
  addFonts();
  const host = el('div', { 'data-compound': 'card' });
  const root = host.attachShadow({ mode: 'closed' });
  const style = el('style', {}, CSS);
  const text = cardText(content);

  const card = el('section', { class: 'card', role: 'region', 'aria-label': 'compound suggestion', 'aria-describedby': 'why' });
  const head = el('div', { class: 'head' });
  const titles = el('div', {});
  const title = el('p', { class: 'title', id: 'title' }, text.title);
  const close = el('button', { class: 'close', type: 'button', 'aria-label': 'close suggestion' });
  close.innerHTML = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M18 6 6 18M6 6l12 12"/></svg>';
  titles.append(title);
  head.append(titles, close);

  const from = el('div', {});
  const label = el('span', { class: 'label' }, 'from your past work');
  const file = el('p', { class: 'file' }, text.file);
  from.append(label, file);
  const why = el('p', { class: 'why', id: 'why' }, text.why);

  const actions = el('div', { class: 'actions' });
  const open = el('button', { class: 'open', type: 'button' }, 'open');
  const notUseful = el('button', { class: 'quiet', type: 'button' }, 'not useful');
  actions.append(open, notUseful);

  // Screen readers hear the card once, politely, without focus moving.
  const live = el('p', { class: 'sr', 'aria-live': 'polite' });
  card.append(head, from, why, actions, live);
  root.append(style, card);

  let gone = false;
  const remove = () => {
    if (gone) return;
    gone = true;
    host.remove();
  };
  const act = (fn: () => void) => () => {
    remove();
    fn();
  };
  open.addEventListener('click', act(handlers.onOpen));
  notUseful.addEventListener('click', act(handlers.onNotUseful));
  close.addEventListener('click', act(handlers.onDismiss));

  // Escape closes the card while focus is on one of its controls.
  card.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      e.stopPropagation();
      remove();
      handlers.onDismiss();
    }
  });

  document.documentElement.append(host);
  setTimeout(() => {
    live.textContent = `compound: ${text.title} ${text.file}. ${text.why}`;
  }, 300);
  return { matchId: content.matchId, remove };
}
