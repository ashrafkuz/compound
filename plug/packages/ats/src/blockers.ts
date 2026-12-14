// Blocker detection. Plug never works around these (docs/07 rules 3, 5, 6): it reports them so the
// application goes to "needs you".
import type { Page } from "playwright";
import type { Blocker } from "@plug/core";

export const BLOCKERS_JS = String.raw`(function (opts) {
  var out = [];
  function visible(el) {
    var r = el.getBoundingClientRect();
    var cs = getComputedStyle(el);
    return r.width > 0 && r.height > 0 && cs.visibility !== 'hidden' && cs.display !== 'none';
  }
  function any(sel) { return Array.prototype.some.call(document.querySelectorAll(sel), visible); }
  // CAPTCHA widgets. Invisible reCAPTCHA v3 (just a badge, no challenge) is not a blocker.
  var captchas = [
    ['reCAPTCHA', 'iframe[src*="recaptcha/api2/anchor"], iframe[src*="recaptcha/enterprise/anchor"], iframe[title="reCAPTCHA"], iframe[src*="recaptcha/api2/bframe"], .g-recaptcha:not([data-size="invisible"])'],
    ['hCaptcha', 'iframe[src*="hcaptcha"], iframe[title*="hCaptcha"], .h-captcha:not([data-size="invisible"])'],
    ['Cloudflare Turnstile', 'iframe[src*="challenges.cloudflare.com"], iframe[title*="Cloudflare"], .cf-turnstile'],
    ['Arkose FunCaptcha', 'iframe[src*="arkoselabs"], iframe[src*="funcaptcha"]'],
    ['PerimeterX', '#px-captcha'],
  ];
  for (var i = 0; i < captchas.length; i++) {
    if (any(captchas[i][1])) { out.push({ kind: 'captcha', message: 'This application has a ' + captchas[i][0] + ' check. Plug does not solve CAPTCHAs, so you need to finish this one yourself.' }); break; }
  }
  var text = (document.body ? document.body.innerText : '') || '';
  var hasForm = opts.roots.some(function (s) { return !!document.querySelector(s); });
  var accountText = /(sign in|log in|login|create an account|create account|register)\s+(to|and)\s+apply|you need an account|need to (sign in|log in|create an account)|sign in to continue|create your candidate (account|profile)/i;
  var password = any('input[type="password"]');
  if (accountText.test(text) && !hasForm) {
    out.push({ kind: 'account_wall', message: 'This portal needs an account before you can apply. Plug never creates accounts for you, so sign in or sign up yourself and Plug will have your answers ready.' });
  } else if (password) {
    out.push({ kind: 'login', message: 'This page asks for a password. Plug never signs in for you or stores portal passwords.' });
  }
  var actionable = Array.prototype.filter.call(document.querySelectorAll('a, button'), visible);
  var assessHost = /codesignal\.com|hackerrank\.com|codility\.com|pymetrics|testgorilla|shl\.com|talentlens|criteriacorp|assessment/i;
  var assessText = /\b(online |coding |skills? |cognitive )?assessment\b|coding challenge|online test|take the test|aptitude test/i;
  var videoText = /video interview|record (a|your) video|one-way video|hirevue|spark ?hire|willo|vidcruiter|async(hronous)? video/i;
  var assessment = null, video = null;
  actionable.forEach(function (a) {
    var t = (a.innerText || '') + ' ' + (a.getAttribute('href') || '');
    if (!video && videoText.test(t)) video = a;
    else if (!assessment && (assessText.test(a.innerText || '') || assessHost.test(a.getAttribute('href') || ''))) assessment = a;
  });
  var formText = '';
  opts.roots.forEach(function (s) { var f = document.querySelector(s); if (f) formText += ' ' + (f.innerText || ''); });
  if (!video && videoText.test(formText)) video = true;
  if (!assessment && /complete (the|an|our) (online )?assessment|requires an (online )?assessment|assessment (link|completion code)/i.test(formText)) assessment = true;
  if (assessment) out.push({ kind: 'assessment', message: 'This application includes an assessment. Plug never takes tests for you, so this one is yours to finish.' });
  if (video) out.push({ kind: 'video_interview', message: 'This application asks for a recorded video interview. That one is yours to do.' });
  return out;
})`;

export async function detectBlockers(page: Page, roots: string[] = ["form"]): Promise<Blocker[]> {
  return (await page.evaluate(`${BLOCKERS_JS}(${JSON.stringify({ roots })})`)) as Blocker[];
}
