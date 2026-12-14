import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq, sql } from "drizzle-orm";
import { FakeLlm, normalizeFirm } from "@plug/core";
import { closeDb, getDb, getStorage, resetTestDb, schema as s, seed } from "@plug/db";
import { clearSentEmails, sendEmail, sentEmails } from "@plug/email";
import { classifyInbound, handleInboundEmail, runStudent } from "../src";
import { INBOUND_FIXTURES } from "./fixtures/inbound-emails";
import { stubDeps } from "./stubs";
import { enableAutopilot, giveSeasonPass, putResume, ROSA, userId } from "./helpers";

beforeAll(async () => {
  await resetTestDb();
  await seed(getDb());
});
afterAll(closeDb);

describe("classifyInbound", () => {
  it("gets at least 95% of 20 synthetic emails right (kind and firm)", async () => {
    const firms = (await getDb().select({ name: s.firms.name }).from(s.firms)).map((f) => f.name);
    const llm = new FakeLlm();
    let right = 0;
    const misses: string[] = [];
    for (const f of INBOUND_FIXTURES) {
      const c = await classifyInbound({ from: f.from, subject: f.subject, body: f.body, knownFirms: firms, knownRoles: [] }, llm);
      const firmOk = f.firm === null ? true : !!c.firm && normalizeFirm(c.firm) === normalizeFirm(f.firm);
      if (c.kind === f.kind && firmOk) right++;
      else misses.push(`${f.subject}: got ${c.kind}/${c.firm}`);
    }
    expect(INBOUND_FIXTURES).toHaveLength(20);
    expect(right / INBOUND_FIXTURES.length, misses.join("\n")).toBeGreaterThanOrEqual(0.95);
  });
});

describe("handleInboundEmail", () => {
  let rosa: string;
  let submitted: { id: string; firm: string; title: string };
  const deps = () => ({ db: getDb(), storage: getStorage(), llm: new FakeLlm(), sendEmail, now: () => new Date() });

  beforeAll(async () => {
    rosa = await userId(ROSA);
    await putResume(rosa);
    await giveSeasonPass(rosa);
    await enableAutopilot(rosa, 3);
    await runStudent(rosa, stubDeps().deps);
    const [row] = await getDb().select({ id: s.applications.id, firm: s.firms.name, title: s.programs.title }).from(s.applications)
      .innerJoin(s.programs, eq(s.programs.id, s.applications.programId)).innerJoin(s.firms, eq(s.firms.id, s.programs.firmId))
      .where(eq(s.applications.status, "submitted"));
    submitted = row!;
  });

  async function receive(subject: string, body: string, opts: { raw?: boolean } = {}) {
    const values: typeof s.inboundEmails.$inferInsert = { userId: rosa, fromAddr: "recruiting@firm.example", subject };
    if (opts.raw) {
      const path = `${rosa}/raw-${Date.now()}.eml`;
      await getStorage().put("inbound", path, Buffer.from(body), "message/rfc822");
      values.rawPath = path;
    } else values.bodyText = body;
    const [row] = await getDb().insert(s.inboundEmails).values(values).returning();
    return row!.id;
  }
  const statusOf = async (id: string) => (await getDb().select().from(s.applications).where(eq(s.applications.id, id)))[0]!.status;

  it("moves the matching application forward and logs a status event", async () => {
    const id = await receive(`Interview invitation from ${submitted.firm}`, `Hi Rosa, we would like to invite you to interview for the ${submitted.title} role at ${submitted.firm}. Please schedule a time.`);
    const out = await handleInboundEmail(id, deps());
    expect(out).toMatchObject({ classification: "interview", placed: true, applicationId: submitted.id, statusFrom: "submitted", statusTo: "interview" });
    expect(await statusOf(submitted.id)).toBe("interview");
    const ev = await getDb().select().from(s.applicationEvents).where(eq(s.applicationEvents.applicationId, submitted.id));
    expect(ev.some((e) => e.kind === "status" && e.payload.label === "Interview invite")).toBe(true);
    const [row] = await getDb().select().from(s.inboundEmails).where(eq(s.inboundEmails.id, id));
    expect(row).toMatchObject({ classification: "interview", placed: true, applicationId: submitted.id });
  });

  it("never moves a card backward, and an offer beats a later rejection", async () => {
    const late = await receive(`Thank you for applying to ${submitted.firm}`, `We have received your application to ${submitted.firm}.`, { raw: true });
    expect((await handleInboundEmail(late, deps())).statusTo).toBe("interview");
    const offer = await receive(`Offer from ${submitted.firm}`, `We are pleased to extend you an offer to join ${submitted.firm}.`);
    expect((await handleInboundEmail(offer, deps())).statusTo).toBe("offer");
    const rej = await receive(`${submitted.firm} update`, `Unfortunately we will not be moving forward. ${submitted.firm}`);
    await handleInboundEmail(rej, deps());
    expect(await statusOf(submitted.id)).toBe("offer");
  });

  it("leaves email from an unknown sender unplaced", async () => {
    const id = await receive("Flash sale", "Our biggest sale of the season is here.");
    const out = await handleInboundEmail(id, deps());
    expect(out.placed).toBe(false);
    expect(out.applicationId).toBeNull();
  });

  it("sends an instant interview alert only when the student opted in", async () => {
    clearSentEmails();
    const [other] = await getDb().select({ id: s.applications.id, firm: s.firms.name }).from(s.applications)
      .innerJoin(s.programs, eq(s.programs.id, s.applications.programId)).innerJoin(s.firms, eq(s.firms.id, s.programs.firmId))
      .where(eq(s.applications.status, "submitted"));
    const a = await receive(`Interview with ${other!.firm}`, `${other!.firm} would like to invite you to a first round interview.`);
    await handleInboundEmail(a, deps());
    expect(sentEmails()).toHaveLength(0);
    await getDb().execute(sql`update preferences set instant_alerts = true where user_id = ${rosa}`);
    const b = await receive(`Superday at ${other!.firm}`, `Congratulations! ${other!.firm} invites you to our Superday interview.`);
    await handleInboundEmail(b, deps());
    expect(sentEmails()).toHaveLength(1);
    expect(sentEmails()[0]!.to).toBe(ROSA);
    expect(sentEmails()[0]!.text).not.toMatch(/—/);
  });
});
