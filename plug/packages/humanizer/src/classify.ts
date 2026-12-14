// Rules-first question classifier (docs/04 §1 step 1). No LLM needed for the common questions.
import type { LengthLimit, QuestionType } from "@plug/core";

const AI_TERM = /\b(?:ai|a\.i\.|artificial intelligence|chat ?gpt|gpt(?:-\d)?|openai|generative|gen ?ai|llms?|large language models?|claude|gemini|copilot|chatbots?|automation|automated|automate|auto-?fill|bots?|writing (?:tools?|assistants?))\b/i;
const AI_USAGE_CONTEXT = /\b(?:this|your|the) (?:application|answers?|responses?|essays?|submission|cover letter|form|materials?|assessment)\b|\bcomplet(?:e|ed|ing) (?:this|the|your)\b|\b(?:written|generated|drafted|assisted|helped|created|produced|prepared|submitted)\b|\bin (?:writing|preparing|completing|drafting)\b|\bto (?:write|draft|prepare|complete|fill|apply)\b|\b(?:did|have|has|were|was) you\b.*\b(?:use|used|rely|relied)\b|\bused\b|\bdisclose\b/i;

const EEO = /\b(?:gender|sex\b|race|racial|ethnicity|ethnic|hispanic|latin[oax]|veteran|disability|disabled|sexual orientation|transgender|pronouns?)\b/i;
const WORK_AUTH = /\b(?:authori[sz]ed to work|work authori[sz]ation|legally (?:authori[sz]ed|eligible|able) to work|eligible to work|sponsorship|sponsor\b|visa|citizen(?:ship)?|permanent resident|green card|right to work|us person|u\.s\. person|export control)\b/i;
const SHORT_FACTUAL = [
  /\bgpa\b/i, /\bgrade point\b/i, /\byears? of (?:\w+ )?experience\b/i, /\bhow (?:did|do) you (?:hear|learn|find out) about\b/i,
  /\bhow did you find\b/i, /\bwhere did you (?:hear|learn|find)\b/i, /\bsource of (?:application|referral)\b/i,
  /\b(?:earliest |expected |desired |preferred |available )?start date\b/i, /\bwhen (?:can|could|would) you start\b/i,
  /\bavailab(?:le|ility) to start\b/i, /\bgraduation (?:date|year|month|term)\b/i, /\bexpected graduation\b/i,
  /\bwhen (?:do|will) you graduate\b/i, /\bclass year\b/i, /\bcurrent year\b/i, /\byear in school\b/i,
  /^(?:what is your |your )?(?:intended |declared )?major\b/i, /^(?:what is your |your )?minor\b/i,
  /\b(?:school|university|college) (?:name|attended|you attend)\b/i, /^(?:current |what )?(?:school|university|college)\??$/i,
  /\blinkedin\b/i, /\bgithub\b/i, /\bportfolio (?:url|link|website)\b/i, /\bpersonal website\b/i, /^website\b/i,
  /\bphone\b/i, /\bemail address\b/i, /^(?:first|last|preferred|full|legal) name\b/i, /\bcurrent (?:city|location|address)\b/i,
  /\bwhere are you (?:located|based)\b/i, /\b(?:willing|open|able) to relocate\b/i, /\brelocat/i,
  /\b(?:are you )?(?:at least )?18\b/i, /\bover the age of\b/i, /\bdate of birth\b/i, /\bsalary (?:expectations?|requirements?)\b/i,
  /\bwho referred you\b/i, /\breferr(?:al|ed by)\b/i, /\bsat\b|\bact score\b/i, /\bpreferred (?:office|location)s?\b/i,
  /\bwhich (?:office|location)s?\b/i, /\bhave you (?:previously )?(?:applied|worked) (?:to|for|at) \w+ before\b/i,
  /\bpreviously (?:applied|worked|interned)\b/i, /\bnumber of\b/i, /\bhow many (?:years|months)\b/i,
];

const DIVERSITY = /\bdivers(?:e|ity)\b|\bbackground\b|\bidentit(?:y|ies)\b|\bunderrepresented\b|\bfirst[- ]gen(?:eration)?\b|\bperspective (?:you|that you)\b|\bunique perspective\b|\binclusi(?:on|ve)\b|\bsocioeconomic\b|\bculture you\b|\byour (?:culture|community|heritage)\b|\blived experience\b|\bbelong(?:ing)?\b/i;
const ANYTHING_ELSE = /\banything else\b|\badditional (?:information|comments?|details)\b|\bis there (?:anything|something)\b|\bother information\b|\bwant us to know\b|\bwould like (?:us|to share)\b|\bnot (?:already )?(?:covered|included) (?:in|elsewhere)\b/i;
const ABOUT_YOU = /\btell (?:us|me) (?:a (?:little |bit )?)?about yourself\b|\bintroduce yourself\b|\bdescribe yourself\b|\bwho are you\b|\babout you\b|\bwalk us through your (?:resume|background)\b|\bthree words\b|\bfun fact\b|\boutside (?:of )?(?:work|school|class)\b|\bhobbies\b|\binterests outside\b/i;
const WHY_FIRM = /\bwhy (?:do you want to (?:work|join|intern|apply)|are you (?:interested in|applying to)|did you apply to|us\b|our\b|this (?:firm|company|bank|program|organi[sz]ation|internship|opportunity))|\bwhat (?:draws|attracts|interests|excites) you (?:to|about) (?:us|our|this (?:firm|company|bank|program|internship|opportunity)|the (?:firm|company|bank|program))|\binterest(?:ed)? in (?:joining |working (?:at|for) )?(?:our|the|this) (?:firm|company|bank|program|internship)\b|\bwhy (?:\w+ ){0,3}(?:firm|company|program|internship)\b|\bwhat do you hope to (?:gain|learn|get) (?:from|out of) (?:this|the|our)\b/i;
const WHY_ROLE = /\bwhy (?:this|the) (?:role|position|industry|division|team|field|group|track|area)\b|\bwhy (?:investment banking|banking|consulting|finance|sales (?:and|&) trading|markets|technology|tech|software(?: engineering)?|engineering|product(?: management)?|asset management|private equity|venture capital|data(?: science)?|wealth management|research)\b|\binterest(?:ed)? in (?:finance|consulting|banking|investment banking|technology|tech|software|product|this (?:role|position|industry|field)|the (?:role|position|industry|field))\b|\bwhat (?:interests|excites|draws) you (?:about|to) (?:this|the) (?:role|position|industry|field|division)\b|\bcareer (?:goals|interests|aspirations)\b|\bwhy do you want to (?:pursue|work in|be an?|become)\b|\bwhat sparked\b|\bhow did you become interested\b/i;
const LEADERSHIP = /\blead(?:er|ers|ership|ing)?\b|\bled\b|\btook (?:the )?(?:initiative|charge)\b|\bin charge\b/i;
const CHALLENGE = /\bchalleng(?:e|es|ing)\b|\bfail(?:ed|ure|ing)?\b|\bsetbacks?\b|\bobstacles?\b|\bmistakes?\b|\bdifficult(?:y|ies)?\b|\bover(?:came|come)\b|\bconflicts?\b|\badversity\b|\bunder pressure\b|\bdisagree(?:d|ment)?\b|\bwent wrong\b|\bstruggle/i;
const TEAMWORK = /\bteams?(?:work|mates?)?\b|\bcollaborat\w*\b|\bgroup (?:project|setting)\b|\bwork(?:ed|ing)? with others\b|\bas part of a\b/i;
const PROJECT = /\bprojects?\b|\bsomething you (?:built|made|created|designed)\b|\b(?:built|build|created|designed|developed)\b|\btechnical\b|\banaly[sz](?:is|ed|e)\b|\bresearch\b|\bpitch(?:ed)?\b|\bstock\b|\binvestment idea\b|\bmarket (?:trend|news)\b|\bcase\b/i;

const NUM = String.raw`(\d{1,3}(?:,\d{3})*|\d+)`;
const UNIT = String.raw`(characters?|chars?|words?)`;
const MIN_CONTEXT = /\b(?:min(?:imum)?|at least)\s*$/i;

/** Parse "(max 500 characters)", "250 words", "in 100 words or less", "500 character limit", "1,000 chars". */
export function parseLimit(label: string): LengthLimit | null {
  const limit: LengthLimit = {};
  const re = new RegExp(String.raw`${NUM}\s*[- ]?\s*${UNIT}\b`, "gi");
  for (const m of label.matchAll(re)) {
    const before = label.slice(Math.max(0, m.index! - 15), m.index!);
    if (MIN_CONTEXT.test(before)) continue;
    // ranges like "200-300 words": the higher bound is the limit
    const range = /(\d+)\s*(?:-|–|to)\s*$/.exec(before);
    const n = Number(m[1]!.replace(/,/g, ""));
    if (!n) continue;
    const key: keyof LengthLimit = /^w/i.test(m[2]!) ? "words" : "chars";
    if (range && Number(range[1]) > n) continue;
    limit[key] = limit[key] == null ? n : Math.min(limit[key]!, n);
  }
  return limit.chars != null || limit.words != null ? limit : null;
}

export function isWorkAuthQuestion(label: string) {
  return WORK_AUTH.test(label);
}
export function isEeoQuestion(label: string) {
  // self-identification fields are short; essay prompts about identity are "diversity"
  const words = label.split(/\s+/).length;
  return EEO.test(label) && (words <= 14 || /\b(?:self[- ]identif|voluntary|select|indicate|identify as|optional)\b/i.test(label));
}
export function isAiUsageQuestion(label: string) {
  if (!AI_TERM.test(label)) return false;
  // "Tell us about a project where you built an AI model" is a project question, not an AI-usage disclosure.
  if (/\b(?:project|built|build|model you|research)\b/i.test(label) && !/\b(?:this|your) (?:application|answers?|responses?|essays?)\b/i.test(label)) return false;
  return AI_USAGE_CONTEXT.test(label);
}

export function classifyQuestion(label: string): { type: QuestionType; limit: LengthLimit | null } {
  const limit = parseLimit(label);
  const q = label.replace(/\((?:[^)]*\b(?:characters?|chars?|words?)\b[^)]*)\)/gi, " ").replace(/\s+/g, " ").trim();
  const type = ((): QuestionType => {
    if (isAiUsageQuestion(q)) return "ai_usage";
    if (isWorkAuthQuestion(q) || isEeoQuestion(q)) return "short_factual";
    if (SHORT_FACTUAL.some((re) => re.test(q)) && q.split(/\s+/).length <= 18 && !/\bdescribe|tell us about a time|explain\b/i.test(q)) return "short_factual";
    if (DIVERSITY.test(q)) return "diversity";
    if (ANYTHING_ELSE.test(q)) return "anything_else";
    if (ABOUT_YOU.test(q)) return "about_you";
    if (WHY_ROLE.test(q)) return "why_role";
    if (WHY_FIRM.test(q)) return "why_firm";
    // "Why Goldman Sachs?" / "Why do you want to join Example Capital?"
    if (/^[Ww]hy\s+(?:[A-Z][\w&.'-]*\s*){1,4}\??$/.test(q) || /\b[Ww]hy (?:do you want to|would you like to) (?:join|work (?:at|for)|intern (?:at|with)) [A-Z]/.test(q)) return "why_firm";
    if (LEADERSHIP.test(q)) return "leadership";
    if (CHALLENGE.test(q)) return "challenge";
    if (TEAMWORK.test(q)) return "teamwork";
    if (PROJECT.test(q)) return "project";
    return "other";
  })();
  return { type, limit };
}
