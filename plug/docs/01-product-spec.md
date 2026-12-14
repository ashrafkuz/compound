# 01. Product spec

## 1. The job Plug does

Students lose internships in two ways. Either they never hear about a program until after it closes, or they hear about it and never finish the application. Sophomore programs, early insight days and diversity programs are scattered across hundreds of company pages, and many open months before most freshmen and sophomores are paying attention. The forms are long and repetitive, and every one asks a slightly different short-answer question.

Plug fixes both problems. It finds everything the student qualifies for, tells them before it opens, and does the application work for them in their own voice. The student stays in control of what gets sent.

The founder's view, which the product is built around: an application the student would never have submitted is worth sending if it is accurate and sounds like them. The product therefore supports full autopilot. Guardrails exist where one bad submission can cost the student a real shot (firms that cap applications per cycle, long essays, account-gated portals).

## 2. Who it is for

- **Primary:** US college students, starting with UC Berkeley freshmen and sophomores aiming at finance, consulting and tech. A berkeley.edu (or any .edu) email is required to sign up at launch.
- **Secondary, later:** juniors and seniors (full-time recruiting), other campuses, other industries.
- **Payers:** the student (Season Pass), and sponsors who buy seats for members: clubs, first-gen programs, career centers.

## 3. Core loop

1. **Onboard once** (about 10 minutes): resume, intake form, writing samples, settings.
2. **Plug runs on a schedule** (default every day; options: every day, every other day, twice a week). Each run:
   - pulls fresh opportunities from the shared catalog (the catalog itself is refreshed daily for everyone)
   - matches them to the student and drops anything they're not eligible for
   - drafts answers for each match and fills the forms
   - submits what the autopilot level allows, and queues everything else for one-tap review
   - updates the tracker
3. **Daily digest** at 7:30am in the student's time zone (email, and SMS if opted in) listing new matches, what was submitted, what needs review, deadlines in the next 7 days and status changes.
4. **The student reviews the queue** in the app (mobile-first): approve, edit, skip or "never this firm".

## 4. Onboarding (web, mobile-first)

Sign-up by magic link to a .edu email. Then six short steps, with a progress bar. Every step except the resume can be skipped and finished later. Plug starts showing matches after step 2, so the student sees value inside the first minute.

1. **Resume upload** (PDF or DOCX, max 5 MB). Parse it with an LLM into structured fields (education, experience, leadership, skills, awards, links). Show the parsed result for the student to correct. Keep the original file for uploads to ATS forms.
2. **Basics:** school, class year, expected graduation month and year, major(s) and minor(s), GPA (optional, with an "only share if asked" toggle), location, willingness to relocate, preferred cities.
3. **What you want:** industries (finance: IB, S&T, AM, PE/VC; consulting; tech: SWE, PM, data; other), program types (early insight/diversity programs, sophomore internships, summer internships, fellowships, case competitions, scholarships, research), firms to prioritize, and firms to never apply to.
4. **Eligibility and EEO** (each optional, clearly explained, stored encrypted, used only to (a) find programs reserved for that group and (b) answer voluntary EEO questions the way the student chooses): first-generation status, gender, race/ethnicity, veteran status, disability status, LGBTQ+ identity, Pell/low-income status. Per field, the student picks how Plug answers EEO questions: "answer with this", or "decline to answer" (the default).
5. **Work authorization** (required before any submission): US citizen / permanent resident / visa type, and whether sponsorship will be needed. Plug answers these questions only from this field, word for word, and never infers.
6. **Your voice:** paste or upload 2 to 5 things the student wrote (college essays, cover letters, a personal statement, long texts or emails). Then a 3-question voice interview (short typed answers to "why this industry", "a time you led something", "something you're proud of that isn't on your resume"). These feed the humanizer (docs/04).
7. **Settings:** autopilot level, run frequency, digest channel and time, max submissions per run (default 15), per-firm cap behaviour, quiet mode during exams.

## 5. Autopilot levels

The student picks one at onboarding and can change it any time. The level applies per run; individual firms can be overridden.

| level | name | what Plug does |
|---|---|---|
| 0 | Scout | Finds and matches only. Digest and tracker. No drafting. |
| 1 | Co-pilot (default) | Finds, drafts and fills every application, then queues them. The student approves each one with one tap; Plug submits on approval. |
| 2 | Autopilot lite | Auto-submits applications with no free-text questions longer than 300 characters and no per-cycle cap. Everything else is queued. |
| 3 | Full autopilot | Auto-submits every application that passes all checks in section 6, essays included. Queues anything that fails a check. |

Whatever the level, these always go to the queue:
- firms with a per-cycle application cap (section 6.2)
- portals that need an account, a CAPTCHA or an assessment
- any draft the humanizer or the fact-checker flags
- the first application to each new firm for level 2 (the student sees one example per firm before Plug sends more)

## 6. Submission checks (all must pass for an auto-submit)

1. **Eligibility:** class year, graduation date, work authorization and location match the posting's stated requirements. Unknown counts as a fail and goes to the queue.
2. **Cap guard:** Plug keeps a `firm_rules` table of known per-cycle caps (for example, Evercore's 2028 US summer analyst program allowed two applications per candidate). If a firm is capped, Plug picks the best-fit role and queues it for the student to confirm. It never auto-uses a capped slot.
3. **Fact check:** every claim in every drafted answer must trace to the resume, the intake or the voice interview. Any unsupported claim is a hard fail (docs/04, section 5).
4. **Humanizer lint:** zero hard flags from the linter (docs/04, section 6).
5. **Form completeness:** every required field is filled from profile data or an approved answer, the resume uploaded, and the confirmation page or email captured after submit.
6. **Duplicate guard:** Plug never applies twice to the same requisition, and warns before applying to more than N roles at one firm in a cycle (N from firm_rules, default 3).
7. **Rate limit:** at most 15 submissions per student per run and 1 per firm per run, plus global per-ATS-domain rate limits (docs/02).

## 7. Discovery and the catalog

Plug keeps one shared catalog of opportunities (`programs`), refreshed daily, which every student is matched against.

**Sources, in priority order:**
1. Public ATS job-board endpoints for a curated list of companies: Greenhouse, Lever, Ashby and SmartRecruiters (public listing APIs), and Workday career sites (public listing JSON, read-only).
2. The curated early-programs registry: an admin-maintained list of sophomore, diversity and early insight programs with last year's open and close dates, eligibility and application links. It is seeded from career-center lists and the founder's research, and extended weekly.
3. Company career and program pages that have no ATS feed. These are crawled politely and extracted by an LLM into structured records.
4. Public community lists (for example the SimplifyJobs GitHub internship list), used for coverage checks and the "found first" badge. Respect each list's license and attribute it.
5. Scholarships and case competitions from public listing pages.
6. Student-submitted links ("Plug, add this"), reviewed by an admin before they go live.

**Each program record holds:** firm, title, program type, track, location(s), class years eligible, graduation window, eligibility groups (first-gen, women, URM, LGBTQ+, veteran, disability, specific schools), work-authorization rules, open date, close date, rolling flag, application URL, ATS type, requisition ID, compensation if posted, a source with timestamp, extraction confidence and a "found first" flag.

**Forecasts:** for recurring programs, Plug stores each cycle's open and close dates and predicts next year's window. Students see "Opens in about 3 weeks (opened Jan 6 last year)" and get an alert when it actually opens.

**Admin QA:** new or changed records with extraction confidence under 0.85, and any eligibility change, go to an admin QA queue before they reach students. The founder clears it each morning in year 1.

## 8. Matching

1. **Hard filters (deterministic):** class year and graduation window, work authorization and sponsorship, location and relocation, eligibility groups (only if the student opted in), excluded firms, already applied, closed.
2. **Fit score (LLM):** 0 to 100 against the student's goals, experience and stated priorities, with a one-sentence reason in the Plug voice ("Your DECA finance experience fits; they want sophomores with a finance club role.").
3. **Priority:** deadline closeness, fit, the firm on the student's priority list, "found first".
4. Matches under a fit of 40 are hidden unless the student turns on "show me everything".

## 9. The application engine

For each match the engine:
1. Opens the application in a cloud browser session (docs/02).
2. Detects the ATS and loads the adapter (Greenhouse, Lever and Ashby at M1; Workday, iCIMS, SmartRecruiters, Taleo and SuccessFactors later or through the extension).
3. Maps standard fields from the profile (name, email, phone, school, grad date, GPA if allowed, links, work authorization, EEO per the student's choice).
4. Uploads the stored resume (and a tailored resume variant, once that feature exists).
5. Reads custom questions, reuses approved answers from the student's answer bank when the question matches, and drafts new answers with the humanizer pipeline.
6. Takes full-page screenshots of the filled form.
7. Either submits (per the autopilot rules) and captures the confirmation, or saves the filled state to the review queue.
8. Writes everything to `applications` and `application_events`.

If the portal needs an account, a CAPTCHA, an assessment or a video interview, Plug does not try to get around it. It marks the application "needs you", explains why in plain words, and gives the student a one-tap link (and, later, the browser extension) to finish it themselves with every answer pre-written.

## 10. Review queue (the main screen)

A swipeable card stack on mobile and a list on desktop. Each card shows the firm, the program, the deadline, the fit reason, every drafted answer (editable inline) and a screenshot of the filled form. Actions:
- **Send** submits now.
- **Edit and send:** edits are saved to the answer bank and teach the voice profile.
- **Skip** removes it this cycle.
- **Never this firm.**
- **Regenerate an answer** with an optional instruction ("mention my DECA finals").

## 11. Tracker

A Kanban (Found, Drafted, Needs you, Submitted, Assessment, Interview, Offer, Closed) and a table view, filterable by firm, type, status and deadline.
- Each application shows its timeline: found, drafted, submitted (with screenshot), confirmation, and status changes.
- **Status updates from email:** each student gets a private forwarding address (`<handle>@in.plug.<domain>`). They set a Gmail filter to forward recruiting emails there, and Plug classifies them (confirmation, assessment invite, interview invite, rejection, offer) and moves the card. Gmail read-only OAuth is a later option (docs/08).
- **Exports:** CSV, and Google Sheets export (later), plus an .ics calendar subscription with deadlines, program open dates and interviews.

## 12. Digest and notifications

- **Daily digest email** at the student's chosen time. Sections: needs your review (count plus the top 3 cards), submitted since yesterday, new matches (with the "found first" badge), opens soon, closing in 7 days, status changes. Plain, scannable, Plug voice, every item linking to the official page and to the card.
- **SMS** (opt-in): a one-line summary with a link to the queue.
- **Instant alerts** (opt-in): a priority-firm program opened; an interview invite detected.
- **Quiet mode:** pause submissions during exams; discovery continues.

## 13. Answer bank and resume variants

- The **answer bank** stores every approved answer with its question, firm and date. Similar questions reuse and adapt banked answers before Plug writes new ones.
- **Resume variants** (phase 2): tailored versions per track (finance, consulting, tech) built from the master resume. Truthful only: reorder and re-emphasize, never invent. Each variant needs the student's approval once.

## 14. Sponsor and club features

- **Sponsored seats:** a club, first-gen program or career center buys N Season Passes and gets a redemption code or member link.
- **Club dashboard** (phase 2): deadlines that matter to members, and an aggregate, anonymous count of how many members applied to what (only if members opt in).
- **Ambassadors:** one student per club with a referral code and a free pass.

## 15. Admin console

Source health (last crawl, errors, record counts), the catalog editor and QA queue, firm_rules (caps, notes), run monitor (per student runs, failures, retries), a submission audit with screenshots, the global kill switch for auto-submit (and per ATS, per firm), user lookup for support, refunds, sponsor codes, and the AI cost dashboard.

## 16. Pricing at launch (config-driven; docs/06)

- **Free:** discovery, matching, weekly digest, tracker, and 5 drafted applications per season (Co-pilot only).
- **Season Pass $19** per 4-month recruiting season, no auto-renew: daily runs, unlimited drafting, all autopilot levels, the daily digest, SMS, the calendar feed and exports.
- **Year Pass $34.**
- **Sponsored seats:** starting ask $10 per seat for 25 or more.
- **Find-it-first guarantee:** if a Season Pass doesn't surface at least 3 eligible programs the student hadn't seen, full refund on request.
- **Founding cohort:** first 200 students free for the spring 2027 season in exchange for feedback.

## 17. Out of scope at launch

Applying through LinkedIn Easy Apply or Handshake; solving CAPTCHAs or taking assessments; full-time recruiting features (offer comparison and the like); non-US roles; a native mobile app (the PWA is enough); interview prep (a possible later add-on).
