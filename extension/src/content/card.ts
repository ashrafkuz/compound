// Milestone 5: the notification card, drawn in a closed shadow root so the page can't read or style it.
// It shows only what the background sent (file name and the "why" sentence). It never reads the doc.
import { type BriefCardContent, type CardContent, briefCardText, cardText } from '../shared/card';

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
  width: 344px; max-width: calc(100vw - 48px); box-sizing: border-box;
  padding: 18px 18px 16px; display: flex; flex-direction: column; gap: 12px;
  background: #1B1C17; color: #F4F2E9; border-radius: 20px;
  box-shadow: 0 1px 0 rgba(255,255,255,0.04) inset, 0 18px 48px rgba(0,0,0,0.45), 0 4px 12px rgba(0,0,0,0.3);
  font: 400 15px/1.5 '${FONT}', 'DM Sans', system-ui, -apple-system, 'Segoe UI', sans-serif;
  text-transform: lowercase; -webkit-font-smoothing: antialiased;
  animation: in 380ms cubic-bezier(0.16, 1, 0.3, 1);
}
@keyframes in { from { opacity: 0; transform: translateY(14px) scale(0.98); } to { opacity: 1; transform: none; } }
@media (prefers-reduced-motion: reduce) { .card { animation: none; } }
.head { display: flex; align-items: center; justify-content: space-between; gap: 12px; }
.title { margin: 0; display: inline-flex; align-items: center; gap: 8px; font-weight: 500; font-size: 13px; color: #A6A69D; }
.title::before { content: ''; width: 7px; height: 7px; border-radius: 50%; background: #D8F83D; }
.from { display: flex; flex-direction: column; gap: 2px; }
.file { margin: 0; font-size: 17px; font-weight: 600; line-height: 1.3; letter-spacing: -0.01em; color: #F4F2E9; overflow-wrap: anywhere; text-transform: none; }
.why { margin: 0; font-size: 14px; color: #C9C9C0; }
.as-is { text-transform: none; }
.label { font-size: 12px; color: #76776E; }
.actions { display: flex; align-items: center; gap: 4px; margin-top: 2px; }
button { font: inherit; text-transform: inherit; cursor: pointer; }
.open {
  height: 38px; padding: 0 18px; border-radius: 999px; border: 0; margin-right: 4px;
  background: #D8F83D; color: #141410; font-weight: 600; font-size: 14px;
  transition: transform 120ms cubic-bezier(0.2, 0, 0, 1), background 120ms;
}
.open:hover { background: #E1FA66; }
.open:active { transform: scale(0.97); }
.quiet { height: 38px; padding: 0 12px; border-radius: 999px; background: none; border: 0; color: #A6A69D; font-size: 14px; font-weight: 600; transition: background 120ms, color 120ms; }
.quiet:hover { background: #23241E; color: #F4F2E9; }
.close {
  flex: none; width: 28px; height: 28px; margin: -4px -6px -4px 0; border-radius: 999px; border: 0;
  background: transparent; color: #76776E; display: grid; place-items: center; transition: background 120ms, color 120ms;
}
.close:hover { background: #2D2E27; color: #F4F2E9; }
button:focus-visible { outline: 2px solid #D8F83D; outline-offset: 2px; }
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

interface CardSpec {
  id: string;
  ariaLabel: string;
  title: string;
  label: string;
  file: string;
  body: string;
  /** The body is the model's words about the student's work: keep its capitalisation. */
  bodyAsIs?: boolean;
  primary: string;
  secondary: string;
}

/** Draws the card bottom-right. It does not take focus, so typing in the doc is never interrupted. */
function mount(spec: CardSpec, handlers: CardHandlers): MountedCard {
  addFonts();
  const host = el('div', { 'data-compound': 'card' });
  const root = host.attachShadow({ mode: 'closed' });
  const style = el('style', {}, CSS);

  const card = el('section', { class: 'card', role: 'region', 'aria-label': spec.ariaLabel, 'aria-describedby': 'why' });
  const head = el('div', { class: 'head' });
  const titles = el('div', {});
  const title = el('p', { class: 'title', id: 'title' }, spec.title);
  const close = el('button', { class: 'close', type: 'button', 'aria-label': 'close suggestion' });
  close.innerHTML = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M18 6 6 18M6 6l12 12"/></svg>';
  titles.append(title);
  head.append(titles, close);

  const from = el('div', { class: 'from' });
  const label = el('span', { class: 'label' }, spec.label);
  const file = el('p', { class: 'file' }, spec.file);
  from.append(label, file);
  const why = el('p', { class: spec.bodyAsIs ? 'why as-is' : 'why', id: 'why' }, spec.body);

  const actions = el('div', { class: 'actions' });
  const open = el('button', { class: 'open', type: 'button' }, spec.primary);
  const notUseful = el('button', { class: 'quiet', type: 'button' }, spec.secondary);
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
    live.textContent = `compound: ${spec.title} ${spec.file}. ${spec.body}`;
  }, 300);
  return { matchId: spec.id, remove };
}

/** Milestone 5: a past file that helps with this doc. */
export function mountCard(content: CardContent, handlers: CardHandlers): MountedCard {
  const text = cardText(content);
  return mount({ id: content.matchId, ariaLabel: 'compound suggestion', title: text.title, label: 'from your past work', file: text.file, body: text.why, bodyAsIs: true, primary: 'open', secondary: 'not useful' }, handlers);
}

/** Milestone 11: this doc looks like a brief. onOpen starts a project; onNotUseful says it isn't a brief. */
export function mountBriefCard(content: BriefCardContent, handlers: CardHandlers): MountedCard {
  const text = briefCardText(content);
  return mount({ id: `brief:${content.docId}`, ariaLabel: 'compound: start a project', title: text.title, label: 'this doc looks like a brief', file: text.file, body: text.body, primary: 'start a project', secondary: 'not a brief' }, handlers);
}
