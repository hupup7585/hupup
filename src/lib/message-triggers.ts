import { getSettings } from "@/lib/settings";

/**
 * New plan item 34 (Abraham, Dec 2, 2026), Messages and triggers > Triggers: when each text or email is sent.
 *
 * - Today's triggers are listed exactly as the code sends them (R5), each with what turns it on or off today: its own
 *   switch (on the page named), or locked with the reason (R7: money and the law).
 * - The Owner can add his own triggers (for example a reminder the day before delivery). Nothing in the code sends
 *   them yet, so each shows "Needs Claude to connect" (R4) and sends nothing until Claude connects it.
 * One setting ("messageTriggers", JSON) holds the Owner's own triggers; empty (the default) = none.
 */
export const TRIGGERS_KEY = "messageTriggers";

export type Channel = "text" | "email" | "both";
export type BuiltinTrigger = { id: string; event: string; who: string; channel: Channel; template: string; delay: string; switchKey?: string; switchPage?: string; locked?: string };

export const BUILTIN_TRIGGERS: BuiltinTrigger[] = [
  { id: "phone_pay_link", event: "A phone order is placed", who: "Customer", channel: "both", template: "Payment link (text and email) after a phone order", delay: "Right away", locked: "the customer needs it to pay; payment amounts always come from the order" },
  { id: "staff_pay_link", event: "Staff send a payment link (New booking or an order's page)", who: "Customer", channel: "both", template: "Payment link texts sent from Admin", delay: "Right away", locked: "the customer needs it to pay" },
  { id: "payment_received", event: "A payment is received", who: "Customer", channel: "both", template: "Payment received", delay: "Right away", locked: "it confirms the customer's payment" },
  { id: "phone_receipt", event: "A card payment by phone is approved", who: "Customer", channel: "email", template: "Receipt email after a phone payment", delay: "Right away", locked: "it is the customer's receipt" },
  { id: "driver_texts", event: "A driver presses Send template text", who: "Customer", channel: "text", template: "Driver texts", delay: "Right away", switchPage: "/admin/message-triggers?tab=templates" },
  { id: "catalog", event: "A caller presses key 8 or asks on the website, or texts CATALOG", who: "Customer", channel: "both", template: "Catalog by text and catalog email", delay: "Right away", switchKey: "siteCatalogCardOn", switchPage: "/admin/catalog-send" },
  { id: "voicemail_alert", event: "A voicemail is left", who: "Owner (voicemail box alert addresses)", channel: "both", template: "Voicemail alert", delay: "Right away", switchPage: "/admin/voicemail" },
  { id: "missed_call", event: "A missed call", who: "Owner (voicemail box alert addresses)", channel: "both", template: "Missed call alert", delay: "Right away", switchKey: "missedCallAlerts", switchPage: "/admin/voicemail" },
  { id: "incoming_text_email", event: "A text comes in to the hotline", who: "Owner", channel: "email", template: "Email copy of the text", delay: "Right away", switchKey: "incomingTextEmail", switchPage: "/admin/voicemail" },
  { id: "incoming_text_copy", event: "A text comes in to the hotline", who: "Owner's cell", channel: "text", template: "Copy of the text", delay: "Right away", switchKey: "smsForwardEnabled", switchPage: "/admin/phone/settings" },
  { id: "shared_number", event: "A phone number shared by two customers is used", who: "Owner", channel: "email", template: "Shared number alert", delay: "Right away", locked: "it protects which customer an order and payment belong to" },
  { id: "info_email_text", event: "An email comes in to info@", who: "Owner's cell (845) 777-7585, or the number set on Owner Alerts", channel: "text", template: "info@ email texted to the Owner (MORE sends up to 6 texts)", delay: "Right away", switchPage: "/admin/message-triggers?tab=alerts\u0023info-phone" },
  { id: "owner_paid_order", event: "An order is paid", who: "Owner (ADMIN_PHONE and ADMIN_EMAIL)", channel: "both", template: "New paid order text and order details email", delay: "Right away", locked: "the business must know about every paid order" },
  { id: "stop_reply", event: "A customer texts STOP", who: "Customer", channel: "text", template: "The single opt-out confirmation", delay: "Right away", locked: "the law: STOP always stops texts, with one confirmation" },
];

/** Events the Owner can pick for a new trigger (each needs Claude to connect before it sends). */
export const NEW_EVENTS: Record<string, string> = {
  day_before_delivery: "The day before delivery",
  evening_before_pickup: "The evening before pickup",
  after_pickup: "After pickup (thank you)",
  review_request: "A few days after the event (review request)",
  order_cancelled: "An order is cancelled",
  hold_ending: "A payment link hold is about to end",
  other: "Something else (write it in the name)",
};

export type CustomTrigger = { id: string; name: string; event: string; who: "customer" | "owner"; channel: Channel; template: string; on: boolean; delayMinutes: number };
const MAX = 40;
const MAX_DELAY = 30 * 24 * 60;

function checkOne(t: Partial<CustomTrigger>): string | null {
  if (typeof t.id !== "string" || !/^t\d{1,12}$/.test(t.id)) return "A trigger has a broken number.";
  const name = String(t.name ?? "").trim();
  if (!name || name.length > 80 || /[<>{}]/.test(name)) return "Give each trigger a plain name (up to 80 characters).";
  if (!t.event || !(t.event in NEW_EVENTS)) return "Choose when the trigger runs.";
  if (t.who !== "customer" && t.who !== "owner") return "Choose who gets it.";
  if (t.channel !== "text" && t.channel !== "email" && t.channel !== "both") return "Choose text, email or both.";
  if (typeof t.template !== "string" || (t.template && !/^custom\.c\d{1,12}$/.test(t.template))) return "Choose one of your own templates (or none yet).";
  if (typeof t.on !== "boolean") return "Choose on or off.";
  if (!Number.isInteger(t.delayMinutes) || (t.delayMinutes as number) < 0 || (t.delayMinutes as number) > MAX_DELAY) return "The delay is whole minutes, from 0 to 30 days.";
  return null;
}

export function parseTriggers(raw: string): { ok: true; value: CustomTrigger[] } | { ok: false; error: string } {
  if (!raw.trim()) return { ok: true, value: [] };
  let v: unknown;
  try {
    v = JSON.parse(raw);
  } catch {
    return { ok: false, error: "The trigger list is not readable." };
  }
  if (!Array.isArray(v)) return { ok: false, error: "The trigger list is not complete." };
  if (v.length > MAX) return { ok: false, error: `Up to ${MAX} triggers of your own.` };
  const ids = new Set<string>();
  for (const t of v as Partial<CustomTrigger>[]) {
    const bad = t && typeof t === "object" ? checkOne(t) : "A trigger is broken.";
    if (bad) return { ok: false, error: bad };
    if (ids.has(t.id!)) return { ok: false, error: "Two triggers have the same number." };
    ids.add(t.id!);
  }
  return { ok: true, value: (v as CustomTrigger[]).map((t) => ({ id: t.id, name: t.name.trim(), event: t.event, who: t.who, channel: t.channel, template: t.template, on: t.on, delayMinutes: t.delayMinutes })) };
}
export const checkTriggersSetting = (raw: string) => {
  const r = parseTriggers(raw);
  return r.ok ? null : r.error;
};

export async function loadTriggers(): Promise<CustomTrigger[]> {
  const s = (await getSettings()) as unknown as Record<string, string>;
  const r = parseTriggers(String(s[TRIGGERS_KEY] ?? ""));
  return r.ok ? r.value : [];
}

/**
 * Deep check A-23 (Dec 2, 2026): where an Owner's own trigger stands. It sends by itself only when the Owner's switch
 * "Your own triggers send" is on, its event is one the system knows, and its template words are approved.
 */
export function triggerStatus(t: CustomTrigger, switchOn: boolean, wordsApproved: boolean): { connected: boolean; label: string } {
  if (t.event === "other") return { connected: false, label: "Needs Claude to Connect" };
  if (!switchOn) return { connected: false, label: "Waiting: Own Triggers Sending Is Off" };
  if (!wordsApproved) return { connected: false, label: "Waiting: Template Words Not Approved" };
  return { connected: true, label: t.on ? "Sends by Itself" : "Ready (Turned Off)" };
}
/** Off by default (switch off, no approved words): nothing is sent, as before. */
export const triggerConnected = (t: CustomTrigger, switchOn = false, wordsApproved = false) => triggerStatus(t, switchOn, wordsApproved).connected;

export type TriggerOp =
  | { op: "add"; t: CustomTrigger }
  | { op: "edit"; t: CustomTrigger }
  | { op: "remove"; id: string }
  | { op: "toggle"; id: string }
  | { op: "move"; id: string; dir: "up" | "down" };

export function applyTriggerOp(list: CustomTrigger[], o: TriggerOp): { ok: true; value: CustomTrigger[] } | { ok: false; error: string } {
  let l = list.map((t) => ({ ...t }));
  const i = "id" in o ? l.findIndex((t) => t.id === o.id) : -1;
  switch (o.op) {
    case "add":
      l.push(o.t);
      break;
    case "edit": {
      const k = l.findIndex((t) => t.id === o.t.id);
      if (k < 0) return { ok: false, error: "That trigger is gone." };
      l[k] = o.t;
      break;
    }
    case "remove":
      if (i < 0) return { ok: false, error: "That trigger is gone." };
      l = l.filter((t) => t.id !== o.id);
      break;
    case "toggle":
      if (i < 0) return { ok: false, error: "That trigger is gone." };
      l[i].on = !l[i].on;
      break;
    case "move": {
      if (i < 0) return { ok: false, error: "That trigger is gone." };
      const j = o.dir === "up" ? i - 1 : i + 1;
      if (j < 0 || j >= l.length) return { ok: false, error: o.dir === "up" ? "It is first already." : "It is last already." };
      [l[i], l[j]] = [l[j], l[i]];
      break;
    }
  }
  return parseTriggers(JSON.stringify(l));
}
