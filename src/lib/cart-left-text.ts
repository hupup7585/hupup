import { and, eq, gt } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { getSettings } from "@/lib/settings";
import { loadTemplates } from "@/lib/message-templates";
import { usPhone } from "@/lib/phone";

export const CART_LEFT_EVENT = "phone_cart_left";

/**
 * New plan F7 (Rental spec checklist #49): one order text after a caller hangs up with items still in the phone cart.
 * Admin "phoneCartLeftTemplate": empty (today) = no text. The Owner picks one of his own templates (Messages and
 * Triggers > Templates), so only words he wrote and approved are ever sent; a template still in draft, turned off or
 * removed sends nothing. Order-text consent only (a transactional text: sms.ts refuses it without consent, and STOP
 * always wins), at most one a day per number, never after a booking.
 */
export async function cartLeftTemplateWords(): Promise<string | null> {
  const key = String(((await getSettings()) as Record<string, unknown>).phoneCartLeftTemplate ?? "").trim();
  if (!key) return null;
  const state = await loadTemplates();
  if (state.off.includes(key)) return null;
  const c = state.custom.find((x) => `custom.${x.id}` === key && x.use === "other");
  return c?.text ?? null;
}

export async function sendCartLeftText(input: { callSid: string; from: string | null; cartLeft: number[]; booked: boolean; customerId?: number | null; now?: Date }): Promise<"sent" | "skipped" | "blocked"> {
  if (input.booked || !input.cartLeft.length) return "skipped";
  const to = usPhone(input.from ?? "");
  if (!to) return "skipped";
  // audit: never on Shabbes or Yom Tov (a call that started before candle lighting); not urgent, so not sent later either
  if ((await import("@/lib/sms")).restNow(input.now ?? new Date())) return "skipped";
  const words = await cartLeftTemplateWords();
  if (!words) return "skipped";
  const since = new Date((input.now ?? new Date()).getTime() - 24 * 3_600_000);
  const [recent] = await db.select({ id: schema.messages.id }).from(schema.messages).where(and(eq(schema.messages.contactPhone, to), eq(schema.messages.event, CART_LEFT_EVENT), gt(schema.messages.createdAt, since))).limit(1);
  if (recent) return "skipped";
  const { sendMessage } = await import("@/lib/sms");
  const r = await sendMessage({ to, body: words, kind: "transactional", event: CART_LEFT_EVENT, callSid: input.callSid, customerId: input.customerId ?? null, orderId: input.cartLeft[0] ?? null });
  return r.sent ? "sent" : "blocked";
}
