# Compound

You've done part of this before.

A free Chrome extension that reads what you're working on (a Google Doc or Slides deck, a Canvas
assignment, a Word doc on the web, a Notion page, an Overleaf project, or a site you add), compares it with
your past work, and quietly points you to what would help. It never writes in your own docs: the only
doc it ever writes is a new **starting draft** it creates for a project when you ask (see below).

## What is read, where

| Where | How | Opt out |
| --- | --- | --- |
| Google Docs, Google Slides | The server reads the file through Drive with your own Google account. The page itself is not read. | Settings > Sites |
| Canvas (`*.instructure.com`, bCourses), Word on the web (Office, OneDrive, SharePoint; the text is in Word's editor frame), Notion, Overleaf | The visible main text of the page (the assignment or the document), read only at check time, only when it's the tab in front. Never form fields, never keystrokes. | Settings > Sites, one toggle each |
| Any other https site | Only after you choose **Read this site too** in the side panel and allow it in Chrome's prompt. | Settings > Sites > Stop reading |

**Starting draft (projects).** When a project has suggestions you accepted, **build my starting draft**
creates a *new* Google Doc in your Drive: a section per requirement, with AI-adapted drafts of the past
work you accepted (marked "adapted from your past work", with `[check: …]` where a fact must be updated)
and the remaining steps for new parts. The first time, Google asks the account for `drive.file`, which
lets Compound create files and edit **only files it created**; it can't touch any other doc. Sonnet
writes the drafts from your own past passages and the brief only, with no invented sources; draft text is
never logged. Each build makes a new doc (limit `USER_DAILY_DRAFTS`, default 5 a day; about 2¢ per
drafted section).

Page text is sent once per check to the server, held in memory for that request and never logged. The
server keeps only paragraph hashes and word counts, under a hash of the page address; the address itself
isn't stored. The Word **desktop app** can't be read by a Chrome extension: only Word on the web.

- Build spec: [`Compound Build Spec.md`](./Compound%20Build%20Spec.md)
- Brand kit: [`brand-kit/`](./brand-kit) (tokens, logo, icons; follow `Compound Brand Kit.md`)
- Google setup: [`docs/google-setup.md`](./docs/google-setup.md)

## Layout

```
extension/      Chrome extension (Manifest V3, React, TypeScript, Vite)
  manifest.base.json   manifest template (OAuth client ID of the trial project)
  src/background/      service worker: Google sign-in, indexing schedule, backend calls
  src/sources/         all Drive access (drive.ts), kept in one place for a later scope change
  src/content/         runs on Docs/Slides (file ID from the URL only) and on the sites above (page text at check time)
  src/popup/           toolbar popup
  src/sidepanel/       side panel
  src/shared/          types and helpers used by all of the above
  src/ui/              tokens, bundled fonts, shared components
supabase/       backend: Postgres + pgvector schema and the `api` Edge Function (Deno)
  migrations/          SQL schema
  functions/api/       entry point
  functions/_shared/   routes, Google token check, Drive reading, extraction, chunking, embeddings
brand-kit/      design source of truth
docs/           setup guides: google-setup.md, backend-setup.md
```

The projects page (`extension/projects.html`) is a full-page extension page; there is no separate web app.

## Develop

```bash
npm install
cp extension/.env.example extension/.env   # optional: only to use your own Google Cloud project
npm run build        # or: npm run dev  (rebuilds on save)
npm test             # extension and backend
npm run typecheck
```

Load `extension/dist` at `chrome://extensions` > Developer mode > **Load unpacked**. After a rebuild, click the
reload arrow on the Compound card.

## Build status

| Milestone | Status |
|---|---|
| 1. Skeleton, Google sign-in, popup with email | Done |
| 2. Indexing | Done |
| 3. Reading the open doc | Done |
| 4. Matching | Done |
| 5. Notification card | Built; needs migration 0005 and a deploy |
| 6. Notification rules (server) | Built; needs migration 0005 and a deploy |
| 7. Side panel doc view | Built |
| 8. Settings (in the side panel) | Built; needs a deploy |
| 9. First-run screen | Built |
| 10. Logging, `weekly_user_stats`, [TESTERS.md](TESTERS.md) | Built; needs migration 0005 |

Phase 1 is complete once migration 0005 is run and the function is redeployed.

| Phase 2 milestone | Status |
|---|---|
| 11. Brief detection (card, upload, paste, doc link, description) | Built; needs migration 0006 and a deploy |
| 12. Requirement extraction and editing | Built; needs migration 0006 and a deploy |
| 13. Analysis sequence | Built |
| 14. Classification (reuse, adapt, new) with verification | Built; needs migration 0006 and a deploy |
| 15. Project workspace (projects page and side panel) | Built |
| 16. Requirement inspector | Built |
| 17. State rules (accept, reject, undo, totals) | Built; needs migration 0006 and a deploy |
| 18. Linking docs to projects | Built; needs migration 0006 and a deploy |
| 19. Side-by-side adaptation and checklist | Built |
| Pages beyond Google Docs (Canvas, Word on the web, Notion, Overleaf, added sites), Slides, 30-second first check, 75-word re-check | Built; needs migration 0007 and a deploy |

Not built in Phase 2: asset extraction (chunks stand in for assets), checkpoints, and free-form
cross-requirement insights. See [docs/backend-setup.md](docs/backend-setup.md#phase-2-projects).
