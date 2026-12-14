// Lever: jobs.lever.co/<company>/<posting> (description) and .../apply (form #application-form).
// Fields: name, email, phone, location, org, urls[...], resume, cards[<uuid>][fieldN] custom questions, eeo[...].
import { createAdapter } from "./base";

export const lever = createAdapter({
  name: "lever",
  hosts: /(^|\.)lever\.co$/i,
  htmlHints: [/jobs\.lever\.co|cards\[[0-9a-f-]{36}\]\[field\d+\]|application-question/i],
  roots: ["#application-form", "form.application-form", ".application-page form", "form[action$='/apply']"],
  container: ".application-question",
  labelSel: ".application-label",
  eeoSel: "[data-qa=eeo-section], .eeo-survey, .eeo-section",
  customSel: ".custom-question, [data-qa=additional-cards]",
  submit: "#btn-submit, button[data-qa=btn-submit], button.template-btn-submit",
  confirmationSel: "[data-qa=msg-submit-success], .application-confirmation, .msg-submit-success",
  errorSel: "[role=alert], .error-banner, .application-error, .error-message",
  applicationUrl: (url) => {
    const u = new URL(url);
    if (/\/apply\/?$/.test(u.pathname)) return null;
    u.pathname = u.pathname.replace(/\/$/, "") + "/apply";
    return u.toString();
  },
});
