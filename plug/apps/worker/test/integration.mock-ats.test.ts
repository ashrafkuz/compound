// End to end with the real engine: @plug/ats adapters in a local Chromium, @plug/humanizer drafting with the
// offline LLM, and the local mock ATS server. Submissions can only reach the mock (assertSubmitAllowed).
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { encryptJson } from "@plug/core";
import { closeDb, getDb, resetTestDb, schema as s, seed } from "@plug/db";
import { openBrowserSession } from "@plug/ats";
import { startMockAts } from "../../mock-ats/src/index";
import { createDefaultDeps, runStudent, submitApplication } from "../src";
import { enableAutopilot, giveSeasonPass, putResume, ROSA, userId } from "./helpers";

let mock: Awaited<ReturnType<typeof startMockAts>>;
const prevMock = process.env.MOCK_ATS_URL;

beforeAll(async () => {
  mock = await startMockAts(0);
  process.env.MOCK_ATS_URL = mock.url; // seed builds apply URLs from this
  await resetTestDb();
  await seed(getDb());
});
afterAll(async () => {
  await mock?.close();
  if (prevMock === undefined) delete process.env.MOCK_ATS_URL;
  else process.env.MOCK_ATS_URL = prevMock;
  await closeDb();
});

describe("full autopilot against the mock ATS", () => {
  it("drafts, fills and submits real forms, never a capped firm, never twice", async () => {
    const uid = await userId(ROSA);
    await putResume(uid);
    await giveSeasonPass(uid);
    await enableAutopilot(uid, 3);
    // The mock's Greenhouse and Lever forms require a phone; a student would have added one in settings.
    await getDb().update(s.studentProfiles).set({ phoneEnc: encryptJson("+15105550123") }).where(eq(s.studentProfiles.userId, uid));
    // Her own saved answer for the "how did you hear about us" question, reused from the answer bank.
    await getDb().insert(s.answerBank).values({ userId: uid, questionText: "How did you hear about us?", questionHash: "how-heard", questionType: "short_factual", answerText: "Berkeley career fair", source: "written" });
    const deps = await createDefaultDeps({
      browser: { open: () => openBrowserSession() as any }, // one local Chromium per session
      sleep: async () => {}, // skip the 20 s board spacing in tests; the reservation itself is still made
      workerId: "it-worker",
    });

    const r = await runStudent(uid, deps);
    expect(r.summary.errors).toBe(0);
    expect(r.summary.drafted).toBeGreaterThan(0);

    const apps = await getDb().select({ a: s.applications, firm: s.firms.name, req: s.programs.requisitionId }).from(s.applications)
      .innerJoin(s.programs, eq(s.programs.id, s.applications.programId)).innerJoin(s.firms, eq(s.firms.id, s.programs.firmId))
      .where(eq(s.applications.userId, uid));
    const submitted = apps.filter((x) => x.a.status === "submitted");

    expect(submitted.length).toBeGreaterThan(0);
    // CAPTCHA forms go to the student, never solved.
    expect(apps.filter((x) => x.a.status === "needs_you").every((x) => /CAPTCHA|account|portal|AI/i.test(x.a.needsYouReason ?? ""))).toBe(true);
    // The mock saw exactly what the tracker says was sent.
    expect(mock.state.submissions.length).toBe(submitted.length);
    expect(new Set(mock.state.submissions.map((m) => `${m.ats}/${m.board}/${m.jobId}`)).size).toBe(mock.state.submissions.length);
    expect(mock.state.submissions.some((m) => m.firmName === "Example Capital")).toBe(false);
    expect(submitted.some((x) => x.firm === "Example Capital")).toBe(false);
    for (const x of submitted) {
      expect(x.a.confirmation).toBeTruthy();
      expect(mock.state.submissions.some((m) => m.jobId === x.req)).toBe(true);
    }

    // Retrying a submitted application does nothing.
    if (submitted[0]) {
      expect((await submitApplication(submitted[0].a.id, deps, { approvedBy: "student" })).status).toBe("already_submitted");
      expect(mock.state.submissions.length).toBe(submitted.length);
    }
  }, 240_000);
});
