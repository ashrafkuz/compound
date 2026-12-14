// Milestone 9: the first-run page. Opened once after install, and from the popup and settings.
// Plain words on what is read, where it goes, who can see it, and what Compound never does.
import { send } from '../shared/messages';
import { useCompoundState } from '../ui/useStorage';
import { Wordmark } from '../ui/Wordmark';

const SECTIONS: { title: string; body: string[] }[] = [
  {
    title: 'What Compound reads',
    body: [
      'The files in your Google Drive that it can use: Google Docs, Slides, PDFs, Word and PowerPoint files, and text files. Folders you exclude are never read.',
      'The Google Doc or Slides deck you have open, through Drive, after you have had it in front for 30 seconds.',
      "The page you have open on Canvas, Word on the web, Notion, Overleaf or a site you added: only its visible main text (the assignment or the document), only while it's the tab in front, and only when Compound checks it. Never form fields, never your keystrokes. Turn any site off in settings.",
      "Compound can't read the Word desktop app, only Word on the web.",
    ],
  },
  {
    title: 'Where it goes',
    body: [
      "Compound's server and database run on Supabase. Your files' text, split into passages, is stored there so Compound can search it.",
      'Voyage AI turns passages into search vectors. Compound has opted out of Voyage using them for training.',
      "The Anthropic API (Claude) reads a few passages and your new writing to decide whether one helps. Anthropic doesn't train on API data by default.",
    ],
  },
  {
    title: 'Who can see it',
    body: ['Only you. Compound never shares what it reads or finds with your teachers, classmates or anyone else.'],
  },
  {
    title: 'What it never does',
    body: [
      'Compound never writes in your docs. It suggests; you decide what to use. The one exception you ask for: a project can build a new starting-draft doc, and Compound can only edit docs it created.',
      'You can pause it, exclude folders, or delete everything it stored at any time, from the side panel settings.',
    ],
  },
];

export function Welcome() {
  const { auth, loaded } = useCompoundState();
  const connected = auth.status === 'connected';
  return (
    <main className="welcome">
      <Wordmark width={120} />
      <h1 className="display-m" style={{ fontSize: 44 }}>You've done part of this before.</h1>
      <p className="secondary welcome-lead">
        Compound finds the work you've already done that helps with what you're writing now, and tells you only when it's useful.
      </p>
      <div className="welcome-sections">
        {SECTIONS.map((s) => (
          <section key={s.title} className="welcome-section" aria-labelledby={`w-${s.title}`}>
            <h2 className="title" id={`w-${s.title}`}>{s.title}</h2>
            {s.body.map((p) => <p key={p} className="secondary">{p}</p>)}
          </section>
        ))}
      </div>
      {loaded && (
        <div className="welcome-actions">
          {connected ? (
            <p className="secondary" style={{ margin: 0 }}>You're connected as <span className="as-is">{auth.email}</span>. Open a Google Doc and keep writing.</p>
          ) : (
            <button className="btn btn-primary" onClick={() => void send({ type: 'auth/connect' })} disabled={auth.status === 'connecting'}>
              Connect Google
            </button>
          )}
        </div>
      )}
    </main>
  );
}
