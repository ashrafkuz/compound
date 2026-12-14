# Testing Compound

Thanks for trying Compound. It reads the work already in your Google Drive and, while you write in Google
Docs, tells you when something you did before would help. This page covers installing it, what to expect,
and how to stop it or remove everything.

## Install

Compound isn't in the Chrome Web Store yet, so you load it yourself. It takes two minutes.

1. Get the `compound-extension` folder from Ashraf (a zip; unzip it somewhere you'll keep it).
2. In Chrome, go to `chrome://extensions`.
3. Turn on **Developer mode** (top right).
4. Click **Load unpacked** and choose the unzipped folder (the one with `manifest.json` in it).
5. A page opens explaining what Compound reads. Pin Compound from the puzzle-piece menu so the button
   stays in the toolbar.

When Ashraf sends a new version, replace the folder and click the reload arrow on Compound's card at
`chrome://extensions`.

## Connect

1. Click the Compound button and **Connect Google**.
2. Pick the Google account that holds your schoolwork and allow read-only Drive access.
3. Have a second account (school and personal)? Add it in the popup or under **Settings** in the side
   panel. Compound searches all of them.

The popup then shows "Indexed X of Y files" while it reads your Drive. A few hundred files take a few
minutes. It checks for changes once a day after that.

## What to expect

- Keep working as usual in Google Docs or Slides, Canvas, Word on the web, Notion or Overleaf. After a doc or
  page has been in front for 30 seconds, and every two minutes after that, Compound checks what's new
  (it stays quiet until about 75 new words). On a Canvas assignment it may offer to start a project.
- On another site (a different Canvas address, say), open the side panel and choose **read this site
  too**. Chrome asks you to allow it. Settings > **Sites** turns any site off.
- The Word desktop app can't be read. Use Word on the web.
- Most of the time it says nothing. That's on purpose.
- In a project, once you accept at least one suggestion, **build my starting draft** makes a new Google
  Doc with a section per requirement: drafts adapted from your own past work, plus steps for the new
  parts. The first time, Google asks you to let Compound create docs (it can only edit docs it created).
  The drafts are a starting point written by AI from your files: rewrite them in your own words, check
  every highlighted `[check: …]`, and follow your course's AI policy.
- When it's confident something you did before helps, a small dark card appears in the bottom-right
  corner: "you've done part of this before." with the file and one sentence on why.
  - **open** opens that file in a new tab and the side panel with the details: what carries over, what
    you'd need to change, and the passage it's based on.
  - **not useful** tells Compound it was wrong. It will be pickier about that file for you.
  - **×** or **Escape** closes it.
- At most one card per doc per hour and three a day. Turn on **quiet mode** in settings for fewer, surer
  ones.
- The side panel (popup > **Open side panel**) shows what Compound found for the doc in front, earlier
  suggestions, and a **check this page now** link if you don't want to wait (it checks the whole page,
  not just what's new).
- Compound never types anything into your docs.

## Projects

- Open a brief in Google Docs (a course assignment, a competition brief) and Compound may ask **start a
  project from this brief?** Click **start a project**, or **not a brief** and it won't ask about that doc again.
- You can also start one from the side panel's **project** tab or the projects page: upload the brief
  (PDF, Word or text), paste it, give a Google Doc link, or describe it.
- Compound lists the requirements it found. Fix, add or remove any before it looks through your past work.
  Requirements marked *inferred* weren't stated in the brief; check those.
- For each requirement you get **reuse**, **adapt** or **new**, with the past file, what carries over, what
  doesn't, the steps still yours to do and an estimate of the time it saves. Estimates are estimates.
- **use this** or **not a fit** on each. You can undo. Only the ones you use count towards time saved.
- **compare side by side** shows the past work next to the requirement.
- When you're writing a working doc linked to the project, the side panel shows which requirement it
  matches and your approved past work for it.
- Deleting a project deletes its brief text, requirements and decisions.

## Pause, exclude, delete

- **Pause**: popup > **Pause**, or side panel > **Settings** > **Pause Compound**. Nothing is read or
  checked until you resume.
- **Exclude folders**: side panel > **Settings** > **Choose folders**. Files inside are never read, and
  anything already read from them is removed.
- **Remove one Google account**: **Settings** > **Remove** next to it. Its files are deleted from Compound.
- **Delete everything**: **Settings** > **Delete all data**, type `delete`, confirm. Every file, finding,
  setting, linked account and log Compound holds about you is deleted, and its Google access is revoked.
  Then remove the extension at `chrome://extensions`.

## Reporting a problem

Message Ashraf with:

- what you were doing and what you expected;
- a screenshot of the popup or side panel (the small grey text under an error helps);
- if a card was wrong, the name of the file it suggested and why it didn't fit.

Please don't paste the text of your documents; the file name is enough.
