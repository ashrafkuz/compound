# 06. Growth and monetization

## 1. Plans (config in `packages/core/config/plans.ts`; prices are a test, not final)

| plan | price | what you get |
|---|---|---|
| Free | $0 | Discovery and matching, weekly digest, tracker, 5 drafted applications per season (Co-pilot only) |
| Season Pass | $19 once for a 4-month recruiting season, no auto-renew | Daily runs, unlimited drafting, every autopilot level, daily digest, SMS, calendar feed, exports |
| Year Pass | $34 | Season Pass for both seasons |
| Sponsored seat | starting ask $10/seat for 25+ seats ($8 for 100+) | A Season Pass paid for by a club, first-gen program or career center |

- **Find-it-first guarantee:** at least 3 eligible programs the student hadn't seen, or a full refund on request, no proof demanded.
- **Founding cohort:** the first 200 students before Feb 15, 2027 get the spring 2027 pass free in exchange for a 10-minute feedback call.
- **Price test:** $19 vs $29 per season, split by club or creator link (not randomly per visitor). $29 wins if it converts at more than two-thirds of $19's rate.

The founder-pack research behind these numbers is in `docs/research/founder-pack-business-plan.md`. In that research's simulated buyer panel, students wanted the free tier and pointed to clubs paying, which is why sponsored seats exist.

## 2. Instagram comment-to-DM funnel (the main launch channel)

The founder's plan: pay AI-tool creators on Instagram (and student/career creators) to post a short reel showing Plug. Viewers comment PLUG and receive the link by DM.

**What to build:**
1. **Creator landing pages:** `/ig/[creator]` with the creator's name, a 20-second demo, the school email field and a creator code stored on signup. The default page is `/ig`.
2. **DM automation:** use a Meta-approved comment-to-DM tool (ManyChat or similar) on Plug's own Instagram account; creators use the same tool on theirs with Plug's link and their UTM. The DM is short: "Here's your plug: <link>. Sign up with your school email and it starts looking tonight."
3. **Attribution:** UTM params + creator code → `referrals`; PostHog funnel: link click → landing → email entered → verified → onboarding done → first match viewed → first application sent → paid.
4. **Reel asset kit** for creators (a `/press` page): logo files, 3 screen recordings (finding programs, the review queue, the digest), approved claims, the required #ad disclosure line.

**Approved claims for creators:** what the product does, the price, the free tier. **Not allowed:** guaranteed interviews or offers, "beats AI detectors", "applies to 1,000 jobs", invented user results, or any university's name or logo.

**The test (launch week):** one AI-tool creator and one student/career creator, about $200 to $400 each, each with their own keyword and link. Judge on cost per verified .edu signup and cost per activated student (finished onboarding and got a first match). Keep the cheaper channel and scale it.

## 3. Campus channels
- **Club info sessions:** a 10-minute demo at club meetings, QR signup, then the sponsor ask.
- **Ambassadors:** one upperclassman per club with a referral code and a free pass.
- **Sponsor sales:** a one-page sponsor sheet (PDF from the marketing site) for club officers and the first-gen program.

## 4. Referrals
Every student gets a link. When a friend signs up and finishes onboarding, both get 7 extra days of Season Pass (or 7 days free for free-tier users). Capped at 10 referrals per student per season to avoid farming.

## 5. Lifecycle emails (Resend)
- Welcome (what happens tonight, how to set up email forwarding)
- Day 2: "Here's what Plug found" (first matches)
- Day 5: the queue nudge if items are waiting
- Season start: "What opens this month" forecast
- Season end: recap (applied, interviews, offers) + Year Pass offer
Every email has an unsubscribe link and a physical mailing address (CAN-SPAM).

## 6. Metrics (PostHog dashboards, reviewed weekly)

| metric | target | change something if |
|---|---|---|
| Verified signups per week | set per campaign | below plan two weeks running |
| Onboarding completion | ≥ 60% | under 40% |
| Time to first match | < 2 minutes | over 10 minutes |
| Drafts approved without edits | ≥ 75% | under 50% |
| Submissions per active student per week | 5+ in season | under 2 |
| Digest open rate | ≥ 40% | under 30% |
| Free to paid (in season) | measure; no target yet | - |
| Cost per verified signup by creator | lowest wins | - |
| Refund (guarantee) rate | < 10% | over 15% |

## 7. Analytics events (no sensitive fields in any payload)
`signup_started`, `email_verified`, `onboarding_step_completed{step}`, `resume_parsed`, `autopilot_level_set{level}`, `match_viewed`, `draft_created`, `draft_edited`, `application_queued{reason}`, `application_submitted{ats, autopilot_level}`, `needs_you_resolved`, `digest_opened`, `checkout_started{plan}`, `checkout_completed{plan}`, `refund_requested`, `referral_redeemed{source}`.
