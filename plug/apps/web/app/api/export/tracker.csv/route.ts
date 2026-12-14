import { getUser } from "@/lib/session";
import { loadTracker } from "@/lib/tracker-data";
import { getEntitlements } from "@/lib/entitlements-db";
import { columnFor, PROGRAM_TYPE_LABEL, STATUS_LABEL } from "@/lib/tracker";
import { toCsv } from "@/lib/csv";

export const dynamic = "force-dynamic";

export async function GET() {
  const user = await getUser();
  if (!user) return new Response("Sign in first", { status: 401 });
  const ent = await getEntitlements(user.userId);
  if (!ent.features.exports) return new Response("Tracker exports need a Season Pass.", { status: 402 });
  const { rows } = await loadTracker(user.userId);
  const csv = toCsv(
    rows.map((r) => ({ firm: r.firm, program: r.program, type: PROGRAM_TYPE_LABEL[r.type] ?? r.type, column: columnFor(r.status), status: STATUS_LABEL[r.status] ?? r.status, opens: r.opensAt ?? "", deadline: r.closesAt ?? "", submitted: r.submittedAt ?? "", url: r.applyUrl })),
    [
      { key: "firm", label: "Firm" }, { key: "program", label: "Program" }, { key: "type", label: "Type" }, { key: "column", label: "Stage" }, { key: "status", label: "Status" },
      { key: "opens", label: "Opens" }, { key: "deadline", label: "Deadline" }, { key: "submitted", label: "Submitted" }, { key: "url", label: "Official page" },
    ],
  );
  return new Response(csv, { headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": 'attachment; filename="plug-tracker.csv"', "Cache-Control": "no-store" } });
}
