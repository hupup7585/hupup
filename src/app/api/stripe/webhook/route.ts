import { verifyStripeSignature } from "@/lib/stripe";
import { handleStripeEvent } from "@/lib/stripe-ops";
import { withCallbackAlert } from "@/lib/ops-alerts";

export const dynamic = "force-dynamic";

/** Stripe's notices (disputes, refunds made in Stripe's dashboard). Checked with STRIPE_WEBHOOK_SECRET. A failure
 * emails the Owner and returns 500 so Stripe sends it again (gap review, Nov 26, 2026).
 * Q22 (Abraham, Dec 1, 2026): also checked with the webhook signing secret saved in Admin > Stripe Backup, and the
 * backup's finished checkout pages (checkout.session.completed) are charged or released here (stripe-backup.ts). */
export async function POST(req: Request) {
  return withCallbackAlert("Stripe", () => handle(req));
}

async function handle(req: Request): Promise<Response> {
  const payload = await req.text();
  const sig = req.headers.get("stripe-signature");
  const { backupSecret } = await import("@/lib/stripe-backup");
  const saved = await backupSecret("webhook").catch(() => null);
  const ok = verifyStripeSignature(payload, sig, process.env.STRIPE_WEBHOOK_SECRET) || verifyStripeSignature(payload, sig, saved ?? undefined);
  if (!ok) return new Response("Bad signature", { status: 400 });
  const event = JSON.parse(payload) as { id?: string; type: string; data: { object: Record<string, unknown> } };
  // Payments deep check Dec 2 item 23: each Stripe event is handled once by its id (a repeat answers ok and does
  // nothing); an event whose handling failed is handled again when Stripe sends it again
  const { claimStripeEventState, finishStripeEvent } = await import("@/lib/stripe-events");
  if (event.id) {
    const state = await claimStripeEventState(event.id, event.type);
    if (state === "done") return new Response("ok (already handled)");
    // still being handled: not ok yet, so Stripe sends it again later (a copy that crashed is never lost)
    if (state === "busy") return new Response("being handled, try again", { status: 409 });
  }
  try {
    const res = await handleEvent(event);
    if (event.id) await finishStripeEvent(event.id, "done");
    return res;
  } catch (err) {
    if (event.id) await finishStripeEvent(event.id, "failed").catch(() => undefined);
    throw err;
  }
}

async function handleEvent(event: { type: string; data: { object: Record<string, unknown> } }): Promise<Response> {
  if (event.type === "checkout.session.completed" || event.type === "checkout.session.async_payment_succeeded") {
    const s = event.data.object as { id?: string; metadata?: Record<string, string> | null };
    if (s.metadata?.hup_backup === "1" && s.id) {
      const { captureOrRelease } = await import("@/lib/stripe-backup");
      await captureOrRelease(s.id);
    }
    return new Response("ok");
  }
  await handleStripeEvent(event);
  return new Response("ok");
}
