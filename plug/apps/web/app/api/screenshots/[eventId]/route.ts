import { eq } from "drizzle-orm";
import { getStorage, withUser } from "@plug/db";
import { applicationEvents } from "@plug/db/schema";
import { getUser } from "@/lib/session";

export const dynamic = "force-dynamic";

const notFound = () => new Response("Not found", { status: 404, headers: { "Cache-Control": "no-store" } });

/**
 * Screenshots are private. The event is looked up as the signed-in user, so RLS only returns it to the
 * student who owns the application (or an admin). Anything else is a 404, never a 403, so ids don't leak.
 */
export async function GET(_req: Request, { params }: { params: Promise<{ eventId: string }> }) {
  const { eventId } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(eventId)) return notFound();
  const user = await getUser();
  if (!user) return notFound();
  const path = await withUser(user.userId, async (tx) => {
    const [e] = await tx.select({ path: applicationEvents.screenshotPath }).from(applicationEvents).where(eq(applicationEvents.id, eventId));
    return e?.path ?? null;
  });
  if (!path) return notFound();
  const file = await getStorage().get("screenshots", path);
  if (!file) return notFound();
  return new Response(new Uint8Array(file.data), {
    headers: { "Content-Type": file.contentType ?? "image/png", "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff", "Content-Disposition": "inline" },
  });
}
