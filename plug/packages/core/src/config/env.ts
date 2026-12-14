/** Read env lazily so tests can set values before first use. */
export const env = {
  get appUrl() { return process.env.APP_URL ?? "http://localhost:3000"; },
  get allowedEmailDomains() {
    return (process.env.ALLOWED_EMAIL_DOMAINS ?? "berkeley.edu").split(",").map((d) => d.trim().toLowerCase()).filter(Boolean);
  },
  get allowAnyEdu() { return process.env.ALLOW_ANY_EDU === "true"; },
  get adminEmails() {
    return (process.env.ADMIN_EMAILS ?? "").split(",").map((d) => d.trim().toLowerCase()).filter(Boolean);
  },
  get autoSubmitGlobalEnabled() { return process.env.AUTO_SUBMIT_GLOBAL_ENABLED === "true"; },
  get crawlerContactEmail() { return process.env.CRAWLER_CONTACT_EMAIL ?? "crawler@plug.example"; },
  get inboundDomain() { return process.env.INBOUND_EMAIL_DOMAIN ?? "in.plug.example"; },
  get environment(): "local" | "staging" | "production" {
    const v = process.env.PLUG_ENV;
    return v === "production" || v === "staging" ? v : "local";
  },
  /** Real ATS hosts may only be submitted to in production. Everywhere else only the mock ATS. */
  get allowRealSubmissions() { return process.env.PLUG_ENV === "production" && process.env.ALLOW_REAL_SUBMISSIONS === "true"; },
};
