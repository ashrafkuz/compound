# 05. Brand and UI

Decided by the founder on Dec 13, 2026. The design canvas "Plug brand options" holds the explorations.

## Name and keyword
- **Plug.** "The plug" is the person who gets you access. Written "Plug" in sentences and "plug" in the wordmark.
- Instagram comment keyword: **PLUG**.
- Never put "Berkeley", "Cal" or other university names or marks in the brand, logo or ads without the university's written permission (UC lists "Berkeley" as a trademark).

## Logo: the Chat plug
A message bubble with two plug prongs on top: your plug texts you when something opens. Files in `brand/`:
- `plug-mark.svg` (the mark alone, Voltage colors)
- `plug-app-icon.svg` (the mark on an ink rounded square, for the PWA icon, favicon and Instagram avatar)
- `plug-lockup.svg` (the mark + "plug" wordmark; the text uses Plus Jakarta Sans ExtraBold, so outline it in a design tool before using it outside the web)

Geometry (viewBox 0 0 100 100): two prongs `rect x=36/56 y=10 w=8 h=20 rx=4`; the bubble `rect x=10 y=26 w=80 h=54 rx=20`; the tail `path M24 76 L18 94 L42 79 Z`; two text lines `rect x=27 y=44 w=46 h=7 rx=3.5` and `rect x=27 y=57 w=28 h=7 rx=3.5`. The prongs and lines are ink, the bubble and tail are Voltage yellow. On an ink background, the prongs turn paper-colored.

Minimum size: 24 px for the mark, 16 px for the favicon (drop the text lines below 24 px). Clear space: the height of one prong on every side. Don't rotate it, recolor it outside the palette, add shadows or put it on a busy photo.

These marks are concept-stage. A designer should refine the final mark before print, and a trademark search (USPTO classes 9, 35, 42) should clear the name first.

## Color: Voltage

| token | hex | job |
|---|---|---|
| `--plug-yellow` | #FFD60A | Brand accent: buttons, the logo bubble, badges, highlights |
| `--plug-ink` | #111111 | Text, dark surfaces, the app icon background |
| `--plug-paper` | #FAF8F2 | Page and email background |
| `--plug-white` | #FFFFFF | Cards on paper |
| `--plug-gray-600` | #5C5A55 | Secondary text (6.49:1 on paper) |
| `--plug-gray-300` | #D6D4CE | Borders, dividers |
| `--plug-green` | #1F7A4D | Success states: submitted, offer (white text 5.32:1) |
| `--plug-red` | #B42318 | Errors, rejected (white text 6.57:1) |
| `--plug-blue` | #1D4ED8 | Links and info (6.31:1 on paper) |

Contrast rules (WCAG 2): ink text on yellow is 13.38:1, so that's the button style. Never put yellow text on paper or white (1.33:1, fails). Yellow text on ink is fine (13.38:1). All body text must be at least 4.5:1.

Avoid: Handshake's lime, magenta and cyan; Berkeley blue and gold.

## Type
- **Display:** Plus Jakarta Sans ExtraBold (800) for the wordmark, headlines and big numbers. Letter-spacing -0.02em to -0.03em at large sizes.
- **Text and UI:** Inter 400/500/600 for body, forms, tables and email.
- Both are free under the SIL Open Font License on Google Fonts. Load them with `next/font/google`. Email uses Inter with system fallbacks.
- Scale (px): 12, 14, 16 (body), 18, 20, 24, 30, 36, 48, 64.

## Shape and layout
- Radius: 12 px for inputs and buttons, 20 px for cards, 999 px for pills (echoes the bubble).
- Spacing: 4 px base grid.
- Touch targets ≥ 44 px. Mobile-first: the review queue and the digest are mostly read on phones.
- Icons: a simple stroke icon set (Lucide), 1.75 px strokes, ink.
- No gradients, no glassmorphism, no emoji in UI chrome.

## Voice
Plug talks like a connected upperclassman friend who has done this before: plain, confident, a little playful, specific.
- Name the firm, the program and the date ("Example Capital's sophomore program opens Jan 6. You qualify.").
- Short, readable sentences without stacking dramatic one-liners.
- No hype: no "unlock opportunities", no "land your dream job", no fake urgency or countdown timers.
- Honest about limits ("This one needs an account, so you'll finish it. Your answers are ready.").
- No em dashes in product copy.

Microcopy examples:
- Empty queue: "Nothing waiting on you. Plug is still looking."
- Submitted toast: "Sent to Example Capital. Confirmation saved to your tracker."
- Needs you: "Workday needs you to make an account here. Tap to finish; every answer is filled in."
- Digest subject line: "3 new programs, 2 sent, 1 needs you"

## Key screens (build in this order)
1. Landing page: one promise line ("Your plug for internships"), a 20-second demo loop, the school email field, a "found this week" strip of real programs.
2. Onboarding (six steps, progress bar, skippable).
3. Review queue (swipe cards on mobile).
4. Feed (opens soon / open now / closing this week).
5. Tracker (Kanban and table).
6. Settings (autopilot level as a big clear selector with plain-language explanations).
7. Digest email.
8. Admin console (functional, unbranded is fine).
