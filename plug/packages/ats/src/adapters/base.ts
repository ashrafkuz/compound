// Shared adapter machinery. Each ATS adapter is this plus its selectors and quirks.
import type { Page } from "playwright";
import type { AtsType, Blocker, Confirmation, FillPlan, FillResult, FormField, FormSchema, SubmitResult } from "@plug/core";
import type { BrowserSession } from "../browser";
import { detectBlockers } from "../blockers";
import { cssString, extractFields, type ExtractConfig, type RawField } from "../dom";
import { mapUnknownFields } from "../formReader";
import { mapByRules } from "../labels";
import { assertSubmitAllowed } from "../guard";
import { matchOption } from "../fillPlan";

export interface AtsAdapter {
  name: AtsType;
  detect(url: string, html: string): boolean;
  open(s: BrowserSession, url: string): Promise<void>;
  readForm(s: BrowserSession): Promise<FormSchema>;
  fill(s: BrowserSession, plan: FillPlan): Promise<FillResult>;
  screenshot(s: BrowserSession): Promise<Buffer[]>;
  submit(s: BrowserSession): Promise<SubmitResult>;
  readConfirmation(s: BrowserSession): Promise<Confirmation | null>;
  blockers(s: BrowserSession): Promise<Blocker[]>;
}

export interface AdapterConfig extends ExtractConfig {
  name: "greenhouse" | "lever" | "ashby";
  /** Real hosts for this ATS. */
  hosts: RegExp;
  /** HTML markers for embedded / unknown-host pages. */
  htmlHints: RegExp[];
  /** Submit button. */
  submit: string;
  /** Elements whose text is the confirmation message. */
  confirmationSel: string;
  /** Validation error containers. */
  errorSel: string;
  /** Rewrite a posting URL to its application URL when the form isn't on the first page (Lever /apply, Ashby /application). */
  applicationUrl?: (url: string) => string | null;
}

export const CONFIRMATION_TEXT = /thank you for applying|thanks for applying|application (has been |was )?(successfully )?(submitted|received)|we('ve| have) received your application/i;

const ACTION_TIMEOUT = 5000;

interface PageState { raw: RawField[]; form: FormSchema | null }
const state = new WeakMap<Page, PageState>();

function toFormField(raw: RawField, key: { profileKey: FormField["profileKey"]; confidence: number }): FormField {
  const section: FormField["section"] = raw.eeo || key.profileKey.startsWith("eeo_") ? "eeo" : raw.custom || key.profileKey === "custom" ? "custom" : "standard";
  const f: FormField = { id: raw.id, label: raw.label, kind: raw.kind, required: raw.required, profileKey: key.profileKey, confidence: key.confidence, section };
  if (raw.options.length) f.options = raw.options;
  const fromLabel = raw.label.match(/max(?:imum)?\.?\s*(?:of\s*)?([\d,]+)\s*(?:characters|chars)/i);
  const max = raw.maxLength ?? (fromLabel ? Number(fromLabel[1]!.replace(/,/g, "")) : null);
  if (max) f.maxLength = max;
  return f;
}

export function createAdapter(cfg: AdapterConfig): AtsAdapter {
  const extractCfg: ExtractConfig = { roots: cfg.roots, container: cfg.container, labelSel: cfg.labelSel, eeoSel: cfg.eeoSel, customSel: cfg.customSel };

  async function raw(page: Page, fresh = false): Promise<RawField[]> {
    const st = state.get(page);
    if (st && !fresh) return st.raw;
    const r = await extractFields(page, extractCfg);
    state.set(page, { raw: r, form: st?.form ?? null });
    return r;
  }

  function locate(page: Page, f: RawField) {
    return page.locator(`[data-plug-id=${cssString(f.id)}]`);
  }

  async function ensureTagged(page: Page) {
    // data-plug-id attributes are lost on navigation; re-extract if the first field isn't tagged anymore.
    const st = state.get(page);
    if (!st?.raw.length) return raw(page, true);
    if ((await locate(page, st.raw[0]!).count()) === 0) return raw(page, true);
    return st.raw;
  }

  async function fillOne(page: Page, f: RawField, value: string | string[] | boolean, filePath?: string) {
    const loc = locate(page, f);
    if (f.kind === "file") {
      if (!filePath) throw new Error("no file path");
      await loc.first().setInputFiles(filePath, { timeout: ACTION_TIMEOUT });
      return;
    }
    if (f.kind === "checkbox" && f.type === "checkbox" && f.options.length === 0) {
      if (value === true || value === "true") await loc.first().check({ timeout: ACTION_TIMEOUT });
      else await loc.first().uncheck({ timeout: ACTION_TIMEOUT });
      return;
    }
    const wanted = Array.isArray(value) ? value : [String(value)];
    if (f.buttons) {
      const label = matchOption(f.options, wanted[0]!);
      if (!label) throw new Error(`no option "${wanted[0]}"`);
      await loc.first().locator("button").filter({ hasText: new RegExp(`^\\s*${label.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\s*$`) }).first().click({ timeout: ACTION_TIMEOUT });
      return;
    }
    if (f.kind === "radio" || f.kind === "checkbox") {
      for (const w of wanted) {
        const label = matchOption(f.options, w);
        const idx = label ? f.options.indexOf(label) : -1;
        if (idx < 0) throw new Error(`no option "${w}"`);
        const input = page.locator(`input[name=${cssString(f.name)}][value=${cssString(f.optionValues[idx]!)}]`).first();
        await input.check({ force: true, timeout: ACTION_TIMEOUT });
      }
      return;
    }
    if (f.kind === "select" && f.combobox) {
      const el = loc.first();
      const label = f.options.length ? matchOption(f.options, wanted[0]!) ?? wanted[0]! : wanted[0]!;
      await el.click({ timeout: ACTION_TIMEOUT });
      // Type a prefix to filter the menu (react-select style), then pick the exact option.
      await el.fill(label.slice(0, 12), { timeout: ACTION_TIMEOUT });
      const opt = page.locator('[role="option"]').filter({ hasText: new RegExp(`^\\s*${label.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\s*$`) }).first();
      try {
        await opt.click({ timeout: ACTION_TIMEOUT });
      } catch {
        // Menus re-render while typing; reopen once and fall back to the keyboard.
        await el.click({ timeout: ACTION_TIMEOUT });
        if (await opt.count()) await opt.click({ timeout: ACTION_TIMEOUT });
        else await el.press("Enter", { timeout: ACTION_TIMEOUT });
      }
      return;
    }
    if (f.kind === "select") {
      const label = matchOption(f.options, wanted[0]!);
      const idx = label ? f.options.indexOf(label) : -1;
      if (idx < 0) throw new Error(`no option "${wanted[0]}"`);
      await loc.first().selectOption({ value: f.optionValues[idx]! }, { timeout: ACTION_TIMEOUT });
      return;
    }
    await loc.first().fill(wanted.join(", "), { timeout: ACTION_TIMEOUT });
  }

  async function loadComboboxOptions(page: Page, fields: RawField[]) {
    for (const f of fields) {
      if (!f.combobox || f.options.length) continue;
      const el = locate(page, f).first();
      try {
        await el.click({ timeout: 2000 });
        const opts = page.locator('[role="option"]');
        await opts.first().waitFor({ timeout: 800 });
        const texts = (await opts.allInnerTexts()).map((t) => t.replace(/\s+/g, " ").trim()).filter(Boolean);
        f.options = texts;
        f.optionValues = texts;
        await el.press("Escape");
      } catch {
        /* options unknown: the fill plan will treat it as unfillable */
      }
    }
  }

  const adapter: AtsAdapter = {
    name: cfg.name,

    detect(url: string, html: string) {
      try {
        const u = new URL(url);
        if (cfg.hosts.test(u.hostname)) return true;
        if (new RegExp(`^/${cfg.name}/`).test(u.pathname) && /^(localhost|127\.0\.0\.1|\[::1\])$/.test(u.hostname)) return true;
      } catch { /* not a URL */ }
      if (!html) return false;
      const mock = html.match(/<meta name="plug-mock-ats" content="([a-z]+)"/);
      if (mock) return mock[1] === cfg.name;
      return cfg.htmlHints.some((re) => re.test(html));
    },

    async open(s, url) {
      const page = s.page;
      await page.goto(url, { waitUntil: "domcontentloaded" });
      const rootSel = cfg.roots.join(", ");
      const found = await page.waitForSelector(`${rootSel}, input[type="password"]`, { timeout: 8000 }).catch(() => null);
      if (!found && cfg.applicationUrl) {
        const next = cfg.applicationUrl(page.url());
        if (next && next !== page.url()) {
          await page.goto(next, { waitUntil: "domcontentloaded" });
          await page.waitForSelector(`${rootSel}, input[type="password"]`, { timeout: 8000 }).catch(() => null);
        }
      }
      state.delete(page);
    },

    async readForm(s) {
      const page = s.page;
      const fields = await raw(page, true);
      await loadComboboxOptions(page, fields);
      const mapped = fields.map((f) => ({ f, m: mapByRules({ label: f.label, name: f.name, domId: f.domId, kind: f.kind, eeo: f.eeo, custom: f.custom }) }));
      const unknown = mapped.filter((x) => !x.m).map((x) => x.f);
      const llm = unknown.length
        ? await mapUnknownFields(unknown.map((f) => ({ id: f.id, label: f.label, kind: f.kind, options: f.options, section: f.eeo ? "eeo" : f.custom ? "custom" : "standard" })))
        : [];
      const out = mapped.map(({ f, m }) => toFormField(f, m ?? llm.find((x) => x.id === f.id) ?? { profileKey: "custom", confidence: 0 }));
      const title = await page.evaluate(`(document.querySelector('h1') && document.querySelector('h1').innerText.trim()) || document.title`).catch(() => undefined);
      const form: FormSchema = { ats: cfg.name, url: page.url(), title: typeof title === "string" ? title : undefined, fields: out };
      state.set(page, { raw: fields, form });
      return form;
    },

    async fill(s, plan) {
      const page = s.page;
      const fields = await ensureTagged(page);
      const filled: string[] = [];
      const errors: string[] = [];
      for (const v of plan.values) {
        const f = fields.find((x) => x.id === v.fieldId);
        if (!f) { errors.push(`${v.fieldId}: field not found`); continue; }
        try {
          await fillOne(page, f, v.value, v.filePath);
          filled.push(v.fieldId);
        } catch (err) {
          errors.push(`${v.fieldId}: ${(err as Error).message.split("\n")[0]}`);
        }
      }
      // Read the form back to see which required fields are still empty.
      const after = await extractFields(page, extractCfg);
      const missingRequired = after.filter((f) => f.required && !String(f.value ?? "").trim()).map((f) => f.id);
      const st = state.get(page);
      state.set(page, { raw: after, form: st?.form ?? null });
      return { filled, missingRequired, errors };
    },

    async screenshot(s) {
      return [await s.page.screenshot({ fullPage: true, type: "png" })];
    },

    async submit(s) {
      const page = s.page;
      // Guard first: both the page and wherever the form posts to must be allowed.
      assertSubmitAllowed(page.url());
      const action = (await page.evaluate(`(function(r){for(var i=0;i<r.length;i++){var f=document.querySelector(r[i]);if(f){var form=f.tagName==='FORM'?f:(f.querySelector('form')||f.closest('form'));if(form&&form.getAttribute('action'))return form.action;}}return null;})(${JSON.stringify(cfg.roots)})`)) as string | null;
      if (action) assertSubmitAllowed(action);

      const button = page.locator(cfg.submit).first();
      if ((await button.count()) === 0) return { ok: false, error: "Submit button not found" };
      const before = page.url();
      await button.click();
      await Promise.race([
        page.waitForURL((u) => u.toString() !== before, { timeout: 15_000 }),
        page.waitForSelector(`${cfg.errorSel}, ${cfg.confirmationSel}`, { timeout: 15_000 }),
      ]).catch(() => null);
      await page.waitForLoadState("domcontentloaded").catch(() => null);
      state.delete(page);
      const conf = await adapter.readConfirmation(s);
      if (conf) return { ok: true };
      const err = await page.locator(cfg.errorSel).first().innerText({ timeout: 1000 }).catch(() => "");
      return { ok: false, error: err.replace(/\s+/g, " ").trim() || "No confirmation after submit" };
    },

    async readConfirmation(s) {
      const page = s.page;
      const sel = page.locator(cfg.confirmationSel).first();
      let text = (await sel.count()) ? await sel.innerText().catch(() => "") : "";
      if (!CONFIRMATION_TEXT.test(text)) {
        const body = await page.locator("body").innerText().catch(() => "");
        if (!CONFIRMATION_TEXT.test(body)) return null;
        // A page that still shows the application form is not a confirmation.
        const stillForm = await page.locator(cfg.roots.join(", ")).count();
        if (stillForm) return null;
        text = body;
      }
      return { kind: "page", text: text.replace(/\s+/g, " ").trim().slice(0, 1000), url: page.url(), capturedAt: new Date().toISOString() };
    },

    async blockers(s) {
      const page = s.page;
      const found = await detectBlockers(page, cfg.roots);
      if (!found.length) {
        const hasForm = await page.locator(cfg.roots.join(", ")).count();
        const isConfirmation = await adapter.readConfirmation(s);
        if (!hasForm && !isConfirmation) found.push({ kind: "unknown_form", message: "Plug couldn't find the application form on this page." });
      }
      return found;
    },
  };
  return adapter;
}
