/**
 * A46 (Complete Rental System checklist p.24): delivery time / on-the-way texts. Today the driver sends "Driver on the
 * way" by hand (Deliveries). Admin "onTheWayAutoTemplate": empty (today) = nothing automatic. The Owner picks one of
 * his own templates (Messages and Triggers > Templates, like custom.c3), so only words he wrote and approved are sent;
 * a draft, turned-off or removed template sends nothing. When a delivery stop is marked Out for Delivery, the customer
 * gets that text once, at the order's text number; {window} in the words becomes the order's delivery time. Order-text
 * consent only (transactional; STOP always wins), never on Shabbos or Yom Tov, and not while the order's automatic
 * messages are paused (CR-20-2).
 */
import { and, eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { loadTemplates } from "@/lib/message-templates";

export const ON_THE_WAY_EVENT = "on_the_way_auto";

export async function onTheWayWords(s: Record<string, unknown>): Promise<string | null> {
  const key = String(s.onTheWayAutoTemplate ?? "").trim();
  if (!key) return null;
  const state = await loadTemplates();
  if (state.off.includes(key)) return null;
  const c = state.custom.find((x) => `custom.${x.id}` === key && x.use === "other");
  return c?.text ?? null;
}

export const fillWindow = (words: string, deliveryTime: string | null | undefined) => words.replace(/\{window\}/g, String(deliveryTime ?? "").trim()).replace(/\s{2,}/g, " ").replace(/[ ,]+([.!?])/g, "$1").trim();

/** W1 (deliveryOnTheWayText, Off): {link} becomes the private on-the-way page link; Off, or no approved page words on the live site: {link} is taken out. */
async function withLink(st: Record<string, unknown>, words: string, orderId: number, now: Date): Promise<string> {
  if (!words.includes("{link}")) return words;
  const t = await import("@/lib/delivery-track");
  return t.withTrackLink(words, t.trackWords(st) ? t.trackLink(orderId, now.getTime()) : null);
}

export async function sendOnTheWayText(order: { id: number; textPhone?: string | null; deliveryTime?: string | null; customerId?: number | null }, customerPhone: string | null | undefined, now = new Date()): Promise<"sent" | "skipped" | "blocked"> {
  const st = (await (await import("@/lib/settings")).getSettings()) as unknown as Record<string, unknown>;
  const words = await onTheWayWords(st);
  if (!words) return "skipped";
  const to = order.textPhone || customerPhone;
  if (!to) return "skipped";
  if ((await import("@/lib/sms")).restNow(now)) return "skipped";
  // audit Dec 4 (Other): Pause Automatic Messages on this order (CR-20-2, messagePauseOn Off) skips it too, logged once
  if (await (await import("@/lib/message-pause")).skipPaused(st, order.id, ON_THE_WAY_EVENT)) return "skipped";
  const [before] = await db.select({ id: schema.messages.id }).from(schema.messages).where(and(eq(schema.messages.orderId, order.id), eq(schema.messages.event, ON_THE_WAY_EVENT))).limit(1);
  if (before) return "skipped";
  const { sendMessage } = await import("@/lib/sms");
  const r = await sendMessage({ to, body: await withLink(st, fillWindow(words, order.deliveryTime), order.id, now), kind: "transactional", event: ON_THE_WAY_EVENT, orderId: order.id, customerId: order.customerId ?? null });
  return r.sent ? "sent" : "blocked";
}
