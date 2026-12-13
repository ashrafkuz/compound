# Compound brand kit

Version 1, Dec 12, 2026. This formalises the look from the designathon screens and Adam's build brief. `brand-sheet.png` shows everything on one page. `tokens/tokens.json` is the source of truth for code.

## Name

Working name: **Compound**. Keep it for the friends trial. Before any public launch, finish these checks yourselves. I ran no register or registrar searches.

- **Trademark:** search "Compound" at https://tmsearch.uspto.gov in Class 9 (downloadable software, which covers a Chrome extension) and Class 42 (software as a service). As far as I know, the name is already used by a crypto lending protocol and a wealth-management firm, so expect conflicts and a weak mark. A lawyer confirms it, and nothing is registered until you register it. This is not legal advice.
- **Domain:** check `compound.study`, `usecompound.com`, `getcompound.app` and `compoundwork.com` at a registrar.
- **Handles:** check Instagram, TikTok, X and YouTube for `@usecompound` or `@compound.study`.
- **Fallback names** if the search goes badly: Priorwork, Carryover.

## Promise, tagline, voice

**Promise:** Compound shows you what you've already done, and it never writes it for you.

**Tagline options**
1. "You've done part of this before." (recommended; it is true even on days when only one thing matches)
2. "Start with what you've already done."
3. "Never start from zero." (the designathon line; it overpromises when nothing matches)

**Voice**

| Trait | Do | Don't |
|---|---|---|
| Plain | "your old deck", "this file" | "intellectual assets", "foundations" |
| Honest | "Nothing useful found for this section." | "Great news!" when the match is weak |
| Specific | "ECON 210, Problem set 4, page 2" | "a relevant document" |
| Quiet | One sentence in a notification | Exclamation marks, emoji, streaks |

Rewrite example. Before: "Compound surfaces relevant foundations to accelerate your workflow." After: "Compound found your ECON 210 problem set. The market sizing method fits this section."

**Words for the interface:** Reuse, Adapt, New work, Insight, Check first. Sentence case everywhere. No all-caps labels.

## Logo

Files are in `logo/` (SVG, text converted to outlines, so no font is needed) and `icons/` (PNG at 16, 32, 48 and 128 px for the Chrome extension).

| File | Use |
|---|---|
| `wordmark-on-dark.svg` | Default. Off-white wordmark, lime period. |
| `wordmark-on-light.svg` | On paper or white. All ink, period included, because lime fails contrast on light backgrounds. |
| `wordmark-on-dark-with-background.svg` | When you need the dark tile included. |
| `wordmark-one-colour-white.svg` | Over photos or video. |
| `icon.svg` | App icon: "c" and lime dot on the dark tile. |
| `icon-lime.svg` | Alternate for social avatars. |
| `icon-paused.svg` and `icons/icon-paused-*.png` | Toolbar icon when Compound is paused. |

Rules
- The wordmark is always lowercase with the period.
- Clear space on every side equals the height of the "o".
- Minimum width: 80 px for the wordmark, 16 px for the icon.
- Do not recolour the period to the other status colours, stretch the mark, add effects or set the wordmark in another typeface.

The logo is an original mark set in Instrument Serif. Treat it as a first version that a designer can refine.

## Colour

| Token | Hex | Job | Contrast on background #141410 |
|---|---|---|---|
| bg | #141410 | App background | |
| surface | #191A16 | Cards and panels | |
| surface-raised | #20211C | Selected or hovered surfaces | |
| text | #F4F2E9 | Headlines and body | 16.5 : 1 |
| text-secondary | #A6A69D | Supporting text | 7.5 : 1 |
| border | #30312B | Decorative dividers only | 1.4 : 1 |
| border-strong | #6B6C63 | Input and button outlines | 3.5 : 1 |
| accent / reuse | #D8F83D | Primary button, Reuse, the logo period | 15.3 : 1 |
| adapt | #8584F6 | Adapt | 5.8 : 1 |
| new | #FF754C | New work | 7.0 : 1 |
| insight | #F35AA4 | Cross-subject insight | 6.0 : 1 |
| review | #F4C85A | "Check first" warnings | 11.7 : 1 |

All text colours pass WCAG AA (4.5 : 1) on the three dark surfaces. Dark ink (#141410) on each status colour also passes, at 5.8 : 1 or better, so pills use dark text on a filled colour.

Rules
- Lime is for the single main action on a screen, Reuse, and the logo period. Nothing else.
- Status colours always come with their word. Colour alone never carries meaning.
- `border` is too faint to mark the edge of a control. Use `border-strong` for anything the user must see to operate.
- None of the status colours pass on white (1.2 to 3.2 : 1). On light backgrounds use ink text and keep colour to fills.
- Compound's interface stays dark even inside Google Docs. The notification card is a dark card floating on the white page.

## Type

| Role | Face | Where to get it | Licence |
|---|---|---|---|
| Display | Instrument Serif, Regular and Italic | https://fonts.google.com/specimen/Instrument+Serif | SIL Open Font License |
| Text and interface | Inter, 400 / 500 / 600 | https://fonts.google.com/specimen/Inter | SIL Open Font License |

Bundle both font files inside the extension. A Manifest V3 extension should not load fonts from a remote server.

Scale

| Token | Size / line height | Face | Use |
|---|---|---|---|
| display-xl | 56 / 1.05 | Instrument Serif | Landing headline |
| display-l | 40 / 1.05 | Instrument Serif | Page titles |
| display-m | 28 / 1.1 | Instrument Serif | Card headlines, the notification title at 24 |
| title | 20 / 1.3 | Inter 600 | Section titles |
| body | 15 / 1.5 | Inter 400 | Body |
| small | 13 / 1.5 | Inter 400 or 600 | Pills, buttons, metadata |
| caption | 12 / 1.4 | Inter 400 | Footnotes |

Rules
- Two typefaces only. Adam's brief suggests IBM Plex Mono for metadata; I recommend leaving it out and using Inter with tabular figures (`font-feature-settings: "tnum"`) for numbers. A third face plus spaced capitals is one of the most recognisable AI-template looks.
- Headlines in sentence case, at most two lines.
- Italic serif only for a file or project title inside a headline.

## Layout and components

- **Spacing:** 4, 8, 12, 16, 24, 32, 48, 64 px.
- **Radius:** 8 (inputs), 12 (small cards), 16 (cards and panels), pill (buttons and status pills).
- **Borders:** 1 px. Avoid nesting bordered boxes more than one level deep.
- **Shadow:** only on things that float over a page (the notification card, menus): `0 8px 32px rgba(0,0,0,0.35)`.
- **Buttons:** primary is a lime pill with ink text; secondary is a pill with a `border-strong` outline. One primary per view.
- **Status pill:** filled status colour, ink text, 13 px semibold.
- **Requirement bar:** one horizontal bar split into Reuse, Adapt and New work by count, with the counts written beside it.
- **Notification card:** 380 px wide, bottom right of the doc, `surface` fill, 16 px radius, float shadow. Small wordmark, serif title, file name in semibold, one sentence, then Open and Not useful. A close control in the corner.
- **Side panel:** 360 to 400 px wide, `bg` fill, sections separated by space before borders.
- **Motion:** 120 to 200 ms, ease `cubic-bezier(0.2, 0, 0, 1)`. The card fades and rises 8 px on entry. Nothing loops. Respect `prefers-reduced-motion`.
- **Icons:** Lucide (https://lucide.dev), 1.5 px stroke, 16 or 20 px. Confirm its licence before shipping.
- **Halftone dot motif:** at most one per screen, in empty states and the landing hero only. Never behind text or controls.

Avoid: gradients, glass blur, glows, emoji, gamified streaks, charts where a sentence would do, more than one notification on screen.

## First five touchpoints

1. **Chrome toolbar icon and popup:** icon, "Compound is on", indexing progress, Pause.
2. **First-run screen:** "Compound reads your Drive files and the doc you have open. Only you can see what it finds." Then one button: Connect Google.
3. **First notification:** "You've done part of this before." with the file name and one sentence.
4. **"Nothing found" state in the side panel:** "Nothing useful for this doc yet. Compound will stay quiet until it finds something."
5. **Reply to the first complaint:** thank them, say what Compound read and why it matched, fix or mute that source the same day.

## Files in this kit

```
brand-sheet.png
Compound Brand Kit.md
logo/      7 SVG files
icons/     8 PNG files (normal and paused, 16 to 128 px)
tokens/    tokens.json, tokens.css
```
