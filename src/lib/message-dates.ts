/**
 * Dates in texts and emails (new plan item 39, Abraham, Dec 2, 2026): for each message, the English date only (as
 * today: "Sunday, November 8") or English and Hebrew ("Sunday, Nov 8, 2026 / כ״ח חשון תשפ״ז", src/lib/dual-date.ts).
 * Empty = English everywhere, exactly as today. Hebrew letters make a text a Unicode text: 70 characters per part
 * instead of 160, so a text can take more parts.
 */
import { messageDate } from "@/lib/dual-date";

export const MESSAGE_DATES_KEY = "messageDates";
export type DateStyle = "en" | "both";

export const MESSAGE_DATE_LIST = [
  { id: "phone_pay_link", label: "Payment link text after a phone booking", channel: "Text", def: "en" },
  { id: "staff_pay_link", label: "Payment link text sent from Admin (new booking or the order page)", channel: "Text", def: "en" },
  { id: "payment_received", label: "Payment received: the confirmation", channel: "Text and email", def: "en" },
  { id: "paid_summary", label: "Payment received: the order details under it (delivery and pickup)", channel: "Text and email", def: "en" },
  { id: "owner_paid", label: "New paid order text to the Owner", channel: "Text", def: "en" },
  // audit (Dec 2, 2026): the order details emailed to the Owner have always shown both dates; now a choice, both by default
  { id: "owner_email", label: "New paid order email to the Owner (the order details)", channel: "Email", def: "both" },
] as const;
export type MessageDateId = (typeof MESSAGE_DATE_LIST)[number]["id"];

export function parseMessageDates(raw: string): { ok: true; value: Record<string, DateStyle> } | { ok: false; error: string } {
  if (!raw.trim()) return { ok: true, value: {} };
  let v: unknown;
  try {
    v = JSON.parse(raw);
  } catch {
    return { ok: false, error: "The date settings could not be read." };
  }
  if (!v || typeof v !== "object" || Array.isArray(v)) return { ok: false, error: "The date settings could not be read." };
  const out: Record<string, DateStyle> = {};
  for (const [k, s] of Object.entries(v as Record<string, unknown>)) {
    if (!MESSAGE_DATE_LIST.some((m) => m.id === k)) return { ok: false, error: `Unknown message: ${k}.` };
    if (s !== "en" && s !== "both") return { ok: false, error: "Each message is English, or English and Hebrew." };
    out[k] = s;
  }
  return { ok: true, value: out };
}

export const checkMessageDatesSetting = (raw: string) => {
  const r = parseMessageDates(raw);
  return r.ok ? null : r.error;
};

/** Hebrew too for this message? From the saved setting (a broken value = English, as today). */
export function hebrewOn(id: MessageDateId, raw: unknown): boolean {
  const r = parseMessageDates(typeof raw === "string" ? raw : "");
  const def = MESSAGE_DATE_LIST.find((m) => m.id === id)?.def ?? "en";
  return ((r.ok ? r.value[id] : undefined) ?? def) === "both";
}

/** The date for one message as the Owner set it. */
export async function dateFor(id: MessageDateId): Promise<(iso: string) => string> {
  let on = false;
  try {
    const { getSettings } = await import("@/lib/settings");
    on = hebrewOn(id, (await getSettings()).messageDates);
  } catch {
    // settings not readable: English, as today
  }
  return (iso: string) => messageDate(iso, on);
}

/** Any customer message with the Hebrew date (for the feature switches list); the Owner's email has had both from the start. */
export function anyHebrew(raw: unknown): boolean {
  return MESSAGE_DATE_LIST.some((m) => m.def === "en" && hebrewOn(m.id, raw));
}
