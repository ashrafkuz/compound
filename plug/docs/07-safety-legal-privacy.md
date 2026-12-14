# 07. Safety, legal and privacy

These rules override every ticket. If a ticket needs one of them broken, stop and write it into `docs/08-open-questions.md`. Not legal advice: the founder confirms the legal items with a lawyer or accountant before public launch.

## 1. Hard rules for the agent

1. **Never invent anything about the student.** No experience, title, number, skill, award or quote that isn't in their records. No inferred identity, hardship or background.
2. **Work authorization, sponsorship and EEO answers come only from the student's explicit settings**, word for word. Unknown means the application goes to the queue.
3. **Never solve, bypass or outsource a CAPTCHA**, and never use stealth or fingerprint-spoofing tools to avoid bot detection.
4. **Never automate LinkedIn or Handshake**, and never automate any site whose terms forbid it. Read each ATS's and each employer careers site's terms before building its adapter; record the decision in `sources.config`.
5. **Never create accounts on employer portals for the student** without the student doing it themselves (the extension or the "needs you" flow). Never store employer-portal passwords.
6. **Never take assessments, tests or video interviews**, and never answer a question asking whether AI was used. Those always go to the student.
7. **Never use a capped application slot automatically** (firm_rules).
8. **Never submit twice** to the same requisition, and never exceed the rate limits in docs/02.
9. **Respect robots.txt**, identify the crawler with a contact email, and back off on errors.
10. **Every submission is logged** with screenshots, the answers sent, the autopilot level and the time, and is visible to the student.
11. **Kill switches** (global, per ATS, per firm, per student) are checked immediately before every submit click.
12. **No real student data in tests, seeds, logs or prompts sent to third parties beyond what the task needs.** Logs redact emails, phones and eligibility fields.

## 2. Consent
- The student is the applicant; Plug acts on their instruction. Each autopilot level shows a plain-language consent screen ("At Full autopilot, Plug will submit applications for you without asking first, except..."), and the consent is stored with a timestamp and version.
- Changing to a higher level re-asks for consent.
- The terms of service state that the student is responsible for the accuracy of their profile, and Plug is responsible for not inventing anything.

## 3. Privacy
- Collect only what matching and applying need. Demographic and eligibility fields are optional, encrypted, never used for anything but matching and EEO answers per the student's choice, never sent to analytics and never sold or shared.
- One-click data export (JSON + files) and one-click delete; deletion completes within 24 hours, including Storage files and third-party copies we control (Resend contacts, PostHog person).
- Retention: screenshots and recordings 1 year, raw inbound emails 90 days, logs 30 days.
- A plain-language privacy policy before launch. CCPA's main thresholds (about $26.6M revenue, 100,000+ California consumers' data bought/sold/shared, or 50%+ revenue from selling data) are far above Plug's scale, but follow its spirit anyway.
- LLM providers: use API settings that don't train on inputs; send only the fields a prompt needs.

## 4. Communications
- Email: CAN-SPAM (unsubscribe, sender identity, postal address).
- SMS: explicit opt-in with the exact consent language stored (TCPA); STOP/HELP handling via Twilio.
- Instagram: Meta's messaging rules (reply only to people who commented or messaged; inside the allowed window).
- Paid creator posts must carry a clear #ad / paid-partnership label (FTC endorsement guides).

## 5. Honest marketing
- No claims of guaranteed interviews or offers.
- No claims about evading AI detection.
- No invented testimonials or user numbers; no simulated panel quotes in marketing.
- No university names, logos or landmarks without permission.

## 6. Age
- Users must be 18 or older at launch (some freshmen are 17); see docs/08 for the open question.

## 7. Incident runbooks (write them in `docs/runbooks/` during phase 9)
- Wrong data sent to students (bad catalog record)
- An adapter submitted a broken or wrong application
- An employer or ATS complains or blocks Plug
- A data exposure
Each runbook: who flips which kill switch, how affected students are told within 24 hours, how it's fixed and logged.
