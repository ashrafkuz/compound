// HTML for the mock apply pages. Each ATS's page follows the structure, class names, ids and field names of the
// real hosted apply form (see packages/ats/test/fixtures/README.md for the notes these were modeled on), with
// native controls so a plain multipart POST carries everything back to the mock server.
import { jobFeatures, type MockJob } from "./catalog";
import type { MockField, MockForm } from "./forms";

export function esc(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}

const attr = (name: string, v: string | number | boolean | undefined | null) =>
  v === undefined || v === null || v === false || v === "" ? "" : v === true ? ` ${name}` : ` ${name}="${esc(String(v))}"`;

function page(title: string, ats: string, body: string, head = ""): string {
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="generator" content="plug-mock-ats">
<meta name="plug-mock-ats" content="${ats}">
<title>${esc(title)}</title>
<style>
body{font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Helvetica,Arial,sans-serif;margin:0;color:#1f2933;background:#fff}
main,.page-centered,.ashby-job-posting-right-pane{max-width:760px;margin:0 auto;padding:24px}
label,.application-label,.label{display:block;font-weight:600;margin:14px 0 6px}
input[type=text],input[type=email],input[type=tel],input[type=url],input[type=password],textarea,select{width:100%;box-sizing:border-box;padding:8px;border:1px solid #c5ccd3;border-radius:4px;font:inherit}
textarea{min-height:120px}
.visually-hidden{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0)}
.btn,.template-btn-submit,.ashby-application-form-submit-button{margin-top:24px;padding:10px 22px;border-radius:999px;border:0;background:#1f2933;color:#fff;font-weight:600;cursor:pointer}
.error-banner{border:1px solid #c0392b;background:#fdecea;color:#7b241c;padding:12px;border-radius:4px}
ul{list-style:none;padding:0}
._yesno_ button[aria-pressed=true]{background:#1f2933;color:#fff}
.captcha-frame{border:1px solid #d3d3d3;border-radius:3px}
</style>
${head}
</head>
<body>
${body}
</body>
</html>`;
}

function errorBanner(errors: string[]): string {
  if (!errors.length) return "";
  return `<div class="error-banner" role="alert" id="error-banner"><p>Please fix the following and submit again:</p><ul>${errors
    .map((e) => `<li class="error-message">${esc(e)}</li>`)
    .join("")}</ul></div>`;
}

function assessmentNotice(job: MockJob, ats: string): string {
  if (!jobFeatures(job.id).assessment) return "";
  return `<div class="assessment-notice" data-qa="assessment-notice"><p>This program requires an online assessment before you apply.
<a class="assessment-link" href="/assessment/${ats}/${esc(job.firm.slug)}/${esc(job.id)}" target="_blank" rel="noopener">Start the online assessment</a>.
Enter the completion code you receive below.</p></div>`;
}

const RECAPTCHA = `<div class="field-wrapper captcha"><div id="recaptcha" class="g-recaptcha" data-sitekey="6LfMOCKmockMOCKmockMOCKmockMOCKmockMOCK0"><div style="width:304px;height:78px">
<iframe title="reCAPTCHA" class="captcha-frame" src="/__captcha/recaptcha/api2/anchor?k=mock&amp;size=normal" width="304" height="78" frameborder="0" scrolling="no" name="a-mock"></iframe></div>
<textarea id="g-recaptcha-response" name="g-recaptcha-response" class="g-recaptcha-response" style="display:none"></textarea></div></div>`;
const HCAPTCHA = `<div class="application-question h-captcha-question"><div id="h-captcha" class="h-captcha" data-sitekey="10000000-ffff-ffff-ffff-mock00000001">
<iframe title="Widget containing checkbox for hCaptcha security challenge" class="captcha-frame" src="/__captcha/hcaptcha/checkbox.html#frame=checkbox" width="303" height="78" frameborder="0" scrolling="no" data-hcaptcha-widget-id="mock"></iframe>
<textarea name="h-captcha-response" style="display:none"></textarea></div></div>`;
const TURNSTILE = `<div class="ashby-application-form-field-entry captcha"><div class="cf-turnstile" data-sitekey="0x4AAAAAAAMOCKmock">
<iframe title="Widget containing a Cloudflare security challenge" class="captcha-frame" src="/__captcha/turnstile/challenges.cloudflare.com/cdn-cgi/challenge-platform/mock" width="300" height="65" frameborder="0"></iframe>
<input type="hidden" name="cf-turnstile-response" value=""></div></div>`;

// ---------- Greenhouse ----------

function ghRequired(fd: MockField) {
  return fd.required ? `<span aria-hidden="true">*</span>` : "";
}

function ghField(fd: MockField): string {
  const req = attr("aria-required", fd.required ? "true" : undefined);
  if (fd.kind === "file") {
    return `<div class="field-wrapper"><div class="file-upload" role="group" aria-labelledby="upload-label-${fd.domId}">
<div id="upload-label-${fd.domId}" class="label upload-label">${esc(fd.label)}${ghRequired(fd)}</div>
<div class="file-upload__wrapper"><div class="secondary-button"><button type="button" class="btn btn--pill" onclick="document.getElementById('${fd.domId}').click()">Attach</button>
<label for="${fd.domId}" class="visually-hidden">Attach</label><input id="${fd.domId}" name="${esc(fd.name)}" class="visually-hidden" type="file" accept=".pdf,.doc,.docx,.txt,.rtf"${req}></div>
<button type="button" class="btn btn--pill">Dropbox</button><button type="button" class="btn btn--pill">Enter manually</button></div>
${fd.hint ? `<p class="file-upload__filetypes">${esc(fd.hint)}</p>` : ""}</div></div>`;
  }
  const label = `<label id="${fd.domId}-label" for="${fd.domId}" class="label label">${esc(fd.label)}${ghRequired(fd)}</label>`;
  if (fd.kind === "select") {
    const options = [`<option value="">Select...</option>`, ...(fd.options ?? []).map((o) => `<option value="${esc(o.value)}">${esc(o.label)}</option>`)].join("");
    return `<div class="field-wrapper"><div class="select"><div class="select__container">${label}<select id="${fd.domId}" name="${esc(fd.name)}" class="select__input"${req}>${options}</select></div></div></div>`;
  }
  if (fd.kind === "textarea") {
    return `<div class="field-wrapper"><div class="text-input-wrapper"><div class="input-wrapper">${label}<textarea id="${fd.domId}" name="${esc(fd.name)}" class="input input__multi-line" aria-label="${esc(fd.label)}"${req}${attr("maxlength", fd.maxLength)}></textarea></div></div></div>`;
  }
  const type = fd.kind === "email" ? "email" : fd.kind === "tel" ? "tel" : "text";
  const ac = { first_name: "given-name", last_name: "family-name", email: "email", phone: "tel" }[fd.key];
  return `<div class="field-wrapper"><div class="text-input-wrapper"><div class="input-wrapper">${label}<input id="${fd.domId}" name="${esc(fd.name)}" class="input input__single-line" aria-label="${esc(fd.label)}" aria-invalid="false"${req} type="${type}" maxlength="255"${attr("autocomplete", ac)}${attr("placeholder", fd.placeholder)} value=""></div></div></div>`;
}

export function renderGreenhouse(form: MockForm, errors: string[] = []): string {
  const { job } = form;
  const std = form.fields.filter((f) => f.section === "standard").map(ghField).join("\n");
  const edu = form.fields.filter((f) => f.section === "education").map(ghField).join("\n");
  const custom = form.fields.filter((f) => f.section === "custom").map(ghField).join("\n");
  const eeo = form.fields.filter((f) => f.section === "eeo").map(ghField).join("\n");
  const body = `<div id="app_body" class="job-post">
<main>
<div class="job__header"><div class="logo-container"><img class="logo" alt="${esc(job.firm.name)} Logo" src="data:image/gif;base64,R0lGODlhAQABAAAAACw="></div>
<h1 class="section-header section-header--large font-primary">${esc(job.title)}</h1><div class="job__location"><div>${esc(job.location)}</div></div></div>
<div class="job__description body">${job.descriptionHtml}</div>
<div class="application--container" id="application">
${errorBanner(errors)}
<form id="application-form" class="application--form" method="post" action="/greenhouse/${esc(job.firm.slug)}/jobs/${esc(job.id)}" enctype="multipart/form-data" novalidate>
<div class="application--questions">
<div class="application--header"><h2 class="section-header section-header--large font-primary">Apply for this job</h2><div class="indicates-required"><span aria-hidden="true">*</span> indicates a required field</div></div>
${std}
<div class="education--container"><h3 class="section-header section-header--medium">Education</h3><div class="education--form">${edu}</div></div>
${assessmentNotice(job, "greenhouse")}
<div id="custom_fields" class="application--questions-custom">${custom}</div>
</div>
<div class="eeoc__container" id="eeoc_fields"><div class="demographic-question-section">
<h3 class="eeoc__title section-header">Voluntary Self-Identification</h3>
<p class="eeoc__description">For government reporting purposes, we ask candidates to respond to the below self-identification survey. Completion of the form is entirely voluntary. Whatever your decision, it will not be considered in the hiring process or thereafter.</p>
${eeo}</div></div>
${form.captchaField ? RECAPTCHA : ""}
<div class="application--submit"><button type="submit" class="btn btn--pill" id="submit_app">Submit application</button></div>
</form></div></main>
<footer class="footer"><p>Powered by <span class="logo-greenhouse">greenhouse</span> (mock)</p></footer></div>`;
  return page(`Job Application for ${job.title} at ${job.firm.name}`, "greenhouse", body);
}

// ---------- Lever ----------

function lvRequired(fd: MockField) {
  return fd.required ? `<span class="required">✱</span>` : "";
}

function lvControl(fd: MockField): string {
  const req = attr("required", fd.required);
  const id = attr("id", fd.domId);
  if (fd.kind === "select") {
    const options = [`<option value="">Select ...</option>`, ...(fd.options ?? []).map((o) => `<option value="${esc(o.value)}">${esc(o.label)}</option>`)].join("");
    return `<select name="${esc(fd.name)}"${id}${req}>${options}</select>`;
  }
  if (fd.kind === "radio") {
    return `<ul data-qa="multiple-choice">${(fd.options ?? [])
      .map((o) => `<li><label><input type="radio" name="${esc(fd.name)}" value="${esc(o.value)}"${req}><span class="application-answer-alternative">${esc(o.label)}</span></label></li>`)
      .join("")}</ul>`;
  }
  if (fd.kind === "textarea") {
    return `<textarea class="card-field-input" name="${esc(fd.name)}"${id}${req}${attr("placeholder", fd.placeholder)} data-qa="additional-cards"></textarea>`;
  }
  const type = fd.kind === "email" ? "email" : fd.kind === "tel" ? "tel" : "text";
  return `<input type="${type}" name="${esc(fd.name)}"${id}${req}${attr("placeholder", fd.placeholder)} autocomplete="off">`;
}

function lvQuestion(fd: MockField): string {
  if (fd.kind === "file") {
    return `<li class="application-question resume"><label><div class="application-label">${esc(fd.label)}${lvRequired(fd)}</div>
<div class="application-field file-input"><a class="template-btn-utility visible-resume-upload"><span class="icon icon-paperclip"></span><span class="default-label">ATTACH RESUME/CV</span><span class="filename"></span></a>
<input class="application-file-input invisible-resume-upload" id="${fd.domId}" name="${esc(fd.name)}" type="file" tabindex="-1"${attr("required", fd.required)}></div></label></li>`;
  }
  if (fd.section === "custom") {
    const kind = fd.kind === "radio" ? "multiple-choice" : fd.kind === "select" ? "dropdown" : fd.kind === "textarea" ? "textarea" : "text";
    return `<li class="application-question custom-question"><div class="application-label full-width ${kind}">${esc(fd.label)}${lvRequired(fd)}</div><div class="application-field full-width">${lvControl(fd)}</div></li>`;
  }
  return `<li class="application-question"><label><div class="application-label">${esc(fd.label)}${lvRequired(fd)}</div><div class="application-field">${lvControl(fd)}</div></label></li>`;
}

export function renderLever(form: MockForm, errors: string[] = []): string {
  const { job } = form;
  const card = form.fields.find((f) => f.name.startsWith("cards["))?.name.match(/^cards\[([^\]]+)\]/)?.[1] ?? "";
  const by = (s: MockField["section"]) => form.fields.filter((f) => f.section === s && f.key !== "comments").map(lvQuestion).join("\n");
  const comments = form.fields.find((f) => f.key === "comments");
  const base = JSON.stringify({ text: "Application questions", fields: form.fields.filter((f) => f.name.startsWith("cards[")).map((f) => ({ type: f.kind === "radio" ? "multiple-choice" : f.kind, text: f.label, required: f.required, options: (f.options ?? []).map((o) => ({ text: o.label })) })) });
  const body = `<div class="main-header page-full-width section-wrapper"><div class="main-header-content page-centered narrow-section">
<a class="main-header-logo" href="/lever/${esc(job.firm.slug)}"><img alt="${esc(job.firm.name)} logo" src="data:image/gif;base64,R0lGODlhAQABAAAAACw="></a></div></div>
<div class="content-wrapper posting-page"><div class="content"><div class="section-wrapper accent-section page-full-width"><div class="section page-centered">
<div class="posting-headline"><h2>${esc(job.title)}</h2><div class="posting-categories">
<div class="location">${esc(job.location)} /</div><div class="department">${esc(job.department)} /</div><div class="commitment">Internship</div></div></div></div></div>
<div class="section-wrapper page-full-width"><div class="section page-centered" data-qa="job-description">${job.descriptionHtml}</div></div>
<div class="section-wrapper page-full-width"><div class="section page-centered application-form">
${errorBanner(errors)}
<form method="POST" action="/lever/${esc(job.firm.slug)}/${esc(job.id)}/apply" enctype="multipart/form-data" id="application-form">
<input type="hidden" name="accountId" value="${esc(job.firm.slug)}"><input type="hidden" name="timezone" value="">
<div class="section application-form"><h4>Submit your application</h4><ul>${by("standard")}</ul></div>
<div class="section application-form"><h4>Links</h4><ul>${by("links")}</ul></div>
${assessmentNotice(job, "lever")}
<div class="section application-form"><h4>Application questions</h4><input type="hidden" name="cards[${esc(card)}][baseTemplate]" value="${esc(base)}"><ul>${by("custom")}</ul></div>
<div class="section application-form eeo-survey" data-qa="eeo-section"><h4>U.S. Equal Employment Opportunity information <span class="optional">(Completion is voluntary and will not subject you to adverse treatment)</span></h4>
<p class="eeo-description">Our company values diversity. To ensure that we comply with reporting requirements and to learn more about how we can increase diversity in our candidate pool, we invite you to voluntarily provide demographic information in a confidential survey at the end of this application.</p>
<ul>${by("eeo")}</ul></div>
${comments ? `<div class="section application-form"><h4>Additional information</h4><ul class="additional-information"><li class="application-question"><div class="application-field full-width"><textarea name="comments" id="${comments.domId}" placeholder="${esc(comments.placeholder ?? "")}" aria-label="Additional information"></textarea></div></li></ul></div>` : ""}
${form.captchaField ? HCAPTCHA : ""}
<div class="section page-centered last-section-apply"><button type="submit" class="postings-btn template-btn-submit" id="btn-submit" data-qa="btn-submit">Submit application</button></div>
</form></div></div></div></div>
<div class="main-footer page-full-width"><div class="main-footer-text page-centered"><p><a href="/lever/${esc(job.firm.slug)}">${esc(job.firm.name)} Home Page</a></p><a class="image-link" href="#">Jobs powered by lever (mock)</a></div></div>`;
  return page(`${job.firm.name} - ${job.title}`, "lever", body);
}

// ---------- Ashby ----------

function abLabel(fd: MockField, tag: "label" | "legend" = "label") {
  const cls = `_heading_101oc_53${fd.required ? " _required_101oc_92" : ""} _label_1v5e2_43 ashby-application-form-question-title`;
  return tag === "label" ? `<label class="${cls}" id="${fd.domId}-label" for="${fd.domId}">${esc(fd.label)}</label>` : `<legend class="${cls}">${esc(fd.label)}</legend>`;
}

function abField(fd: MockField): string {
  const req = attr("required", fd.required);
  const entry = (inner: string, tag = "div") => `<${tag} class="_fieldEntry_17s6n_33 ashby-application-form-field-entry">${inner}</${tag}>`;
  if (fd.kind === "file") {
    return entry(`${abLabel(fd)}<div class="_container_6k3nb_71"><p class="_instructions_6k3nb_83">Upload File or drag and drop here</p>
<button type="button" class="_button_8wvgw_29 _secondary_8wvgw_148" onclick="document.getElementById('${fd.domId}').click()"><span>Upload File</span></button>
<input id="${fd.domId}" name="${esc(fd.name)}" type="file" style="display:none"${req}></div>`);
  }
  if (fd.kind === "yesno") {
    return entry(`${abLabel(fd)}<div class="_container_y2cw4_29 _yesno_hkyf8_143" role="group" aria-labelledby="${fd.domId}-label">
<button type="button" class="_option_y2cw4_33" aria-pressed="false" data-value="Yes">Yes</button><button type="button" class="_option_y2cw4_33" aria-pressed="false" data-value="No">No</button></div>
<input type="hidden" id="${fd.domId}" name="${esc(fd.name)}" value="">`);
  }
  if (fd.kind === "radio") {
    return entry(`${abLabel(fd, "legend")}<div class="_options_1u3o7_29">${(fd.options ?? [])
      .map((o, i) => `<div class="_option_1u3o7_33"><input type="radio" id="${fd.domId}-${i}" name="${esc(fd.name)}" value="${esc(o.value)}"${req}><label for="${fd.domId}-${i}">${esc(o.label)}</label></div>`)
      .join("")}</div>`, "fieldset");
  }
  if (fd.kind === "textarea") {
    return entry(`${abLabel(fd)}<textarea class="_input_1wkz4_28 _textarea_1wkz4_49" id="${fd.domId}" name="${esc(fd.name)}" placeholder="Type here..."${req}></textarea>`);
  }
  const type = fd.kind === "email" ? "email" : fd.kind === "tel" ? "tel" : fd.kind === "url" ? "url" : "text";
  return entry(`${abLabel(fd)}<input class="_input_1wkz4_28" id="${fd.domId}" name="${esc(fd.name)}" type="${type}" placeholder="${esc(fd.placeholder ?? (type === "email" ? "hello@example.com..." : "Type here..."))}"${req}>`);
}

const YESNO_SCRIPT = `<script>
document.addEventListener('click', function (e) {
  var b = e.target.closest('._yesno_hkyf8_143 button');
  if (!b) return;
  var group = b.parentElement;
  group.querySelectorAll('button').forEach(function (x) { x.setAttribute('aria-pressed', x === b ? 'true' : 'false'); });
  var input = group.parentElement.querySelector('input[type=hidden]');
  if (input) input.value = b.getAttribute('data-value');
});
</script>`;

export function renderAshby(form: MockForm, errors: string[] = []): string {
  const { job } = form;
  const main = form.fields.filter((f) => f.section !== "eeo").map(abField).join("\n");
  const eeo = form.fields.filter((f) => f.section === "eeo").map(abField).join("\n");
  const base = `/ashby/${esc(job.firm.slug)}/${esc(job.id)}`;
  const body = `<div id="root"><div class="_container_ud4nd_29 ashby-job-posting-container">
<div class="ashby-job-posting-header"><h1 class="_title_ud4nd_34 ashby-job-posting-heading">${esc(job.title)}</h1>
<div class="_tabs_ud4nd_57" role="tablist"><a role="tab" href="${base}">Overview</a><a role="tab" aria-selected="true" href="${base}/application">Application</a></div></div>
<div class="ashby-job-posting-left-pane"><div class="_section_101oc_37"><h2>Location</h2><p>${esc(job.location)}</p><h2>Employment Type</h2><p>Intern</p><h2>Department</h2><p>${esc(job.department)}</p></div></div>
<div class="ashby-job-posting-right-pane"><div class="_container_1qvyf_29 ashby-application-form-container">
${errorBanner(errors)}
<form method="post" action="${base}/application" enctype="multipart/form-data" novalidate>
<div class="_section_1qvyf_37 ashby-application-form-section-container">${main}</div>
${assessmentNotice(job, "ashby")}
<div class="_section_1qvyf_37 ashby-application-form-section-container ashby-application-form-eeoc-section"><h2 class="_heading_1qvyf_41">U.S. Equal Employment Opportunity Information</h2>
<p class="_description_1qvyf_50">We are an equal opportunity employer. Providing this information is voluntary and declining to answer will not affect your application.</p>${eeo}</div>
${form.captchaField ? TURNSTILE : ""}
<button type="submit" class="_button_8wvgw_29 _primary_8wvgw_101 ashby-application-form-submit-button">Submit Application</button>
</form></div></div></div>
<footer class="ashby-footer"><p>Powered by Ashby (mock)</p></footer></div>
${YESNO_SCRIPT}`;
  return page(`${job.title} @ ${job.firm.name}`, "ashby", body);
}

export function renderApply(form: MockForm, errors: string[] = []): string {
  if (form.ats === "greenhouse") return renderGreenhouse(form, errors);
  if (form.ats === "lever") return renderLever(form, errors);
  return renderAshby(form, errors);
}

// ---------- Account wall, confirmation, assessment, captcha frames ----------

export function renderAccountWall(job: MockJob): string {
  const body = `<main class="account-wall">
<h1>${esc(job.title)}</h1><p class="company">${esc(job.firm.name)}</p>
<section class="login-panel" id="login">
<h2>Sign in to apply</h2>
<p>You need an account to apply for this job. Sign in or create an account to continue.</p>
<form method="post" action="/__login" class="login-form">
<label for="login-email">Email address</label><input id="login-email" name="email" type="email" autocomplete="username">
<label for="login-password">Password</label><input id="login-password" name="password" type="password" autocomplete="current-password">
<button type="submit" class="btn">Sign in</button>
</form>
<p><a href="/__signup" class="create-account">Create an account</a> &middot; <a href="/__forgot">Forgot your password?</a></p>
</section></main>`;
  return page(`Sign in to apply: ${job.title}`, job.ats, body);
}

export function renderConfirmation(job: MockJob, submissionId: string): string {
  const body =
    job.ats === "greenhouse"
      ? `<main><div class="application-confirmation" id="application_confirmation"><h1 class="section-header section-header--large">Thank you for applying.</h1>
<p>Your application has been received. We will review it right away and, if your application seems like a good fit for the position, we will contact you soon.</p>
<p class="confirmation-meta">${esc(job.firm.name)}: ${esc(job.title)}. Reference ${esc(submissionId)}.</p></div></main>`
      : job.ats === "lever"
        ? `<div class="page-centered"><div class="section application-confirmation" data-qa="msg-submit-success"><h3>Application submitted!</h3>
<p>Thank you for applying to ${esc(job.firm.name)}. We've received your application for ${esc(job.title)} and will be in touch if there's a fit.</p><p class="confirmation-meta">Reference ${esc(submissionId)}.</p></div></div>`
        : `<div class="ashby-application-form-success-container"><h2 class="_title_">Thank you for applying</h2>
<p>Your application to ${esc(job.firm.name)} was successfully submitted. We'll contact you if there are next steps.</p><p class="confirmation-meta">Reference ${esc(submissionId)}.</p></div>`;
  return page(`Application received: ${job.title}`, job.ats, body);
}

export function renderAssessment(job: MockJob): string {
  return page(`Online assessment: ${job.title}`, job.ats, `<main><h1>Online assessment</h1><p>This synthetic assessment stands in for a timed test (think CodeSignal or HackerRank). Plug never takes these for a student.</p></main>`);
}

export function renderCaptchaFrame(kind: string): string {
  const label = kind.includes("hcaptcha") ? "hCaptcha" : kind.includes("turnstile") ? "Cloudflare Turnstile" : "reCAPTCHA";
  return `<!DOCTYPE html><html><head><meta charset="utf-8"><title>${label}</title></head><body style="margin:0;font-family:Arial">
<div class="rc-anchor" role="presentation" style="padding:20px"><span role="checkbox" aria-checked="false" tabindex="0" id="checkbox">&#9744;</span> I'm not a robot <small>${label} (mock widget)</small></div></body></html>`;
}

export function renderIndex(jobs: MockJob[]): string {
  const rows = jobs
    .map((j) => {
      const href = j.ats === "greenhouse" ? `/greenhouse/${j.firm.slug}/jobs/${j.id}` : j.ats === "lever" ? `/lever/${j.firm.slug}/${j.id}` : `/ashby/${j.firm.slug}/${j.id}`;
      return `<tr><td>${j.id}</td><td>${esc(j.firm.name)}</td><td>${j.ats}</td><td><a href="${href}">${esc(j.title)}</a></td></tr>`;
    })
    .join("\n");
  return page("Plug mock ATS", "index", `<main><h1>Plug mock ATS</h1><p>Synthetic Greenhouse, Lever and Ashby apply pages for tests. Ids ending in 7 show a CAPTCHA, 8 an account wall, 9 an assessment.</p>
<table><thead><tr><th>id</th><th>firm</th><th>ats</th><th>title</th></tr></thead><tbody>${rows}</tbody></table></main>`);
}
