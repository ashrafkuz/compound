# AI writing patterns: full catalog with fixes

Source: Wikipedia, "Wikipedia:Signs of AI writing" (WikiProject AI Cleanup), read in full October 2026. Every writing-relevant pattern on that page is below, with how to fix it. Wikipedia-only signs (wikitext, citation templates, edit summaries) are listed briefly at the end for completeness.

Ashraf's personal rules (no em dashes, no triads, no not-X-but-Y, no punchy one-liners, vary examples beyond NAWA) are in SKILL.md and take priority over anything here.

## Contents

1. Content patterns
2. Language and grammar
3. Style and formatting
4. Chatbot residue
5. Punctuation and rhythm
6. Signs of human writing (what to aim for)
7. Things that are NOT tells (leave them alone)
8. Wikipedia-only signs (reference)

---

## 1. Content patterns

### 1.1 Inflated significance, legacy, and broader trends
Phrases: stands/serves as, is a testament/reminder, a crucial/pivotal/vital/significant/key role or moment, underscores/highlights its importance, reflects broader, symbolizing its ongoing/enduring/lasting, contributing to the, setting the stage for, marking/shaping the, represents/marks a shift, key turning point, evolving landscape, focal point, indelible mark, deeply rooted, "this distinction is important because..."

AI attaches importance to arbitrary details, places the subject inside vague "debates" or "public discussions," and sometimes opens with a hedge that the topic is minor before praising it anyway. In newer output it editorializes about why a nuance matters.

Fix: state the fact and stop. If importance is real, show it with a number or a consequence.
- Before: "The club's founding in 2021 marked a pivotal moment, reflecting a broader shift toward student entrepreneurship."
- After: "I started the club in 2021 with six members; by spring it had 40 and two funded projects."

### 1.2 Canned emphasis on notability and media coverage
Phrases: independent coverage, local/regional/national media outlets, trade publications, cited/featured/profiled in, written by a leading expert, active social media presence, was identified by.

AI proves importance by listing where something was covered and what kind of outlet it was, while saying almost nothing about what the coverage reported.

Fix: name the outlet only if useful, and say what it actually said or why it matters.
- Before: "The project has been featured in several regional media outlets and maintains an active social media presence."
- After: "The Riverside Gazette ran a piece on the tutoring program in March." (Invented example; use only facts the user actually gave.)

### 1.3 Superficial -ing analysis
Phrases: highlighting/underscoring/emphasizing..., ensuring..., reflecting/symbolizing..., contributing to..., cultivating/fostering..., encompassing..., enhancing..., valuable insights, align/resonate with.

A present-participle phrase tacked onto the end of a sentence to comment on its own significance. Sometimes attributed to a named source who never said it.

Fix: delete the tail, or turn it into its own sentence with real content.
- Before: "She translated the materials into Arabic, ensuring accessibility and fostering a sense of belonging."
- After: "She translated the materials into Arabic, so the parents at the mosque could read them."

### 1.4 Promotional, brochure tone
Words: boasts a, vibrant, rich, profound, enhancing, showcasing, exemplifies, commitment to, natural beauty, nestled, in the heart of, groundbreaking, renowned, featuring, diverse array.

AI drifts into ad copy or travel-guide prose even when asked to be neutral, and writes about people and companies like a press release. Cultural topics get constant reminders of their "rich heritage."

Fix: plain description. "Has" instead of "boasts." Facts instead of adjectives.

### 1.5 Vague connection or association
Phrases: in connection with/to, connected with/to, in association with, associated with, particularly/widely associated.

AI hedges a direct relationship into a vague link: "was associated with leadership of ExampleCorp" instead of "was CEO of ExampleCorp."

Fix: state the actual relationship and role.

### 1.6 Vague attributions and overgeneralized opinion
Phrases: industry reports, observers have cited, experts argue, some critics argue, several sources/publications (when there are one or two), "such as" before a list that is actually complete.

Fix: name who said it, or own the claim yourself, or cut it. Don't imply a list is a sample when it's everything.

### 1.7 Formulaic "challenges and future prospects" ending
Pattern: "Despite its [praise], X faces several challenges..." then a vaguely upbeat closing or speculation about initiatives that "could" help. Headings like "Challenges and Legacy," "Future Outlook."

Fix: if challenges are relevant, name the specific one and what's being done. Don't close on generic optimism.

### 1.8 "X and Y" headings, especially "Awards and recognition"
Fix: use a specific, sentence-case heading, or no heading in short pieces.

---

## 2. Language and grammar

### 2.1 AI vocabulary
These exact words are overused by models (synonyms are not; only the listed words are tells). Avoid them, especially in clusters, since where there's one there are usually more.

By era, per the page:
- 2023 to mid-2024: Additionally (sentence opener), boasts, bolstered, crucial, delve, emphasizing, enduring, garner, intricate/intricacies, interplay, key (adjective), landscape (abstract), meticulously, pivotal, underscore (verb), tapestry (abstract), testament, valuable, vibrant
- Mid-2024 to mid-2025: align with, bolstered, crucial, emphasizing, enhance, enduring, fostering, highlighting, pivotal, showcasing, underscore, vibrant
- Mid-2025 to mid-2026: emphasizing, enhance, highlighting, showcasing, plus the notability phrases in 1.2
- Mid-2026 onward: challenge, clearer, dependable, echoed, foster, leverage, matters, multifaceted, practical, prioritize, quietly, steady, universally (with heavy comma/period use and sentences held to about 8 to 20 words)
- Also listed: deep dive, robust, meticulous, showcase, highlight (as a verb)
- Grok-specific: causal, empirical, correlate, underscore

Context counts: "underscore" for a literal underline, or "key" for a physical key, is fine.

### 2.2 Avoiding plain "is," "are," "has"
Phrases: serves as, stands as, marks, functions as, operates as, represents, boasts, features, maintains, offers, refers to (in an opening definition), "ventured into politics as a candidate" (was a candidate), "began his career as" (was).

Fix: use "is," "was," "has." It reads more human, and studies show AI copyedits strip these words out.
- Before: "The lab serves as the department's main research space and features four workstations."
- After: "The lab is the department's main research space. It has four workstations."

### 2.3 Negative parallelisms
Forms:
- Not just X, but also Y / Not only... but... / It is not just..., it's...
- Not X, but Y / It's not..., it's... / No..., no..., just...
- Y rather than X (reversed form, common in recent output)
- Across sentences: one sentence sets up an expectation, the next says "however" and pivots to the "real" story.

These sound like the writer is correcting a misconception nobody had. Ashraf bans all of them.

Fix: state the positive claim alone.
- Before: "This wasn't just a fundraiser; it was a movement."
- After: "The fundraiser brought in $4,200 and 30 new volunteers."

### 2.4 Treating a list or generic title as a proper noun
In an opening line, defining a topic label ("List of X refers to...") as if it were a real-world thing. Fix: open with the subject itself.

### 2.5 Rule of three
"Adjective, adjective, and adjective," or "short phrase, short phrase, and short phrase," used to make shallow analysis look complete. Strongest tell where nobody would bother with flourish. Ashraf bans triads entirely.

Fix: pick the one or two items that are true and specific, or give four with real content, or rewrite as separate sentences of different shapes.

### 2.6 Elegant variation (synonym cycling)
Older models were penalized for repeating words, so they cycle synonyms: "the artist... the creator... the visionary... the painter." Fix: repeat the plain noun or use a pronoun.

---

## 3. Style and formatting

- **Title Case in headings.** Use sentence case.
- **Overuse of bold.** Bolding phrases mechanically, "key takeaways" style. Use bold rarely or not at all.
- **Inline-header vertical lists.** Bullets that begin with a bold label and a colon ("**Leadership:** Led a team of..."). Write bullets as plain sentences, or use prose.
- **Heading errors.** Repeating the title as the first heading; skipping heading levels; too many top-level headings; headings that contain only subheadings and no text.
- **Emoji as formatting.** Emoji in front of headings or bullets.
- **Unnecessary small tables.** A three-row table that should be a sentence.
- **Curly quotes and apostrophes** (“ ” ‘ ’), or a mix of curly and straight. Use straight quotes.
- **Canned layouts.** "About Me / My Interests / Let's Connect!" style sections, LinkedIn-ish structure.

Keep the form he gave you. Don't turn a paragraph into bullets or add headings to a short answer.

---

## 4. Chatbot residue

### 4.1 Collaborative communication left in the text
Phrases: Certainly!, Of course!, You're absolutely right!, Great question, I hope this helps, Would you like..., is there anything else, let me know, more detailed breakdown, here is a..., "a Wikipedia-style article."

### 4.2 Hedging disclaimers about sources and usage
Phrases: while specific details are limited/scarce, not widely available/documented/disclosed, in the provided/available sources, based on available information, [claim] should be treated as X rather than Y, does not by itself establish..., "maintains a low profile," "keeps personal details private."

### 4.3 Placeholders
[Your Name], [Company], (add link here), dates like 2025-xx-xx. Fill them with real details or ask Ashraf for the missing fact; never leave a bracket in finished text.

### 4.4 Customer-service register (common in emails and comments)
"I hope this message finds you well," "I am writing to...," "I understand your concern," "I have carefully reviewed," "I apologize for any inconvenience this may have caused," "If there are specific issues, please point them out and I will try to resolve them," "Dear [Team]."

Fix: open with the actual point. "Hi Professor Lee, I'm in your Tuesday section and had a question about problem 3."

### 4.5 Older tells (rarer now, still avoid)
- Knowledge-cutoff lines ("as of my last update")
- Didactic disclaimers: it's important/crucial to note/remember/consider, worth noting, may vary
- Summary closers: In summary, In conclusion, Overall, and paragraphs that end by restating their own point
- Refusals: "As an AI language model," "I cannot..., but I can..."
- Abrupt cut-offs mid-thought

---

## 5. Punctuation and rhythm

- **Em dashes.** Historically the most notorious tell (especially spaced " — " in punchy clauses). Ashraf bans them completely.
- **The new flip side.** Since about September 2026, many models are tuned to never use em dashes, and the result is text that uses only commas and periods in a monotone rhythm. The page notes this is now its own AI sign. So vary punctuation naturally: parentheses for asides, a colon before an explanation or list, a semicolon between related clauses, a question now and then.
- **Uniform sentence length.** The newest models hold sentences to roughly 8 to 20 words. Mix lengths: let some sentences run long with a subordinate clause, and keep others short, without stacking short ones for drama (his rule 4).

---

## 6. Signs of human writing (aim for these)

The page lists constructions that are more common in human Wikipedia writing than in AI text:
- Simple "is/has" phrases: there is a, it has a
- Plain verbs instead of stiff or euphemistic synonyms: wrote/authored, moved/relocated, used/utilized, tried/attempted, died/passed away
- Superlative or definite statements where true: one of the best, is the only, was the first
- Qualifiers and intensifiers: very, perhaps, tends to
- Isolated wordy constructions: as a result of, in order to, all of the, a part of, the fact that

General: concrete specifics, named people and numbers, claims the writer could explain if asked.

---

## 7. Things that are NOT tells (leave them alone)

The page calls these ineffective indicators. Don't strip them out of his voice:
- Correct grammar
- A mix of casual and formal register, or "clinical" plus "emotional" in one piece
- Prose that just feels bland
- Formal or academic vocabulary in general (only the specific listed words are tells)
- Transition words on their own (only "Additionally," "Consequently," "Notably" as formulaic openers are suspect)
- Missing citations

---

## 8. Wikipedia-only signs (reference)

Not relevant to ordinary writing, listed so the catalog is complete:
- Markdown inside wikitext (asterisk bold, # headings, Markdown links, --- dividers, fenced ```wikitext blocks)
- Broken wikitext and chatbot citation artifacts: contentReference, oaicite, turn0search0 (ChatGPT); [cite: 1], start_span (Gemini); grok_card (Grok); lenticular brackets and dagger symbols (DeepSeek); attached_file, ppl-ai-file-upload (Perplexity); :::writing
- Nonexistent categories and templates
- Citation problems: dead links, invalid DOIs/ISBNs, DOIs pointing to unrelated papers, book citations without pages, odd reference use, utm_source=chatgpt.com, named references never used
- Talk-page comments with fake policy shortcuts, titled sections, dismissing AI concerns as speculation
- Edit summaries that recite guideline compliance (refined, streamlined, improved neutrality/clarity/flow, encyclopedic tone), mention what was preserved or avoided, stress "sourced" content, list template parameters, or announce they addressed reviewer feedback
- Sudden shifts in writing style or English variety; "submission statements" to reviewers; drafts with pre-placed decline or maintenance templates; canned user pages; permissions gaming; a noted pro-authoritarian lean in some models
