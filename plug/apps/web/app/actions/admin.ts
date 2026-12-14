"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { and, eq, sql } from "drizzle-orm";
import { audit, getDb, setKillSwitch } from "@plug/db";
import { firmRules, programCycles, programs, qaItems, sponsors, users } from "@plug/db/schema";
import { requireAdmin } from "@/lib/session";
import { bool, csvList, int, optStr, str } from "@/lib/forms";
import { refundPass, sponsorCode } from "@/lib/billing";

const UUID = /^[0-9a-f-]{36}$/i;

export async function killSwitchAction(form: FormData) {
  const admin = await requireAdmin();
  const scope = str(form, "scope") as "global" | "ats" | "firm" | "user";
  if (!["global", "ats", "firm", "user"].includes(scope)) throw new Error("bad scope");
  const key = scope === "global" ? "*" : str(form, "key", 100);
  if (!key) redirect("/admin/switches?error=key");
  await setKillSwitch(getDb(), scope, key, bool(form, "enabled"), admin.email);
  revalidatePath("/admin/switches");
  redirect(`/admin/switches?saved=${scope}`);
}

export async function userFlagsAction(form: FormData) {
  const admin = await requireAdmin();
  const userId = str(form, "userId", 40);
  if (!UUID.test(userId)) throw new Error("bad id");
  const field = str(form, "field");
  const value = bool(form, "value");
  const db = getDb();
  if (field === "autoSubmitEnabled") await db.update(users).set({ autoSubmitEnabled: value }).where(eq(users.id, userId));
  else if (field === "paused") await db.update(users).set({ paused: value }).where(eq(users.id, userId));
  else throw new Error("bad field");
  await audit(db, admin.email, `user.${field}`, userId, { value });
  redirect(`/admin/users?id=${userId}&saved=1`);
}

export async function qaDecisionAction(form: FormData) {
  const admin = await requireAdmin();
  const id = str(form, "id", 40);
  const decision = str(form, "decision");
  if (!UUID.test(id) || !["approved", "rejected"].includes(decision)) throw new Error("bad input");
  const db = getDb();
  await db.transaction(async (tx) => {
    const [item] = await tx.update(qaItems).set({ status: decision as "approved" | "rejected", reviewedBy: admin.userId, reviewedAt: new Date().toISOString() }).where(eq(qaItems.id, id)).returning();
    if (!item) return;
    if (decision === "approved") await tx.update(programs).set({ status: "live", updatedAt: new Date().toISOString() }).where(and(eq(programs.id, item.programId), sql`status <> 'closed'`));
    else await tx.update(programs).set({ status: "draft", updatedAt: new Date().toISOString() }).where(and(eq(programs.id, item.programId), eq(programs.status, "draft")));
    await audit(tx, admin.email, `qa.${decision}`, item.programId);
  });
  revalidatePath("/admin/catalog");
}

export async function saveProgramAction(form: FormData) {
  const admin = await requireAdmin();
  const id = str(form, "id", 40);
  if (!UUID.test(id)) throw new Error("bad id");
  const status = str(form, "status");
  const date = (k: string) => { const v = str(form, k, 30); return v ? new Date(v).toISOString() : null; };
  const db = getDb();
  await db.update(programs).set({
    title: str(form, "title", 300),
    programType: str(form, "programType", 40),
    track: optStr(form, "track", 40),
    locations: csvList(form, "locations", 20),
    classYears: csvList(form, "classYears", 5).map(Number).filter((n) => n >= 1 && n <= 5),
    eligibilityGroups: csvList(form, "eligibilityGroups", 10),
    workAuthRule: ["any", "no_sponsorship", "require_us_person", "unknown"].includes(str(form, "workAuthRule")) ? str(form, "workAuthRule") : "unknown",
    opensAt: date("opensAt"),
    closesAt: date("closesAt"),
    rolling: bool(form, "rolling"),
    applyUrl: str(form, "applyUrl", 1000),
    status: (["draft", "live", "closed"].includes(status) ? status : "draft") as "draft" | "live" | "closed",
    updatedAt: new Date().toISOString(),
  }).where(eq(programs.id, id));
  await audit(db, admin.email, "program.edit", id);
  redirect(`/admin/catalog?edit=${id}&saved=1`);
}

export async function addCycleAction(form: FormData) {
  const admin = await requireAdmin();
  const programKey = str(form, "programKey", 300);
  const cycle = str(form, "cycle", 10);
  const opened = str(form, "openedAt", 30);
  const closed = str(form, "closedAt", 30);
  if (!programKey || !cycle) throw new Error("bad input");
  const db = getDb();
  await db.insert(programCycles).values({ programKey, cycle, openedAt: opened ? new Date(opened).toISOString() : null, closedAt: closed ? new Date(closed).toISOString() : null })
    .onConflictDoUpdate({ target: [programCycles.programKey, programCycles.cycle], set: { openedAt: opened ? new Date(opened).toISOString() : null, closedAt: closed ? new Date(closed).toISOString() : null } });
  await audit(db, admin.email, "program_cycle.upsert", programKey, { cycle });
  revalidatePath("/admin/catalog");
}

export async function firmRuleAction(form: FormData) {
  const admin = await requireAdmin();
  const firmId = str(form, "firmId", 40);
  const cycle = str(form, "cycle", 10);
  if (!UUID.test(firmId) || !cycle) throw new Error("bad input");
  const values = {
    firmId, cycle, maxAppsPerCandidate: int(form, "maxApps", 1, 50), maxRolesPerCycle: int(form, "maxRoles", 1, 50), notes: optStr(form, "notes", 1000),
    sourceUrl: optStr(form, "sourceUrl", 500), verifiedAt: new Date().toISOString(),
  };
  const db = getDb();
  await db.insert(firmRules).values(values).onConflictDoUpdate({ target: [firmRules.firmId, firmRules.cycle], set: values });
  await audit(db, admin.email, "firm_rule.upsert", firmId, { cycle, maxApps: values.maxAppsPerCandidate });
  redirect("/admin/firm-rules?saved=1");
}

export async function refundAction(form: FormData) {
  const admin = await requireAdmin();
  const passId = str(form, "passId", 40);
  if (!UUID.test(passId)) throw new Error("bad id");
  const r = await refundPass(passId, admin.email);
  redirect(`/admin/passes?msg=${encodeURIComponent(r.message)}`);
}

export async function createSponsorAction(form: FormData) {
  const admin = await requireAdmin();
  const name = str(form, "name", 120);
  const kind = str(form, "kind");
  const seats = int(form, "seats", 1, 5000);
  if (!name || !seats || !["club", "program", "career_center"].includes(kind)) redirect("/admin/sponsors?error=1");
  const code = str(form, "code", 40).toUpperCase() || sponsorCode(name);
  const db = getDb();
  await db.insert(sponsors).values({ name, kind: kind as "club" | "program" | "career_center", contactEmail: optStr(form, "contactEmail", 254), seatsBought: seats, code });
  await audit(db, admin.email, "sponsor.create", code, { seats });
  redirect(`/admin/sponsors?created=${encodeURIComponent(code)}`);
}
