/*
 * Phone idea #13, call summary to staff (Hark for Abraham, Dec 4, 2026, 11:05 AM ET, built off): when a call ends,
 * staff get a short summary: who called, when, how long, the menu keys pressed, booked or not (the order number), and
 * where the call ended. Admin "phoneCallSummary": "off" (today), "text", "email" or "both"; Admin
 * "phoneCallSummaryWhen": every call, booked calls, calls with no booking, or missed calls (hung up before a choice or
 * while ringing, or reached voicemail without a message); Admin "phoneCallSummaryTo": the Owner (ADMIN_PHONE and
 * ADMIN_EMAIL) or the numbers and emails listed in "phoneCallSummaryPhones" / "phoneCallSummaryEmails". Texts go as
 * staff alerts (owner_alert), so they are held on Shabbos and Yom Tov like every staff alert. Staff wording only: no
 * customer ever gets it. Cost: each text is a Twilio text (about $0.0083 plus carrier fees); email is free.
 */
import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { BUSINESS_NAME, config } from "@/lib/config";
import { formatPhone, toE164 } from "@/lib/phone";

export type SummaryInput = {
  callSid: string;
  from: string | null;
  startedAt: Date;
  endedAt: Date;
  menuKeys: string[];
  booked: boolean;
  orderId: number | null;
  endedAtLabel: string;
  missed: boolean;
};

export function summaryWanted(s: Record<string, unknown>, x: Pick<SummaryInput, "booked" | "missed">): boolean {
  const how = String(s.phoneCallSummary ?? "off");
  if (how !== "text" && how !== "email" && how !== "both") return false;
  const when = String(s.phoneCallSummaryWhen ?? "all");
  if (when === "booked") return x.booked;
  if (when === "not_booked") return !x.booked;
  if (when === "missed") return x.missed;
  return true;
}

const list = (raw: unknown) => String(raw ?? "").split(/[\n,;]+/).map((x) => x.trim()).filter(Boolean);

export function summaryRecipients(s: Record<string, unknown>, env = { phone: config.adminPhone(), email: config.adminEmail() }) {
  const how = String(s.phoneCallSummary ?? "off");
  const toList = String(s.phoneCallSummaryTo ?? "owner") === "list";
  const phones = (toList ? list(s.phoneCallSummaryPhones) : [env.phone]).map((p) => toE164(p)).filter((p): p is string => Boolean(p));
  const emails = (toList ? list(s.phoneCallSummaryEmails) : [env.email]).filter((e) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e));
  return { phones: how === "text" || how === "both" ? [...new Set(phones)] : [], emails: how === "email" || how === "both" ? [...new Set(emails)] : [] };
}

export function summaryText(x: SummaryInput & { name?: string | null }): string {
  const t = x.startedAt.toLocaleTimeString("en-US", { timeZone: "America/New_York", hour: "numeric", minute: "2-digit" });
  const secs = Math.max(0, Math.round((x.endedAt.getTime() - x.startedAt.getTime()) / 1000));
  const len = secs < 60 ? `${secs} sec` : `${Math.round(secs / 60)} min`;
  const who = x.from ? `${formatPhone(x.from)}${x.name ? ` (${x.name})` : ""}` : "a hidden number";
  const keys = x.menuKeys.length ? `Keys: ${x.menuKeys.join(", ")}.` : "No menu key.";
  const booked = x.booked ? `Booked${x.orderId ? `: order ${x.orderId}` : ""}.` : "Not booked.";
  return `${BUSINESS_NAME} call: ${who}, ${t}, ${len}. ${keys} ${booked} Ended at: ${x.endedAtLabel}.`;
}

export async function sendCallSummary(x: SummaryInput): Promise<{ sent: number; reason: string }> {
  const { getSettings } = await import("@/lib/settings");
  const s = (await getSettings()) as Record<string, unknown>;
  if (!summaryWanted(s, x)) return { sent: 0, reason: "off or not this kind of call" };
  const to = summaryRecipients(s);
  if (!to.phones.length && !to.emails.length) return { sent: 0, reason: "no one to send to" };
  const from = toE164(x.from ?? "");
  const [c] = from ? await db.select({ name: schema.customers.name }).from(schema.customers).where(eq(schema.customers.phone, from)).limit(1) : [];
  const text = summaryText({ ...x, name: c?.name ?? null });
  const { sendEmail, sendSms } = await import("@/lib/notify");
  let sent = 0;
  for (const p of to.phones) if ((await sendSms(p, text, { kind: "system", event: "owner_alert", callSid: x.callSid })).sent) sent++;
  for (const e of to.emails) if ((await sendEmail(e, `${BUSINESS_NAME}: call summary`, text)).sent) sent++;
  return { sent, reason: "sent" };
}
