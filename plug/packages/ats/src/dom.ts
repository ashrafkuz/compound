// In-page DOM reading. The extractor is a plain JS string (not a TS function) so it survives any bundler
// transform (esbuild keepNames injects helpers that don't exist inside the page).
import type { Page } from "playwright";

export interface ExtractConfig {
  /** Candidate selectors for the application form root, first match wins. */
  roots: string[];
  /** Per-question container (Lever `.application-question`, Ashby `.ashby-application-form-field-entry`). */
  container?: string;
  /** Label element inside a container. */
  labelSel?: string;
  /** Selector for the EEO block (headings are also checked). */
  eeoSel?: string;
  /** Selector for the custom-questions block. */
  customSel?: string;
}

export interface RawField {
  id: string;
  name: string;
  domId: string;
  tag: string;
  type: string;
  kind: "text" | "textarea" | "email" | "tel" | "url" | "select" | "radio" | "checkbox" | "file" | "date" | "number";
  label: string;
  required: boolean;
  options: string[];
  optionValues: string[];
  maxLength: number | null;
  eeo: boolean;
  custom: boolean;
  combobox: boolean;
  buttons: boolean;
  value: string;
}

export const EXTRACT_FIELDS_JS = String.raw`(function (cfg) {
  var root = null;
  for (var r = 0; r < cfg.roots.length && !root; r++) root = document.querySelector(cfg.roots[r]);
  if (!root) return [];
  var GENERIC = /^(attach|upload|upload file|choose file|browse|enter manually|dropbox|google drive|select|select\.\.\.|select \.\.\.)$/i;
  var EEO_HEAD = /equal employment|equal (employment )?opportunity|self-identification|self identification|\beeo|demographic|voluntary/i;
  function clean(s) { return (s || '').replace(/\s+/g, ' ').trim(); }
  function textOf(el) {
    if (!el) return '';
    var c = el.cloneNode(true);
    c.querySelectorAll('input,select,textarea,option,button,script,style,ul[data-qa="multiple-choice"]').forEach(function (n) { n.remove(); });
    return clean(c.textContent);
  }
  function stripMarks(s) { return clean((s || '').replace(/[*✱]/g, ' ')); }
  function rendered(el) { return el.getClientRects().length > 0; }
  function reqClass(el) { return !!el && (/required/i.test(el.className || '') || !!el.querySelector('.required,[class*="required"]')); }
  function labelFor(el, group) {
    var cands = [];
    if (!group && el.id) {
      var ls = document.querySelectorAll('label[for="' + CSS.escape(el.id) + '"]');
      for (var i = 0; i < ls.length; i++) cands.push([textOf(ls[i]), ls[i]]);
    }
    var lb = el.getAttribute('aria-labelledby');
    if (lb) { var e1 = document.getElementById(lb.split(/\s+/)[0]); cands.push([clean(lb.split(/\s+/).map(function (x) { return textOf(document.getElementById(x)); }).join(' ')), e1]); }
    var grp = el.closest('[role="group"][aria-labelledby],[role="radiogroup"][aria-labelledby]');
    if (grp) { var ge = document.getElementById(grp.getAttribute('aria-labelledby')); cands.push([textOf(ge), ge]); }
    if (cfg.container && cfg.labelSel) {
      var cont = el.closest(cfg.container);
      if (cont) { var cl = cont.querySelector(cfg.labelSel); if (cl) cands.push([textOf(cl), cl]); }
    }
    if (!group) { var wrap = el.closest('label'); if (wrap) cands.push([textOf(wrap), wrap]); }
    var fs = el.closest('fieldset');
    if (fs) { var lg = fs.querySelector('legend'); if (lg) cands.push([textOf(lg), lg]); }
    cands.push([clean(el.getAttribute('aria-label')), null]);
    if (!group) cands.push([clean(el.getAttribute('placeholder')), null]);
    for (var k = 0; k < cands.length; k++) {
      var t = cands[k][0];
      if (t && !GENERIC.test(stripMarks(t))) return { text: t, el: cands[k][1] };
    }
    return { text: el.name || el.id || '', el: null };
  }
  function inEeo(el) {
    if (cfg.eeoSel && el.closest(cfg.eeoSel)) return true;
    for (var a = el.parentElement; a && a !== document.body; a = a.parentElement) {
      var h = a.querySelector(':scope > h1, :scope > h2, :scope > h3, :scope > h4, :scope > legend');
      if (h && EEO_HEAD.test(textOf(h))) return true;
    }
    return false;
  }
  function isCustom(el) { return !!(cfg.customSel && el.closest(cfg.customSel)); }
  var used = {};
  function uniqueId(base) {
    var id = base || 'field';
    var n = 1;
    while (used[id]) id = base + '__' + (++n);
    used[id] = true;
    return id;
  }
  function optionLabel(input) {
    var t = '';
    if (input.id) { var l = document.querySelector('label[for="' + CSS.escape(input.id) + '"]'); if (l) t = textOf(l); }
    if (!t) { var w = input.closest('label'); if (w) t = textOf(w); }
    if (!t && input.nextSibling) t = clean(input.nextSibling.textContent);
    return t || input.value;
  }
  function base(el, label) {
    var raw = label.text;
    var required = !!el.required || el.getAttribute('aria-required') === 'true' || /[*✱]\s*$/.test(raw) || reqClass(label.el);
    return { name: el.name || '', domId: el.id || '', tag: el.tagName.toLowerCase(), label: stripMarks(raw), required: required,
      eeo: inEeo(el), custom: isCustom(el), combobox: false, buttons: false, options: [], optionValues: [], maxLength: null };
  }
  var out = [];
  var groups = {};
  var controls = root.querySelectorAll('input, select, textarea');
  for (var i = 0; i < controls.length; i++) {
    var el = controls[i];
    var type = (el.getAttribute('type') || (el.tagName === 'SELECT' ? 'select' : el.tagName === 'TEXTAREA' ? 'textarea' : 'text')).toLowerCase();
    if (['hidden', 'submit', 'button', 'reset', 'image', 'password', 'search'].indexOf(type) >= 0) continue;
    if (el.disabled) continue;
    if (type !== 'file' && !rendered(el)) continue;
    if (el.closest('.g-recaptcha,.h-captcha,.cf-turnstile')) continue;
    // Ashby's "Autofill from resume" upload parses the resume client-side; it is not the resume field.
    if (el.closest('[class*="autofill"]')) continue;
    if (type === 'radio' || (type === 'checkbox' && el.name && root.querySelectorAll('input[type="checkbox"][name="' + CSS.escape(el.name) + '"]').length > 1)) {
      var key = type + ':' + el.name;
      if (!groups[key]) {
        var f = base(el, labelFor(el, true));
        f.kind = type; f.type = type; f.id = uniqueId(el.name || el.id); f.value = '';
        groups[key] = f; out.push(f);
      }
      var g = groups[key];
      g.options.push(optionLabel(el)); g.optionValues.push(el.value);
      if (el.required) g.required = true;
      if (el.checked) g.value = g.value ? g.value + ',' + optionLabel(el) : optionLabel(el);
      el.setAttribute('data-plug-id', g.id);
      continue;
    }
    var fld = base(el, labelFor(el, false));
    fld.type = type;
    if (el.tagName === 'SELECT') {
      fld.kind = 'select';
      for (var o = 0; o < el.options.length; o++) {
        var op = el.options[o];
        if (op.value === '' && /^(select|please select|choose|--)/i.test(clean(op.textContent) || 'select')) continue;
        if (op.value === '' && !clean(op.textContent)) continue;
        fld.options.push(clean(op.textContent)); fld.optionValues.push(op.value);
      }
      fld.value = el.selectedIndex >= 0 && el.options[el.selectedIndex] && el.options[el.selectedIndex].value !== '' ? clean(el.options[el.selectedIndex].textContent) : '';
    } else if (el.getAttribute('role') === 'combobox') {
      fld.kind = 'select'; fld.combobox = true;
      var lbx = document.getElementById(el.getAttribute('aria-controls') || '');
      if (lbx) lbx.querySelectorAll('[role="option"]').forEach(function (x) { fld.options.push(clean(x.textContent)); fld.optionValues.push(clean(x.textContent)); });
      var sv = el.closest('[class*="value-container"]') || el.parentElement;
      var single = sv && sv.querySelector('[class*="single-value"]');
      fld.value = single ? clean(single.textContent) : (el.value || '');
    } else if (el.tagName === 'TEXTAREA') {
      fld.kind = 'textarea'; fld.value = el.value;
    } else if (type === 'file') {
      fld.kind = 'file'; fld.value = el.files && el.files.length ? el.files[0].name : '';
    } else if (type === 'checkbox') {
      fld.kind = 'checkbox'; fld.value = el.checked ? 'true' : '';
    } else {
      fld.kind = ({ email: 'email', tel: 'tel', url: 'url', date: 'date', number: 'number', month: 'date' })[type] || 'text';
      fld.value = el.value;
    }
    if (el.maxLength && el.maxLength > 0 && el.maxLength < 100000 && (fld.kind === 'textarea' || fld.maxLength === null)) fld.maxLength = el.maxLength;
    fld.id = uniqueId(el.id || el.name || ('field_' + i));
    el.setAttribute('data-plug-id', fld.id);
    out.push(fld);
  }
  // Button groups (Ashby yes/no): a question container with option buttons and no visible native control.
  if (cfg.container) {
    root.querySelectorAll(cfg.container).forEach(function (c) {
      var btns = c.querySelectorAll('[role="group"] button, button[aria-pressed], [class*="yesno"] button');
      if (!btns.length) return;
      var visible = Array.prototype.filter.call(c.querySelectorAll('input:not([type="hidden"]), select, textarea'), rendered);
      if (visible.length) return;
      var hidden = c.querySelector('input[type="hidden"]');
      var grp = c.querySelector('[role="group"]') || btns[0].parentElement;
      var anchor = hidden || grp;
      var lab = cfg.labelSel ? c.querySelector(cfg.labelSel) : null;
      var f = base(anchor, lab ? { text: textOf(lab), el: lab } : labelFor(grp, true));
      f.kind = 'radio'; f.type = 'buttons'; f.buttons = true;
      f.custom = f.custom || isCustom(c);
      Array.prototype.forEach.call(btns, function (b) { f.options.push(clean(b.textContent)); f.optionValues.push(b.getAttribute('data-value') || clean(b.textContent)); });
      var pressed = c.querySelector('button[aria-pressed="true"], button[class*="active"], button[class*="selected"]');
      f.value = hidden && hidden.value ? hidden.value : pressed ? clean(pressed.textContent) : '';
      f.id = uniqueId((hidden && (hidden.name || hidden.id)) || (lab && lab.getAttribute('for')) || grp.id || 'buttons');
      c.setAttribute('data-plug-id', f.id);
      out.push(f);
    });
  }
  return out;
})`;

export async function extractFields(page: Page, cfg: ExtractConfig): Promise<RawField[]> {
  return (await page.evaluate(`${EXTRACT_FIELDS_JS}(${JSON.stringify(cfg)})`)) as RawField[];
}

export function cssString(s: string): string {
  return `"${s.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`;
}
