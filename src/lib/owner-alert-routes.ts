import { and, eq, inArray } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { getSettings } from "@/lib/settings";

/**
 * New plan item 37 (Abraham, Dec 2, 2026), Messages and triggers > Owner alerts. Each alert to the Owner can be turned
 * on or off, and sent by email, text or both, to the Owner and any staff chosen; the number that gets info@ emails by
 * text can be changed. One setting ("ownerAlertRoutes", JSON); empty (the default) = today exactly: every alert on,
 * by email to the Owner (ADMIN_EMAIL), info@ texts to (845) 777-7585 (R5).
 *
 * Locked (R7): an alert that protects money (a payment not confirmed, paid less than the total, a late payment, a
 * blocked card) can never be turned off and always keeps the email to the Owner; only who else gets it can change.
 * The words of the alerts stay as they are (Needs Claude to connect to edit them).
 */
export const ALERTS_KEY = "ownerAlertRoutes";
export const INFO_TEXT_PHONE_DEFAULT = "+18457777585";

export type AlertDef = { id: string; label: string; today: string; money?: string; ownSwitch?: { page: string; label: string }; /** sent by text only (to the number set below) */ textOnly?: boolean; /** Off until the Owner turns it on (a new alert) */ defaultOff?: boolean };
export const OWNER_ALERT_LIST: AlertDef[] = [
  { id: "missed_call", label: "Missed call", today: "Email (and text once texting is on) to the Voicemail box's alert addresses", ownSwitch: { page: "/admin/voicemail", label: "Voicemail page (Missed-call alerts and the box's alert addresses)" } },
  { id: "card_failed", label: "Card payment failed (second-to-last and last try)", today: "Email to the Owner", money: "it is about a customer's payment" },
  { id: "phone_payment_check", label: "Phone payment not confirmed, wrong amount voided, or Sola not checked", today: "Email to the Owner", money: "a customer may have been charged" },
  { id: "card_blocked", label: "Card payment by phone blocked for a number", today: "Email to the Owner", money: "it is about a customer's payment" },
  { id: "late_payment", label: "Late payment (after the hold ended, or after the Shabbos or Yom Tov cut-off)", today: "Email to the Owner", money: "a payment may need a refund or a booking" },
  { id: "dispute", label: "A customer disputed a Stripe phone payment", today: "Email to the Owner", money: "a payment may be taken back by the bank" },
  { id: "paid_wrong", label: "Paid less than the total, paid twice, or paid on a cancelled order", today: "Email to the Owner", money: "a payment may need a refund" },
  { id: "call_back", label: "Call the customer back: a payment link, receipt or confirmation could not go out by phone", today: "Email to the Owner" },
  { id: "delivery_problem", label: "Delivery problem (a driver marked a problem)", today: "Email to the Owner" },
  { id: "equipment_conflict", label: "Equipment conflict (no unit free)", today: "Email to the Owner" },
  { id: "job_failed", label: "A scheduled job failed (at most once a day per job), and system warnings", today: "Email to the Owner" },
  // Books deep check B-04 (Dec 3, 2026)
  { id: "books_failed", label: "Books could not record a payment (once per order)", today: "Email to the Owner" },
  // Books deep check B-41 (Dec 3, 2026): Off until the Owner turns it on
  { id: "daily_money", label: "Daily money summary (money in by method, refunds, new bookings, balances due tomorrow, missing tax-exempt certificates)", today: "Off. When on: one email early each morning for the day before (the daily job runs once a day); held on Shabbos and Yom Tov, then sent together", defaultOff: true },
  // Admin idea #2 (Abraham, Dec 4, 2026): one email for yesterday: orders, money, calls, problems (free, Resend)
  { id: "owner_day_summary", label: "Owner daily summary (yesterday's orders, money, calls and problems in one email; parts chosen in All Settings)", today: "Off. When on: one email early each morning for the day before; held on Shabbos and Yom Tov, then sent together", defaultOff: true },
  { id: "photo_storage", label: "Photo storage at 8 GB", today: "Email to the Owner" },
  { id: "locked", label: "API keys or a voicemail box locked", today: "Email to the Owner" },
  // P6 (Abraham, Dec 3, 2026): on a call, the payment link email failed: a text to the Owner's phone (ADMIN_PHONE)
  { id: "pay_link_email_failed_text", label: "On a call, the payment link email failed: a text with the order number and the caller's phone", today: "Text to the Owner's phone", textOnly: true },
  { id: "info_email_text", label: "Every info@ email, texted (MORE sends the full email, up to 6 texts)", today: "Text to (845) 777-7585 (the number is set below)", textOnly: true },
  { id: "shared_number", label: "A phone number shared by two customers was used", today: "Email to the Owner" },
  // O-09 (deep check, Dec 2, 2026): CANCEL is a carrier opt-out word; a customer with a booking may mean the booking
  { id: "cancel_text", label: "A customer with an upcoming booking texted CANCEL (they are unsubscribed from texts; the booking is not changed)", today: "Off", defaultOff: true },
  // delivery idea #5 (Dec 4, 2026): a Running Late message was sent from a stop (the button is off until set)
  { id: "running_late", label: "A Running Late message was sent to a customer from a delivery or pickup stop", today: "Off", defaultOff: true },
  // O-13 (deep check, Dec 2, 2026): no email reached info@ for the days set (inboundQuietDays); also a Dashboard warning
  { id: "no_inbound_email", label: "No email received at info@ for the days set in All Settings (inboundQuietDays, 3 to start); also a Dashboard warning", today: "Off", defaultOff: true },
  // O-21 (deep check, Dec 2, 2026): once a day, the new problems in the error log (System status)
  { id: "problems_summary", label: "Daily problems summary (new entries in the error log, at most once a day)", today: "Off", defaultOff: true },
  // New plan NP-W32 (Website-First 3.2 F, Dec 3, 2026): only while an inquiry form is switched on
  { id: "website_inquiry", label: "Website inquiry (a new lead from the contact or organizations form; repeats are not sent again)", today: "Email to the Owner (the forms are off until switched on)" },
];
export type AlertId = (typeof OWNER_ALERT_LIST)[number]["id"];

export type Via = "email" | "text" | "both";
export type AlertRoute = { on: boolean; via: Via; staff: number[] };
export type AlertState = { routes: Record<string, AlertRoute>; infoTextPhone: string };
export const DEFAULT_ROUTE: AlertRoute = { on: true, via: "email", staff: [] };
export const EMPTY_ALERTS: AlertState = { routes: {}, infoTextPhone: "" };

const E164_US = /^\+1[2-9]\d{9}$/;

export function parseAlerts(raw: string): { ok: true; value: AlertState } | { ok: false; error: string } {
  if (!raw.trim()) return { ok: true, value: { routes: {}, infoTextPhone: "" } };
  let v: unknown;
  try {
    v = JSON.parse(raw);
  } catch {
    return { ok: false, error: "The alert list is not readable." };
  }
  const o = v as Partial<AlertState>;
  if (!o || typeof o !== "object" || !o.routes || typeof o.routes !== "object") return { ok: false, error: "The alert list is not complete." };
  const routes: Record<string, AlertRoute> = {};
  for (const [id, r] of Object.entries(o.routes)) {
    const def = OWNER_ALERT_LIST.find((a) => a.id === id);
    if (!def) return { ok: false, error: "The list names an alert that does not exist." };
    if (!r || typeof r.on !== "boolean" || !["email", "text", "both"].includes(r.via) || !Array.isArray(r.staff) || r.staff.some((s) => !Number.isInteger(s) || s < 1)) return { ok: false, error: `${def.label}: the choice is not complete.` };
    if (def.money && !r.on) return { ok: false, error: `${def.label} always stays on: ${def.money}.` };
    if (def.money && r.via === "text") return { ok: false, error: `${def.label} always keeps the email to the Owner: ${def.money}. Choose email or both.` };
    if (r.staff.length > 10) return { ok: false, error: "Up to 10 staff per alert." };
    routes[id] = { on: r.on, via: r.via, staff: [...new Set(r.staff)] };
  }
  const phone = String(o.infoTextPhone ?? "").trim();
  if (phone && !E164_US.test(phone)) return { ok: false, error: "The number for info@ texts must be a US cell number like +18457777585." };
  return { ok: true, value: { routes, infoTextPhone: phone } };
}
export const checkAlertsSetting = (raw: string) => {
  const r = parseAlerts(raw);
  return r.ok ? null : r.error;
};

export async function loadAlerts(): Promise<AlertState> {
  try {
    const s = (await getSettings()) as unknown as Record<string, string>;
    const r = parseAlerts(String(s[ALERTS_KEY] ?? ""));
    return r.ok ? r.value : { ...EMPTY_ALERTS };
  } catch {
    return { ...EMPTY_ALERTS };
  }
}

export function routeOf(state: AlertState, id: string): AlertRoute {
  const def = OWNER_ALERT_LIST.find((a) => a.id === id);
  const r = state.routes[id] ?? (def?.defaultOff ? { ...DEFAULT_ROUTE, on: false } : DEFAULT_ROUTE);
  // a broken or edited value can never switch a money alert off or take the Owner's email away
  return def?.money ? { on: true, via: r.via === "text" ? "both" : r.via, staff: r.staff } : r;
}

/** The number that gets info@ emails by text (and may text MORE): the Owner's choice, else (845) 777-7585. */
export async function infoTextPhone(): Promise<string> {
  return (await loadAlerts()).infoTextPhone || INFO_TEXT_PHONE_DEFAULT;
}

/**
 * Send one Owner alert as the Owner set it on Messages and triggers > Owner alerts. `to` is the Owner's email the
 * caller found (ADMIN_EMAIL). With nothing set: exactly today's one email to `to`. Never throws.
 */
export async function ownerAlertEmail(id: AlertId, to: string, subject: string, body: string, emailOpts: { hold?: import("@/lib/held-emails").HoldKind; attachments?: { filename: string; content: string }[] } = {}): Promise<{ sent: boolean }> {
  const { sendEmail, sendSms } = await import("@/lib/notify");
  let route: AlertRoute = routeOf(EMPTY_ALERTS, id); // today's route (a new alert: off)
  try {
    route = routeOf(await loadAlerts(), id);
  } catch {
    // the settings could not be read: today's email
  }
  if (!route.on) return { sent: false };
  let staff: { email: string | null; phone: string }[] = [];
  if (route.staff.length) staff = await db.select({ email: schema.adminUsers.email, phone: schema.adminUsers.phone }).from(schema.adminUsers).where(and(inArray(schema.adminUsers.id, route.staff), eq(schema.adminUsers.active, true))).catch(() => []);
  let sent = false;
  let texted = false;
  if (route.via !== "email") {
    const text = subject.length > 300 ? `${subject.slice(0, 297)}...` : subject;
    for (const p of [process.env.ADMIN_PHONE, ...staff.map((s) => s.phone)].filter((x, i, a): x is string => Boolean(x) && a.indexOf(x) === i)) {
      const r: { sent: boolean; blocked?: string } = await sendSms(p, text, { kind: "system", event: "owner_alert" }).catch(() => ({ sent: false }));
      // audit Dec 4 (Other): a text held over Shabbos or Yom Tov (owner alerts always wait, sms.ts STAFF_ALERTS_HELD)
      // goes by itself after; it is not a failed text, so a "text only" alert does not also send the email
      texted = r.sent || r.blocked === "quiet_hours" || texted;
    }
  }
  // An alert is never lost: set to text only but no text went out (no Owner cell set, or the text failed) = the email
  if (route.via !== "text" || !texted) {
    for (const e of [to, ...staff.map((s) => s.email)].filter((x, i, a): x is string => Boolean(x) && a.indexOf(x) === i)) {
      // Website W-03 (Dec 3, 2026): an email of a held kind waits over Shabbos and Yom Tov when that switch is on
      const r = await sendEmail(e, subject, body, emailOpts.attachments ?? [], { hold: emailOpts.hold }).catch(() => ({ sent: false }));
      sent = r.sent || sent;
    }
  }
  return { sent: sent || texted };
}

export type AlertOp = { op: "set"; id: string; route: AlertRoute } | { op: "infoPhone"; phone: string };
export function applyAlertOp(state: AlertState, o: AlertOp): { ok: true; value: AlertState } | { ok: false; error: string } {
  const next: AlertState = { routes: { ...state.routes }, infoTextPhone: state.infoTextPhone };
  if (o.op === "set") next.routes[o.id] = o.route;
  else next.infoTextPhone = o.phone.trim();
  return parseAlerts(JSON.stringify(next));
}
