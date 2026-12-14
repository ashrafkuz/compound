// Ashby: jobs.ashbyhq.com/<org>/<job> (overview) and .../application (React form). System fields are
// _systemfield_name / _systemfield_email / _systemfield_resume; custom fields use UUID ids; yes/no questions are
// button pairs; the EEO block is a separate section.
import { createAdapter } from "./base";

export const ashby = createAdapter({
  name: "ashby",
  hosts: /(^|\.)ashbyhq\.com$/i,
  htmlHints: [/jobs\.ashbyhq\.com|ashby-application-form|_systemfield_/i],
  roots: [".ashby-application-form-container form", ".ashby-application-form-container", "form:has([name=_systemfield_email])"],
  container: ".ashby-application-form-field-entry",
  labelSel: ".ashby-application-form-question-title",
  eeoSel: ".ashby-application-form-eeoc-section, [class*=eeoc]",
  submit: "button.ashby-application-form-submit-button, .ashby-application-form-container button[type=submit]",
  confirmationSel: ".ashby-application-form-success-container, [class*=success-container]",
  errorSel: "[role=alert], .error-banner, [class*=_error_]",
  applicationUrl: (url) => {
    const u = new URL(url);
    if (/\/application\/?$/.test(u.pathname)) return null;
    u.pathname = u.pathname.replace(/\/$/, "") + "/application";
    return u.toString();
  },
});
