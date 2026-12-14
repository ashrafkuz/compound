import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  clearSentEmails, clearSentSms, digestSubject, renderAlert, renderDigest, renderMagicLink, renderReceipt, renderWelcome,
  sendEmail, sendSms, sentEmails, sentSms, SmsNotOptedInError, type DigestData, type RenderedEmail,
} from "../src";

const EM_DASH = /—/;

function checkCommon(e: RenderedEmail) {
  for (const s of [e.subject, e.html, e.text]) expect(s).not.toMatch(EM_DASH);
  expect(e.html).toContain("#FAF8F2"); // paper background
  expect(e.html).toContain("#111111"); // ink text
  expect(e.html).toMatch(/Inter, -apple-system/);
  expect(e.html).toContain("http://localhost:3000/settings?unsubscribe=1");
  expect(e.text).toContain("Plug, Berkeley, CA");
  expect(e.text).toMatch(/Unsubscribe/);
  // Yellow is only ever a background with ink text, never a text color.
  expect(e.html).not.toMatch(/(?<!background-)color:\s*#FFD60A/i);
}

const digest: DigestData = {
  firstName: "Maya", forDate: "2026-12-15",
  needsReview: { count: 2, top: [
    { firm: "Example Capital", title: "Sophomore Insight Program", detail: "Capped firm: you pick which role uses the slot.", cardUrl: "http://localhost:3000/queue/a1", officialUrl: "https://example.com/p" },
    { firm: "Northgate Partners", title: "Early Insight Diversity", detail: "Your DECA finance experience fits.", cardUrl: "http://localhost:3000/queue/a2" },
  ] },
  needsYou: [{ firm: "Bluefin Advisory", title: "Summer Analyst", detail: "Workday needs you to make an account here. Every answer is filled in." }],
  submitted: [{ firm: "Tidepool Labs", title: "Data Intern", detail: "Confirmation saved to your tracker." }, { firm: "Kestrel Data", title: "Sophomore Program", detail: "Sent at 2:14am." }],
  newMatches: [
    { firm: "Copperline Tech", title: "Explore Program", detail: "Fit 82. Your Python project fits.", foundFirst: true },
    { firm: "Larkspur Consulting", title: "Case Competition", detail: "Fit 64." },
    { firm: "Foxglove Software", title: "Freshman Day", detail: "Fit 55." },
  ],
  opensSoon: [{ firm: "Example Capital", title: "Sophomore Diversity Summit", detail: "Opens in about 3 weeks (opened Jan 6 last year)" }],
  closingSoon: [{ firm: "Granite Peak Capital", title: "Summer Analyst", detail: "Closes Dec 19" }],
  statusChanges: [{ firm: "Tidepool Labs", title: "Data Intern", detail: "Interview invite" }],
};

describe("templates", () => {
  it("magic link", async () => {
    const e = await renderMagicLink({ url: "http://localhost:3000/auth/verify?token=abc" });
    checkCommon(e);
    expect(e.subject).toBe("Your Plug sign-in link");
    expect(e.html).toContain("http://localhost:3000/auth/verify?token=abc");
    expect(e.text).toMatch(/expires in 15 minutes/);
  });

  it("welcome explains tonight and the forwarding filter", async () => {
    const e = await renderWelcome({ firstName: "Maya", handle: "maya-testwell" });
    checkCommon(e);
    expect(e.text).toContain("maya-testwell@in.plug.example");
    expect(e.text).toMatch(/Tonight/i);
    expect(e.text).toMatch(/Forward it to/);
    expect(e.text).toMatch(/7:30am/);
  });

  it("digest has every section, the found-first badge and the spec's subject line", async () => {
    const e = await renderDigest(digest);
    checkCommon(e);
    expect(e.subject).toBe("3 new programs, 2 sent, 3 need you");
    for (const s of ["Ready for your tap", "Needs you", "Sent since yesterday", "New matches", "Opens soon", "Closing in 7 days", "Status changes"]) expect(e.text.toUpperCase()).toContain(s.toUpperCase());
    expect(e.text).toContain("Found first");
    expect(e.html).toContain("http://localhost:3000/queue/a1");
    expect(e.html).toContain("https://example.com/p");
    expect(e.text).toContain("Opens in about 3 weeks (opened Jan 6 last year)");
  });

  it("digest subject wording", () => {
    const base = { ...digest, needsReview: { count: 0, top: [] }, needsYou: [], submitted: [], newMatches: [], opensSoon: [], closingSoon: [], statusChanges: [] };
    expect(digestSubject({ ...base, newMatches: [digest.newMatches[0]!], submitted: [digest.submitted[0]!], needsYou: [digest.needsYou[0]!] })).toBe("1 new program, 1 sent, 1 needs you");
    expect(digestSubject(base)).toBe("Nothing new today. Plug is still looking.");
  });

  it("empty digest says so plainly", async () => {
    const e = await renderDigest({ ...digest, needsReview: { count: 0, top: [] }, needsYou: [], submitted: [], newMatches: [], opensSoon: [], closingSoon: [], statusChanges: [] });
    checkCommon(e);
    expect(e.text).toContain("Nothing new since your last update. Plug is still looking.");
  });

  it("alert and receipt", async () => {
    const a = await renderAlert({ kind: "interview", firstName: "Maya", firm: "Tidepool Labs", title: "Data Intern", detail: "They sent an interview invite. It's on your tracker.", url: "http://localhost:3000/tracker" });
    checkCommon(a);
    expect(a.subject).toBe("Tidepool Labs wants to interview you");
    const r = await renderReceipt({ firstName: "Maya", planName: "Season Pass", amountCents: 1900, paidAt: "2026-12-14T00:00:00Z", passEndsAt: "2027-04-14T00:00:00Z", paymentId: "pi_test_123" });
    checkCommon(r);
    expect(r.text).toContain("$19.00");
    expect(r.text).toMatch(/doesn't renew/);
  });

  it("scrubs em dashes that come in through data", async () => {
    const e = await renderDigest({ ...digest, newMatches: [{ firm: "Example Capital", title: "Insight — Day" }] });
    expect(e.html).not.toMatch(EM_DASH);
  });
});

describe("sending", () => {
  const prev = { ...process.env };
  beforeEach(() => { clearSentEmails(); clearSentSms(); });
  afterEach(() => { process.env = { ...prev }; });

  it("without a Resend key, logs and keeps an in-memory outbox", async () => {
    delete process.env.RESEND_API_KEY;
    const e = await renderMagicLink({ url: "http://x" });
    await sendEmail({ to: "maya.testwell@berkeley.edu", ...e });
    expect(sentEmails()).toHaveLength(1);
    expect(sentEmails()[0]).toMatchObject({ provider: "log", subject: "Your Plug sign-in link" });
  });

  it("with a key, calls the Resend REST API with List-Unsubscribe", async () => {
    process.env.RESEND_API_KEY = "re_test";
    const calls: any[] = [];
    const sent = await sendEmail({ to: "a@berkeley.edu", subject: "s", html: "<p>h</p>", text: "h" }, { fetch: async (url, init) => { calls.push({ url, init }); return { ok: true, status: 200, text: async () => '{"id":"em_1"}' }; } });
    expect(sent).toMatchObject({ id: "em_1", provider: "resend" });
    expect(calls[0].url).toBe("https://api.resend.com/emails");
    const body = JSON.parse(calls[0].init.body);
    expect(body.to).toEqual(["a@berkeley.edu"]);
    expect(body.headers["List-Unsubscribe"]).toContain("/settings?unsubscribe=1");
    expect(calls[0].init.headers.Authorization).toBe("Bearer re_test");
  });

  it("SMS is opt-in only and uses Twilio when configured", async () => {
    await expect(sendSms("+15105550100", "hi", { optedIn: false })).rejects.toBeInstanceOf(SmsNotOptedInError);
    await sendSms("+15105550100", "Plug: 2 sent, 1 needs you.", { optedIn: true });
    expect(sentSms()).toHaveLength(1);
    Object.assign(process.env, { TWILIO_ACCOUNT_SID: "AC1", TWILIO_AUTH_TOKEN: "tok", TWILIO_FROM_NUMBER: "+15105550199" });
    const calls: any[] = [];
    await sendSms("+15105550100", "hello", { optedIn: true, fetch: async (url, init) => { calls.push({ url, init }); return { ok: true, status: 201, text: async () => '{"sid":"SM1"}' }; } });
    expect(calls[0].url).toBe("https://api.twilio.com/2010-04-01/Accounts/AC1/Messages.json");
    expect(calls[0].init.body).toContain("To=%2B15105550100");
  });
});
