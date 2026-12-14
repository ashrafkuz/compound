# ATS fixtures

Two kinds of saved pages, all synthetic (fictional firms, the synthetic student from `makeStudent()`):

- `mock-*.html`: recorded from `apps/mock-ats` by `npx tsx packages/ats/scripts/record-mock-fixtures.ts`.
  Re-record after changing the mock's markup.
- `real-*.html`: hand-written to follow each ATS's real hosted apply form, so the adapters are tested against
  markup they will meet in production and not only against our own mock.
- `Maya_Testwell_Resume.pdf`: a tiny generated one-page PDF used for uploads.

The network in the build environment blocked the ATS hosts and docs on 2026-12-14, so the notes below come from
prior knowledge of the live pages and public API docs. Re-check them against a live page (read-only) before
enabling an adapter in production (docs/08 #8), and update the `real-*` fixtures if the markup moved.

## Greenhouse

Apply URLs: `https://job-boards.greenhouse.io/<board>/jobs/<id>` (current React board), the classic
`https://boards.greenhouse.io/<board>/jobs/<id>` and the embed `boards.greenhouse.io/embed/job_app?for=<board>&token=<id>`
(employer sites use `?gh_jid=<id>`).

- Current board (`real-greenhouse-job-boards.html`): `form#application-form.application--form`. Each field is
  `.field-wrapper > .text-input-wrapper > .input-wrapper` with `<label id="X-label" for="X">Label<span aria-hidden="true">*</span></label>`
  and `<input id="X" aria-required="true">`. Ids: `first_name`, `last_name`, `preferred_name`, `email`, `phone`,
  `resume`, `cover_letter`, custom questions `question_<number>`, education `school--0`, `degree--0`, `discipline--0`,
  `end-year--0`. Resume/cover letter: `div.file-upload[role=group][aria-labelledby=upload-label-resume]` with a
  visually hidden `input#resume[type=file]` whose own label just says "Attach" (so label lookup must skip generic
  labels and use the group's label). Every select is a react-select combobox (`input[role=combobox]`, menu with
  `[role=listbox]`/`[role=option]` only while open, chosen value in `.select__single-value`). EEOC block
  `.eeoc__container#eeoc_fields` with `gender`, `hispanic_ethnicity`, `race`, `veteran_status`, `disability_status`;
  options "Decline To Self Identify", "I don't wish to answer", "I do not want to answer". Submit:
  `button[type=submit]` "Submit application". Invisible reCAPTCHA Enterprise badge on many boards (not a challenge).
  Confirmation: "Thank you for applying." at `.../confirmation`.
- Classic (`real-greenhouse-classic.html`): `form#application_form` posting multipart, names
  `job_application[first_name|last_name|email|phone|resume|cover_letter]`, custom answers
  `job_application[answers_attributes][N][text_value|boolean_value]` + hidden `question_id`, labels wrap inputs with
  `<span class="asterisk">*</span>`, EEOC selects `job_application[gender|race|veteran_status|disability_status]`,
  submit `input#submit_app[type=button]`.
- Listing API: `GET https://boards-api.greenhouse.io/v1/boards/{board}/jobs?content=true` ->
  `{ jobs: [{ absolute_url, data_compliance, internal_job_id, location: { name }, metadata, id, updated_at,
  requisition_id, title, company_name, first_published, content (HTML-escaped), departments, offices }], meta: { total } }`.

## Lever

Apply URL: `https://jobs.lever.co/<company>/<posting uuid>/apply` (the posting page without `/apply` has an
"Apply for this job" button).

- `real-lever-apply.html`: `form#application-form` (POST multipart to the same URL). Sections
  `div.section.application-form` with `<h4>`; each question `li.application-question` with
  `div.application-label` text and `<span class="required">✱</span>`. Names: `resume` (`#resume-upload-input`,
  hidden behind "ATTACH RESUME/CV"), `name`, `pronouns` (checkboxes), `email`, `phone`, `location`
  (`#location-input` typeahead + hidden `selectedLocation`), `org`, `urls[LinkedIn]`, `urls[GitHub]`,
  `urls[Portfolio]`, `urls[Other]`. Custom questions are "cards": `cards[<card uuid>][field<N>]` plus a hidden
  `cards[<uuid>][baseTemplate]` JSON; multiple choice as radio lists (`ul[data-qa=multiple-choice]`), dropdowns as
  `<select>`, checkboxes, text and textarea. EEO survey (`eeo[gender]`, `eeo[race]`, `eeo[veteran]`,
  `eeo[disability]`, plus disability signature fields on some accounts) with "Decline to self-identify" /
  "I don't wish to answer". `comments` textarea "Additional information". hCaptcha, usually invisible
  (`data-size=invisible`). Submit `#btn-submit[data-qa=btn-submit]`. Confirmation "Application submitted!" at
  `.../thanks`.
- Listing API: `GET https://api.lever.co/v0/postings/{company}?mode=json` -> array of `{ id, text, categories:
  { commitment, department, location, team, allLocations }, country, workplaceType, description, descriptionPlain,
  lists: [{ text, content }], additional, additionalPlain, hostedUrl, applyUrl, createdAt (ms) }`.

## Ashby

Apply URL: `https://jobs.ashbyhq.com/<org>/<job uuid>/application` (the bare job URL is the Overview tab).

- `real-ashby-application.html`: React app with hashed classes plus stable hooks:
  `.ashby-application-form-container`, `.ashby-application-form-section-container`,
  `.ashby-application-form-field-entry`, `label.ashby-application-form-question-title` (required is a `_required_*`
  class with a CSS `::after` asterisk, not text). System fields `_systemfield_name`, `_systemfield_email`,
  `_systemfield_location` (typeahead), `_systemfield_resume`; custom fields use UUID ids. Booleans are a Yes/No
  button pair (no native input). Multi-select as checkbox fieldsets. An "Autofill from resume" upload at the top is
  not the resume field. EEO section ("U.S. Equal Employment Opportunity Information") with
  `_systemfield_eeoc_gender|race|veteran_status|disability_status`. Submit
  `button.ashby-application-form-submit-button` "Submit Application" (submitted through Ashby's API, no form
  action). Confirmation "Thank you for applying" / "Your application was successfully submitted".
- Listing API: `GET https://api.ashbyhq.com/posting-api/job-board/{board}?includeCompensation=true` ->
  `{ apiVersion: "1", jobs: [{ id, title, department, team, employmentType, location, secondaryLocations,
  publishedAt, isListed, isRemote, workplaceType, address: { postalAddress }, jobUrl, applyUrl, descriptionHtml,
  descriptionPlain, compensation? }] }`.

## Mock ATS differences (on purpose)

The mock uses native `<select>`s on Greenhouse (the real board uses react-select; covered by the real fixture),
numeric posting ids on Lever and Ashby (the seed's 1000 to 1059, so apply URLs match `applyUrlFor` in the seed),
and a real multipart form post on all three so the server can store what was sent. Ids ending 7 show a visible
CAPTCHA widget (reCAPTCHA, hCaptcha, Turnstile), 8 an account wall, 9 an assessment link and code field; ids where
`id % 5 === 3` ask "Did you use AI tools to help with this application?".
