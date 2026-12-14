# 08. Open questions

Each has a default so the build doesn't stall. Ashraf decides; update this file when he does.

| # | question | default until decided |
|---|---|---|
| 1 | Domain and Instagram handle for Plug (plug.com and most short variants are taken) | Use the `APP_URL` env var; placeholder `plug.example` |
| 2 | Trademark search for "Plug" in classes 9, 35, 42 | Build anyway; don't print merch or pay for ads until cleared |
| 3 | Business entity (sole proprietor vs California LLC with the $800/yr minimum tax) | Accountant call before taking payments |
| 4 | Minimum age | 18+ at launch; ask a lawyer about 17-year-old freshmen with parental consent |
| 5 | Status tracking: forwarding alias vs Gmail read-only OAuth (restricted scope needs Google verification and a security assessment) | Forwarding alias |
| 6 | Browser sessions: Browserbase vs self-hosted Chromium | Browserbase for M1 (recordings help debugging) |
| 7 | Free tier size (5 drafted applications per season) and the price test ($19 vs $29) | As in docs/06 |
| 8 | Which ATS terms allow automated submission by the applicant's own agent | Check each before enabling its adapter in production; Greenhouse, Lever and Ashby first |
| 9 | Whether Plug discloses AI help to employers (for example a note in the application) | Never answer "did you use AI" automatically; always queue it; no disclosure note by default |
| 10 | Which creators to test (an AI-tool creator plus a student/career creator) | Ashraf picks after getting quotes |
| 11 | Campus #2 and when | After M1 and one paid season at Berkeley |
| 12 | Sponsor price ($10/seat for 25+) | Test with 3 clubs and one first-gen program |
| 13 | SMS cost ceiling | SMS off by default; opt-in only |
| 14 | Founder time (QA queue each morning) | ~20 minutes a day; automation sends only high-confidence records if QA is skipped |
