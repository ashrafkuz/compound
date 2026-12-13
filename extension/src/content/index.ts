// Runs on docs.google.com/document/*. It reads the doc ID from the URL and nothing else:
// no page text, no keystrokes. Milestone 5 adds the notification card here.
import { docIdFromUrl } from '../shared/googleDoc';

let lastDocId: string | null = null;

function report() {
  const docId = docIdFromUrl(location.href);
  if (!docId || docId === lastDocId) return;
  lastDocId = docId;
  chrome.runtime.sendMessage({ type: 'doc/active', docId }).catch(() => undefined);
}

report();
// Docs changes the URL without a reload when you switch docs from inside the editor.
window.addEventListener('popstate', report);
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') {
    lastDocId = null;
    report();
  }
});
