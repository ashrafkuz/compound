// Reads the visible main text of a page, only when the background asks at check time.
// Never form fields (inputs, textareas, passwords), never hidden text, never keystrokes.
import { MIN_PAGE_WORDS, SITE_SELECTORS, SKIP_SELECTOR, cleanPageText } from '../shared/sites';

type SelectorSet = keyof typeof SITE_SELECTORS;

/**
 * Visible text of an element (innerText, so hidden text is left out) without the parts that are never
 * read: menus, headers, form fields. The page itself is not changed.
 */
function textOf(el: Element): string {
  let text = (el as HTMLElement).innerText ?? el.textContent ?? '';
  for (const skip of el.querySelectorAll(SKIP_SELECTOR)) {
    const t = ((skip as HTMLElement).innerText ?? '').trim();
    if (t) text = text.replace(t, '');
  }
  return text;
}

const wordCount = (s: string) => s.split(/\s+/).filter(Boolean).length;

/** The best block of text for this site, or '' when there is too little to be worth checking. */
export function readMainText(set: SelectorSet, doc: Document = document): string {
  for (const selector of SITE_SELECTORS[set]) {
    const els = [...doc.querySelectorAll(selector)].filter((el) => !el.closest(SKIP_SELECTOR));
    if (!els.length) continue;
    const text = cleanPageText(els.map(textOf).join('\n\n'));
    if (wordCount(text) >= MIN_PAGE_WORDS) return text;
  }
  return '';
}

/** The page's title without the site name ("Essay 2 - Canvas" → "Essay 2"). */
export function pageTitle(doc: Document = document): string {
  const t = (doc.title || '').replace(/\s+/g, ' ').trim();
  return t.replace(/\s*[|\-–—:]\s*(Canvas|bCourses|Notion|Overleaf.*|Microsoft Word.*|Word)$/i, '').slice(0, 200) || 'this page';
}
