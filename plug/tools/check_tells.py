#!/usr/bin/env python3
"""Scan text for AI-writing tells (Wikipedia "Signs of AI writing" + Ashraf's rules).

Usage:
    python check_tells.py draft.txt
    echo "some text" | python check_tells.py

Prints each flag with its line number and the matching snippet, then a summary.
Flags are prompts for judgment, not automatic errors: a word like "key" is fine
when it means a physical key. Exit code is 0 when nothing is flagged, 1 otherwise.
"""

import re
import statistics
import sys

AI_WORDS = [
    # 2023 to mid-2024
    "additionally", "boasts", "boast", "bolstered", "bolster", "crucial", "delve", "delves",
    "delving", "emphasizing", "emphasising", "enduring", "garner", "garnered", "intricate",
    "intricacies", "interplay", "meticulous", "meticulously", "pivotal", "underscore",
    "underscores", "underscoring", "tapestry", "testament", "valuable", "vibrant",
    # mid-2024 to mid-2026
    "align with", "aligns with", "aligned with", "enhance", "enhances", "enhancing", "enhanced",
    "foster", "fosters", "fostering", "fostered", "highlight", "highlights", "highlighting",
    "highlighted", "showcase", "showcases", "showcasing", "showcased", "robust", "deep dive",
    # mid-2026 onward
    "challenge", "challenges", "clearer", "dependable", "echoed", "echoes", "leverage",
    "leveraging", "leveraged", "matters", "multifaceted", "practical", "prioritize",
    "prioritizing", "prioritized", "quietly", "steady", "steadily", "universally",
    # Grok
    "causal", "empirical", "correlate",
]

KEY_ADJ = re.compile(r"\bkey\s+(?:role|moment|factor|player|part|takeaway|insight|figure|turning|component|aspect|driver|area|theme)s?\b", re.I)
LANDSCAPE_ABSTRACT = re.compile(r"\b(?:evolving|changing|shifting|political|digital|competitive|business|media|cultural|educational|tech|startup)\s+landscape\b", re.I)

PHRASES = {
    "significance/legacy inflation": [
        r"\bstands? as\b", r"\bserves? as\b", r"\bis a testament\b", r"\ba testament to\b",
        r"\bis a reminder\b", r"\b(?:crucial|pivotal|vital|significant|key) (?:role|moment)\b",
        r"\breflects? (?:a )?broader\b", r"\bsymboli[sz]ing\b", r"\bsetting the stage\b",
        r"\bmark(?:s|ed|ing)? a (?:shift|turning point|milestone)\b", r"\bturning point\b",
        r"\bevolving landscape\b", r"\bfocal point\b", r"\bindelible mark\b", r"\bdeeply rooted\b",
        r"\blasting (?:impact|legacy|influence)\b",
    ],
    "notability / media name-dropping": [
        r"\bindependent coverage\b", r"\bmedia outlets?\b", r"\btrade publications?\b",
        r"\b(?:featured|profiled) in\b", r"\bactive social media presence\b", r"\bleading expert\b",
    ],
    "promotional tone": [
        r"\bnestled\b", r"\bin the heart of\b", r"\bgroundbreaking\b", r"\brenowned\b",
        r"\bdiverse array\b", r"\bcommitment to\b", r"\bnatural beauty\b", r"\brich (?:cultural |history|heritage|tradition)",
        r"\bprofound\b", r"\bexemplif(?:y|ies)\b", r"\bgame[- ]changer\b", r"\bcutting[- ]edge\b",
        r"\bseamless(?:ly)?\b", r"\btransformative\b",
    ],
    "vague association": [
        r"\b(?:in )?(?:connection|association) (?:with|to)\b", r"\bconnected (?:with|to)\b",
        r"\b(?:particularly |widely )?associated with\b",
    ],
    "weasel attribution": [
        r"\bexperts (?:argue|say|believe|note)\b", r"\bobservers (?:have )?(?:cited|noted|argue)\b",
        r"\bsome critics\b", r"\bindustry reports\b", r"\bseveral (?:sources|publications)\b",
        r"\bmany (?:believe|argue|say)\b", r"\bit is widely (?:believed|accepted)\b",
    ],
    "challenges/future formula": [
        r"\bdespite (?:its|their|these|this)\b.*\bchallenges?\b", r"\bfaces? (?:several |many |numerous )?challenges\b",
        r"\bfuture (?:outlook|prospects)\b", r"\bthe future (?:looks|is) bright\b",
    ],
    "copula avoidance": [
        r"\bfunctions as\b", r"\boperates as\b", r"\brefers to\b",
        r"\bholds the distinction\b", r"\bventured into\b",
    ],
    "negative parallelism": [
        r"\bnot only\b", r"\bnot just\b", r"\bnot merely\b", r"\bnot simply\b",
        r"\b(?:it|this|that)(?:'s| is| was) not (?:about )?\w+[^.;]{0,40}[,;] (?:it|this|that)(?:'s| is| was)\b",
        r"\bisn't (?:just |about )?[^.;]{0,40}[,;] it's\b", r"\bwasn't (?:just )?[^.;]{0,40}[,;] it was\b",
        r"\brather than\b", r"\binstead of simply\b", r"\bno \w+, no \w+, just\b",
        r"\bless \w+, more \w+\b", r"\bmore than just\b",
    ],
    "chatbot residue": [
        r"\bcertainly!", r"\bof course!", r"\bgreat question\b", r"\byou're absolutely right\b",
        r"\bi hope this helps\b", r"\bwould you like\b", r"\blet me know\b", r"\bis there anything else\b",
        r"\bhere is a\b", r"\bhere's a (?:revised|polished|humanized|rewritten)\b",
        r"\bfeel free to\b", r"\bhappy to help\b",
    ],
    "source-hedging disclaimer": [
        r"\bwhile specific details are\b", r"\bnot widely (?:available|documented|disclosed)\b",
        r"\bbased on (?:the )?available information\b", r"\bin the (?:provided|available) sources\b",
        r"\bshould be (?:treated|presented|understood) as\b", r"\bdoes not by itself\b",
        r"\bmaintains a low profile\b", r"\bkeeps personal details private\b",
        r"\bas of my last (?:knowledge )?update\b", r"\bas an ai\b",
    ],
    "didactic disclaimer / summary closer": [
        r"\bit(?:'s| is) (?:important|crucial|critical|worth) (?:to )?(?:note|noting|remember|consider)",
        r"\bworth noting\b", r"\bin summary\b", r"\bin conclusion\b", r"^\s*overall,", r"\bmay vary\b",
        r"\bultimately,",
    ],
    "customer-service register": [
        r"\bi hope (?:this|my) (?:message|email|note) finds you well\b", r"\bi am writing to\b",
        r"\bi understand (?:the|your) concerns?\b", r"\bcarefully reviewed\b",
        r"\bapologi[sz]e for any inconvenience\b", r"\bdear [a-z ]*team\b",
    ],
    "placeholder": [
        r"\[(?:your|insert|name|company|date|link|title|role)[^\]]*\]", r"\b20\d\d-xx-xx\b",
        r"\(add [^)]*here\)", r"\bINSERT_",
    ],
}

TRAILING_ING = re.compile(
    r",\s+(?:thereby\s+|thus\s+)?(highlighting|underscoring|emphasizing|ensuring|reflecting|symbolizing|"
    r"contributing|cultivating|fostering|encompassing|enhancing|showcasing|demonstrating|solidifying|"
    r"cementing|paving|signaling|illustrating|marking|shaping|reinforcing)\b[^.!?]*[.!?]",
    re.I,
)

# three-item series "a, b, and c" / "a, b, or c"
TRIAD = re.compile(r"\b[\w'-]+(?:\s[\w'-]+){0,3},\s+[\w'-]+(?:\s[\w'-]+){0,3},\s+(?:and|or)\s+[\w'-]+", re.I)
EM_DASH = re.compile(r"—|(?<=\S)\s(?:--|–|-)\s")
CURLY = re.compile(r"[“”‘’]")
BOLD_LABEL_BULLET = re.compile(r"^\s*(?:[-*•–]|\d+[.)])\s+\*\*[^*]+\*\*\s*:?")
EMOJI = re.compile("[\U0001F300-\U0001FAFF☀-➿⭐✅]")
HEADING = re.compile(r"^\s*#{1,6}\s+(.+)$")
SMALL_WORDS = {"a", "an", "the", "and", "or", "but", "of", "in", "on", "at", "to", "for", "by", "with", "vs", "from", "as"}


def is_title_case(text):
    words = [w for w in re.findall(r"[A-Za-z][\w'-]*", text)]
    if len(words) < 3:
        return False
    content = [w for w in words[1:] if w.lower() not in SMALL_WORDS]
    return len(content) >= 2 and all(w[0].isupper() for w in content)


def sentences(text):
    flat = re.sub(r"\s+", " ", text)
    return [s for s in re.split(r"(?<=[.!?])\s+", flat) if len(s.split()) >= 2]


def scan(text):
    flags = []
    lines = text.splitlines()

    def add(kind, lineno, snippet):
        flags.append((kind, lineno, snippet.strip()[:120]))

    word_res = [(w, re.compile(r"\b" + re.escape(w) + r"\b", re.I)) for w in AI_WORDS]
    phrase_res = {k: [re.compile(p, re.I) for p in v] for k, v in PHRASES.items()}

    for i, line in enumerate(lines, 1):
        if not line.strip():
            continue
        if EM_DASH.search(line):
            add("EM DASH (banned)", i, line)
        if CURLY.search(line):
            add("curly quotes/apostrophes", i, line)
        if BOLD_LABEL_BULLET.search(line):
            add("bold-label bullet", i, line)
        if EMOJI.search(line):
            add("emoji", i, line)
        m = HEADING.match(line)
        if m and is_title_case(m.group(1)):
            add("Title Case heading", i, line)
        if line.count("**") >= 4:
            add("heavy bold", i, line)
        for w, rx in word_res:
            for mm in rx.finditer(line):
                add(f"AI vocabulary: '{w}'", i, line[max(0, mm.start() - 30): mm.end() + 30])
        for mm in KEY_ADJ.finditer(line):
            add("AI vocabulary: 'key' (adjective)", i, mm.group(0))
        for mm in LANDSCAPE_ABSTRACT.finditer(line):
            add("AI vocabulary: 'landscape' (abstract)", i, mm.group(0))
        for kind, rxs in phrase_res.items():
            for rx in rxs:
                for mm in rx.finditer(line):
                    add(kind, i, line[max(0, mm.start() - 20): mm.end() + 20])
        for mm in TRAILING_ING.finditer(line):
            add("trailing -ing analysis", i, mm.group(0))
        for mm in TRIAD.finditer(line):
            add("possible triad (rule of three)", i, mm.group(0))

    # rhythm checks across the whole text
    sents = sentences(text)
    stats = {}
    if len(sents) >= 5:
        lengths = [len(s.split()) for s in sents]
        in_band = sum(8 <= n <= 20 for n in lengths) / len(lengths)
        sd = statistics.pstdev(lengths)
        stats = {"sentences": len(lengths), "mean_len": round(statistics.mean(lengths), 1),
                 "stdev_len": round(sd, 1), "share_8_to_20": round(in_band, 2)}
        if in_band >= 0.85 or sd < 4:
            add("uniform sentence length (vary it)", 0, f"{stats}")
        short_run = 0
        for n in lengths:
            short_run = short_run + 1 if n <= 5 else 0
            if short_run >= 2:
                add("stacked short punchy lines", 0, "two or more sentences of 5 words or fewer in a row")
                break
        varied = len(re.findall(r"[;:()]", text))
        if len(sents) >= 8 and varied == 0:
            add("punctuation is only commas and periods (vary it)", 0, f"{len(sents)} sentences, no ; : or ()")

    # three bullets in a row at the same level
    bullet_run = 0
    for i, line in enumerate(lines, 1):
        if re.match(r"^\s*(?:[-*•]|\d+[.)])\s+", line):
            bullet_run += 1
        else:
            if bullet_run == 3:
                add("list of exactly three bullets (possible triad)", i - 1, "")
            bullet_run = 0
    if bullet_run == 3:
        add("list of exactly three bullets (possible triad)", len(lines), "")

    return flags, stats


def main():
    if len(sys.argv) > 1 and sys.argv[1] != "-":
        with open(sys.argv[1], encoding="utf-8") as f:
            text = f.read()
    else:
        text = sys.stdin.read()
    flags, stats = scan(text)
    for kind, lineno, snip in flags:
        where = f"line {lineno}" if lineno else "whole text"
        print(f"[{kind}] {where}: {snip}")
    if stats:
        print(f"\nrhythm: {stats}")
    print(f"\n{len(flags)} flag(s).")
    sys.exit(1 if flags else 0)


if __name__ == "__main__":
    main()
