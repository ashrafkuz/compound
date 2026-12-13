// Google Doc IDs live in the URL: https://docs.google.com/document/d/<id>/edit
// (also /document/u/<n>/d/<id>/...). The content script reads only this, never page text.
const DOC_ID = /^\/document\/(?:u\/\d+\/)?d\/([a-zA-Z0-9_-]{20,})(?:\/|$)/;

export function docIdFromUrl(url: string): string | null {
  try {
    const u = new URL(url);
    if (u.hostname !== 'docs.google.com') return null;
    return u.pathname.match(DOC_ID)?.[1] ?? null;
  } catch {
    return null;
  }
}
