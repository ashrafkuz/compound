/**
 * The only place the web app touches packages built by other workstreams (@plug/humanizer, @plug/email).
 * Each import is dynamic and every call has a graceful fallback, so the web app builds and its tests run
 * even before those packages exist. See CONTRACTS.md for the signatures.
 */
import { env, log, type DraftedAnswer, type LengthLimit, type Program, type QuestionType, type ResumeParsed, type StudentContext, type VoiceInterview, type VoiceProfile } from "@plug/core";
import { fileToText } from "./extract-text";
import { parseResumeText } from "./resume-fallback";
import { fallbackVoiceProfile } from "./voice-fallback";

type AnyFn = (...args: any[]) => any;
type Mod = Record<string, unknown>;

async function loadHumanizer(): Promise<Mod | null> {
  try {
    // @ts-ignore: optional workspace package; may not exist yet
    const m = (await import("@plug/humanizer")) as Mod;
    return m && !("__stub" in m) ? m : null;
  } catch (e) {
    log.warn("humanizer unavailable", { error: String(e) });
    return null;
  }
}

async function loadEmail(): Promise<Mod | null> {
  try {
    // @ts-ignore: optional workspace package; may not exist yet
    const m = (await import("@plug/email")) as Mod;
    return m && !("__stub" in m) ? m : null;
  } catch (e) {
    log.warn("email package unavailable", { error: String(e) });
    return null;
  }
}

function fn(mod: Mod | null, name: string): AnyFn | null {
  const f = mod?.[name];
  return typeof f === "function" ? (f as AnyFn) : null;
}

// ---------- resume ----------

export interface ParseOutcome { parsed: ResumeParsed; via: "humanizer" | "fallback"; note?: string }

export function emptyResume(): ResumeParsed {
  return { education: [], experience: [], leadership: [], skills: [], awards: [], links: [] };
}

export function normalizeParsed(p: Partial<ResumeParsed> | null | undefined): ResumeParsed {
  const e = emptyResume();
  if (!p) return e;
  return {
    ...p,
    education: Array.isArray(p.education) ? p.education : e.education,
    experience: Array.isArray(p.experience) ? p.experience.map((x) => ({ ...x, bullets: x.bullets ?? [] })) : e.experience,
    leadership: Array.isArray(p.leadership) ? p.leadership.map((x) => ({ ...x, bullets: x.bullets ?? [] })) : e.leadership,
    skills: Array.isArray(p.skills) ? p.skills : e.skills,
    awards: Array.isArray(p.awards) ? p.awards : e.awards,
    links: Array.isArray(p.links) ? p.links : e.links,
  };
}

export async function parseResume(file: { data: Buffer; mime: string; filename: string }): Promise<ParseOutcome> {
  const h = await loadHumanizer();
  const parse = fn(h, "parseResume");
  if (parse) {
    try {
      const parsed = normalizeParsed(await parse(file));
      const empty = !parsed.name && !parsed.education.length && !parsed.experience.length;
      if (!empty) return { parsed, via: "humanizer" };
    } catch (e) {
      log.warn("parseResume failed, using fallback", { error: String(e) });
    }
  }
  const text = fileToText(file.data, file.filename, file.mime);
  const parsed = parseResumeText(text);
  const empty = !parsed.name && !parsed.education.length && !parsed.experience.length;
  return { parsed, via: "fallback", note: empty ? "Plug couldn't read much from this file. Fill in what's missing below." : undefined };
}

/** Plain text of a writing-sample upload (.txt, .md, .docx, simple .pdf). */
export function sampleFileToText(data: Buffer, filename: string, mime: string): string {
  return fileToText(data, filename, mime).slice(0, 20_000);
}

// ---------- voice ----------

export async function buildVoiceProfile(input: { samples: string[]; interview: VoiceInterview; personalRules?: string[]; strict?: boolean }): Promise<VoiceProfile> {
  const h = await loadHumanizer();
  const build = fn(h, "buildVoiceProfile");
  if (build) {
    try {
      return (await build(input)) as VoiceProfile;
    } catch (e) {
      log.warn("buildVoiceProfile failed, using fallback", { error: String(e) });
    }
  }
  return fallbackVoiceProfile(input);
}

// ---------- drafting ----------

export async function regenerateAnswer(args: {
  ctx: StudentContext; program: Program; question: string; questionType?: QuestionType; current: string; instruction?: string; limit?: LengthLimit;
}): Promise<DraftedAnswer | null> {
  const h = await loadHumanizer();
  const regen = fn(h, "regenerateAnswer");
  if (!regen) return null;
  try {
    return (await regen(args)) as DraftedAnswer;
  } catch (e) {
    log.warn("regenerateAnswer failed", { error: String(e) });
    return null;
  }
}

/** Lint an edited answer if the humanizer is available. Returns null otherwise. */
export async function lintAnswer(text: string, opts: { limit?: LengthLimit; firmName?: string; programTitle?: string; personalRules?: string[]; strict?: boolean }) {
  const h = await loadHumanizer();
  const lint = fn(h, "lint");
  if (!lint) return null;
  try {
    return lint(text, opts) as { hard: Array<{ rule: string; message: string }>; soft: Array<{ rule: string; message: string }> };
  } catch {
    return null;
  }
}

// ---------- email ----------

export async function sendMagicLinkEmail(to: string, url: string): Promise<{ delivered: boolean }> {
  if (env.environment === "local") console.log(`\n[plug] magic link for ${to}: ${url}\n`);
  const m = await loadEmail();
  const render = fn(m, "renderMagicLink");
  const send = fn(m, "sendEmail");
  if (!send) return { delivered: false };
  try {
    const rendered = render
      ? await render({ url, link: url, email: to, expiresInMinutes: 15 })
      : {
          subject: "Your Plug sign-in link",
          text: `Tap to sign in to Plug: ${url}\n\nThis link works once and expires in 15 minutes. If you didn't ask for it, ignore this email.`,
          html: `<p>Tap to sign in to Plug: <a href="${url}">Sign in</a></p><p>This link works once and expires in 15 minutes. If you didn't ask for it, ignore this email.</p>`,
        };
    await send({ to, subject: rendered.subject, html: rendered.html, text: rendered.text });
    return { delivered: true };
  } catch (e) {
    log.warn("magic link email failed", { error: String(e) });
    return { delivered: false };
  }
}
