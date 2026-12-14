import { getDb } from "@plug/db";
import { log } from "@plug/core";
import { grantPaidPass, stripe } from "@/lib/billing";

export const dynamic = "force-dynamic";

/** Stripe webhook: verifies the signature, then creates the pass. Idempotent on the Checkout session id. */
export async function POST(req: Request) {
  const secret = process.env.STRIPE_WEBHOOK_SECRET;
  if (!secret || !process.env.STRIPE_SECRET_KEY) return new Response("Stripe not configured", { status: 404 });
  const sig = req.headers.get("stripe-signature");
  if (!sig) return new Response("Missing signature", { status: 400 });
  const body = await req.text();
  const s = await stripe();
  let event;
  try {
    event = s.webhooks.constructEvent(body, sig, secret);
  } catch (e) {
    log.warn("stripe webhook signature failed", { error: String(e) });
    return new Response("Bad signature", { status: 400 });
  }
  if (event.type === "checkout.session.completed" || event.type === "checkout.session.async_payment_succeeded") {
    const session = event.data.object;
    if (session.payment_status === "paid") {
      const userId = session.metadata?.userId ?? session.client_reference_id;
      const planCode = session.metadata?.planCode;
      if (userId && planCode) {
        const paymentId = typeof session.payment_intent === "string" ? session.payment_intent : session.payment_intent?.id ?? null;
        await grantPaidPass(getDb(), { userId, planCode, sessionId: session.id, paymentId });
      }
    }
  }
  return Response.json({ received: true });
}
