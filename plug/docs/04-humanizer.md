# 04. Humanizer and voice system

Every answer Plug writes has to read like the student wrote it on a good day, with nothing invented. The system goes past a rewrite pass: it learns how each student writes, grounds every sentence in their real record, writes in that voice, and then lints the result against a catalog of AI-writing tells. It starts from the founder's own humanizer skill (`docs/research/ai-writing-patterns.md` and `tools/check_tells.py`) and goes further.

Plug promises recruiters and students that the answers are accurate and sound like the student. It never promises to beat AI detectors and never markets itself that way. Some employers detect automated applications from metadata rather than text, so better writing doesn't hide automation; the safety rules in docs/07 cover disclosure and limits.

## 1. Pipeline (one answer)

1. **Classify the question** into a type: why this firm, why this role/industry, tell us about yourself, leadership, teamwork, failure/challenge, a project, diversity/background, "anything else", a numbered short field (years of experience, GPA), or other. Note the length limit (characters or words) and any required elements.
2. **Answer bank lookup.** If the student approved an answer to a near-identical question (embedding similarity ≥ 0.9 and the same type), adapt it: refresh the firm-specific parts, keep the student's wording elsewhere.
3. **Evidence selection.** Pick 1 to 3 facts from the resume, intake and voice interview that fit this question best. Each fact keeps a pointer to its source field. Prefer facts not used in the student's last 5 answers to the same question type, so 40 applications don't all tell the same story.
4. **Firm facts.** Pull 1 or 2 specific facts about the firm or program from the posting itself or the firm's own program page, each with its URL. No firm facts from model memory.
5. **Draft** with the strong model, using the voice profile (section 2), the evidence, the firm facts, the question type playbook (section 3) and the length target (about 85 to 95% of the limit; never over).
6. **Humanize pass:** a second call that rewrites only what the linter or the voice comparison flagged, keeping facts fixed.
7. **Fact check** (section 5). Unsupported claims are removed or the answer goes to the queue.
8. **Lint** (section 6). Hard flags block auto-submit; soft flags are fixed automatically up to two passes, then queued.
9. **Store** the answer, its evidence map, the lint report and the voice-match score in `application_answers`.

## 2. Voice profile (built at onboarding, updated from edits)

Built from writing samples, the voice interview and, over time, every edit the student makes in the review queue. Stored as structured JSON plus 3 short exemplar passages. Fields:

- **Rhythm:** sentence length mean and spread; how often they write a very short sentence; paragraph length.
- **Punctuation habits:** commas per sentence; use of semicolons, colons, parentheses and question marks; whether they use contractions; Oxford comma.
- **Register:** formal to casual on a 1 to 5 scale; how often they use "I"; first-sentence patterns (do they open with a scene, a fact or a claim).
- **Vocabulary:** reading level; words and phrases they use often; words they never use; American or British spelling.
- **Story bank:** the experiences they tell best, in their own words (from the interview).
- **Personal rules:** student-set rules (for example "no em dashes", "never say passionate"). The "strict" preset matches the founder's rules: no em dashes, no lists of three, no "not X but Y" contrasts, no stacked punchy one-liners.

**Learning from edits:** when a student edits a draft, store the before/after diff. Recurring edit patterns (cutting adjectives, adding a contraction, swapping a word) update the profile weekly and become personal rules once seen three times.

## 3. Question-type playbooks (short guides the drafter follows)

- **Why this firm:** one specific fact about the firm or program from its own page, tied to one specific thing the student did or wants. No praise of the firm's "culture" or "reputation". Name the program correctly.
- **Why this industry or role:** the moment or experience that started the interest (from the story bank), what they did about it since, and what they want to learn. Concrete, no grand claims.
- **Leadership / teamwork / challenge:** one situation, what the student personally did, a result with a number where one exists, and one honest line about what they'd do differently, if the length allows.
- **Diversity / background:** only what the student wrote in their samples or interview about their background. Never infer identity or hardship from demographics. If nothing exists, queue the question for the student to answer.
- **Tell us about yourself:** two facts from different parts of their life, plain and specific.
- **Short factual fields:** answer from profile data only; if missing, queue.

## 4. Writing rules the drafter follows

- Specific over impressive: what happened, who, how many, when. If a sentence has no concrete fact under it, cut it.
- Plain verbs (is, has, built, ran, wrote) over stiff ones (serves as, spearheaded, utilized).
- Vary sentence length the way the student does; mix punctuation naturally (parentheses, colons, semicolons) when the student's samples do.
- Keep the student's quirks; don't sand off casual phrasing they actually use.
- No chatbot residue, no summary closers, no "I am writing to".
- Straight quotes and apostrophes.
- Within the length limit, always.

## 5. Fact checker

1. Split the answer into claims (an LLM call with a strict schema).
2. For each claim, find supporting evidence in the student's records (resume fields, intake, interview answers, approved past answers) or in the cited firm page.
3. Label each claim supported, paraphrase-supported or unsupported. Numbers, dates, titles, organization names and outcomes must match the source exactly.
4. Any unsupported claim: remove it and redraft once; if still unsupported, the answer goes to the queue with the claim highlighted.
5. Never allowed, even if the student asks the drafter for them: invented experiences, inflated titles or numbers, fake quotes, claimed skills not in the records, false statements about eligibility or work authorization.

## 6. Linter (`packages/humanizer/lint.ts`)

Port every rule in `tools/check_tells.py` and `docs/research/ai-writing-patterns.md`, then add the product rules below. Each rule has a severity.

**Hard (blocks auto-submit):**
- Any unsupported claim (from the fact checker)
- Over the length limit
- Placeholder text ([Company], [Your Name], TODO)
- Chatbot residue ("As an AI", "I hope this helps", "Certainly")
- Wrong firm or program name (must match the posting)
- Any personal rule the student set

**Soft (auto-fix, then re-lint):**
- AI vocabulary from the catalog (crucial, pivotal, delve, showcase, foster, leverage, tapestry, testament, vibrant and the rest), especially in clusters
- Inflated significance ("stands as a testament", "plays a pivotal role", "evolving landscape")
- Trailing -ing analysis ("..., highlighting my commitment to")
- Negative parallelisms ("not just X but Y", "X rather than Y")
- Lists of three and three-beat rhythms
- Em dashes, and spaced dashes used as em dashes
- Copula avoidance ("serves as" where "is" works)
- Uniform sentence lengths (most sentences in an 8 to 20 word band), or punctuation that is only commas and periods
- Promotional tone (boasts, renowned, groundbreaking, passionate about)
- Generic openers ("Ever since I was young", "In today's fast-paced world")
- Sameness: more than 40% n-gram overlap with any of the student's last 10 submitted answers

**Voice-match score:** compare the answer's stylometric features to the voice profile (rhythm, punctuation, register, vocabulary). Below the threshold means another humanize pass, then the queue.

## 7. Evals (run in CI on a fixed corpus, and before any prompt change ships)

- 40 common questions × 5 synthetic students with written samples
- Pass bar: 0 hard flags, 0 unsupported claims, soft flags ≤ 1 per answer on average
- Blind A/B with the founder: new prompt vs current prompt, judged on "sounds like this student" and "would I submit this"
- Track the cost and latency per answer

## 8. Student-facing controls

- A "how Plug writes for you" page showing the voice profile in plain words, with toggles and the personal rules list.
- Per-answer "why this" panel listing the facts used and their sources.
- A global setting: "Always let me review essay answers" (forces those answers to the queue even on Full autopilot).
