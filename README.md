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
  manifest.base.json   manifest template; the build fills in the OAuth client ID
  src/background/      service worker: Google sign-in, scheduling, backend calls
  src/content/         runs on docs.google.com/document/*; reads the doc ID from the URL only
  src/popup/           toolbar popup
  src/sidepanel/       side panel
  src/shared/          types and helpers used by all of the above
  src/ui/              tokens, bundled fonts, shared components
brand-kit/      design source of truth
docs/           setup guides
```

The web app (`web/`) and backend (`supabase/`) arrive with the milestones that need them.

## Develop

```bash
npm install
cp extension/.env.example extension/.env   # optional: only to use your own Google Cloud project
npm run build        # or: npm run dev  (rebuilds on save)
npm test
npm run typecheck
```

Load `extension/dist` at `chrome://extensions` > Developer mode > **Load unpacked**. After a rebuild, click the
reload arrow on the Compound card.

## Build status

| Milestone | Status |
|---|---|
| 1. Skeleton, Google sign-in, popup with email | Done |
| 2. Indexing | Next |
