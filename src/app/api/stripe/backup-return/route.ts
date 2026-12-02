import { NextResponse } from "next/server";
import { config } from "@/lib/config";
import { invoiceFor } from "@/lib/sola";

export const dynamic = "force-dynamic";

/**
 * Q22: where Stripe's checkout page (the Stripe backup) sends the customer after paying. The payment is charged or
 * released right here (the same step as Stripe's notice, safe to run twice), then the customer goes to the same
 * thank-you page as after Sola (/paid, signed with the pay link's token): no new words.
 */
export async function GET(req: Request) {
  const u = new URL(req.url);
  const orderId = Number(u.searchParams.get("o"));
  const token = u.searchParams.get("t") ?? "";
  const session = u.searchParams.get("session_id") ?? "";
  const { verifyPayToken } = await import("@/lib/rental-terms");
  if (!orderId || !verifyPayToken(orderId, token)) return NextResponse.redirect(`${config.siteUrl()}/`, 303);
  if (/^cs_[A-Za-z0-9_]+$/.test(session)) {
    const { captureOrRelease } = await import("@/lib/stripe-backup");
    await captureOrRelease(session).catch((e) => console.error("[stripe backup] return", (e as Error).message));
  }
  return NextResponse.redirect(`${config.siteUrl()}/paid?invoice=${invoiceFor(orderId)}&t=${encodeURIComponent(token)}`, 303);
}
