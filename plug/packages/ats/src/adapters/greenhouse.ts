// Greenhouse: job-boards.greenhouse.io/<board>/jobs/<id> (current React board) and the classic
// boards.greenhouse.io/<board>/jobs/<id> / embed (#application_form, job_application[...] names).
import { createAdapter } from "./base";

export const greenhouse = createAdapter({
  name: "greenhouse",
  hosts: /(^|\.)greenhouse\.io$/i,
  htmlHints: [/job-boards\.greenhouse\.io|boards\.greenhouse\.io|grnhse_app|application--form|id="application_form"/i],
  roots: ["#application-form", "#application_form", "form.application--form", "#grnhse_app form"],
  eeoSel: "#eeoc_fields, .eeoc__container, #demographic_questions, .demographic-question-section",
  customSel: "#custom_fields, .application--questions-custom",
  submit: "#application-form button[type=submit], #submit_app, form.application--form button[type=submit], #application_form input[type=button][value*=Submit i], #application_form button[type=submit]",
  confirmationSel: "#application_confirmation, .application-confirmation, #application_confirmation_content",
  errorSel: "[role=alert], .error-banner, .helper-text--error, .field-error-msg, #error_flash",
});
