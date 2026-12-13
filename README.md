# Compound

You've done part of this before.

A free Chrome extension that reads the Google Doc you're writing, compares it with your past work, and
quietly points you to what would help. It never writes in your doc.

- Build spec: [`Compound Build Spec.md`](./Compound%20Build%20Spec.md)
- Brand kit: [`brand-kit/`](./brand-kit) (tokens, logo, icons; follow `Compound Brand Kit.md`)
- Google setup: [`docs/google-setup.md`](./docs/google-setup.md)

## Layout

```
extension/      Chrome extension (Manifest V3, React, TypeScript, Vite)
  manifest.base.json   manifest template (OAuth client ID of the trial project)
  src/background/      service worker: Google sign-in, indexing schedule, backend calls
  src/sources/         all Drive access (drive.ts), kept in one place for a later scope change
  src/content/         runs on docs.google.com/document/*; reads the doc ID from the URL only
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

Not built in Phase 2: asset extraction (chunks stand in for assets), checkpoints, and free-form
cross-requirement insights. See [docs/backend-setup.md](docs/backend-setup.md#phase-2-projects).
