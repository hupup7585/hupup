import { and, eq, gte, inArray, sql } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { addDays, spokenLongDate, todayISO } from "@/lib/dates";

/**
 * W2 (Abraham, Dec 4, 2026, 11:00 AM): safety rules signed online before delivery. Switch "safetyRulesOnline", Off
 * (today: documents are signed in person on the staff screen only). Built on the documents feature (src/lib/sign-docs.ts,
 * used as it is; it also needs signDocsOn): the Owner writes the safety rules as a document template, with one section
 * per item ("[only if: Item name]"), so each order shows only the rules for what it rents. The template is picked in
 * "safetyRulesTemplate".
 * On: after an order is confirmed, the 3-hourly job makes that order's document and sends the customer the private
 * signing link (text, email or both), with the Owner's own words only ("safetyRulesWords"; a draft is never sent; order-
 * text consent; STOP wins; never on Shabbos or Yom Tov). The page (/sign/<link>) shows the rules; the customer types the
 * full name, ticks to agree, draws a signature (an Admin choice: required, optional or not shown), and the date, time and
 * IP address are kept with it. The order page and the route packet already show "Signed" / "Waiting for Signature".
 * Optional: one reminder the day before the event when not signed ("safetyRulesRemindOn" with "safetyRulesRemindWords").
 * Free (self-built; a text costs one Twilio text). No customer login: the link alone opens one document.
 */
export const DRAFT_SAFETY_LINK_WORDS = "Hup Up Attractions: before your event on {date}, please read and sign the safety rules for your rental here: {link}";
export const DRAFT_SAFETY_REMIND_WORDS = "Hup Up Attractions: a reminder to read and sign the safety rules for your rental tomorrow, {date}: {link}";
export type SignWords = { heading: string; intro: string; name: string; agree: string; draw: string; clear: string; submit: string; done: string; closed: string };
export const DRAFT_SIGN_WORDS: SignWords = {
  heading: "Safety Rules",
  intro: "Please read the safety rules for your rental, then sign below.",
  name: "Your Full Name",
  agree: "I Read and Agree to These Rules",
  draw: "Sign Here with Your Finger or Mouse",
  clear: "Clear",
  submit: "Sign",
  done: "Thank you. Your signature was saved.",
  closed: "This link is no longer open for signing. For help, please call us at {phone}.",
};
export const SIGN_WORD_NAMES = Object.keys(DRAFT_SIGN_WORDS) as (keyof SignWords)[];
export const DRAW_CHOICES = ["required", "optional", "off"] as const;
export type DrawChoice = (typeof DRAW_CHOICES)[number];
export const SAFETY_SENT = "safety.link_sent";
export const SAFETY_REMINDED = "safety.reminded";
export const SAFETY_EVIDENCE = "safety.sign_evidence";
const SYSTEM = { userId: null, role: "secretary" } as const; // the job makes the document as the office would (no cancellation section left out)
type Env = Record<string, string | undefined>;
type St = Record<string, unknown>;

const okWords = (v: string, need: string[]) => {
  const t = v.trim();
  if (!t) return null;
  if (t.length > 320) return "Up to 320 characters (two texts).";
  if (/[<>]/.test(t)) return "Plain words only: no < or > signs.";
  if (/\{(?!date\}|link\})[^}]*\}/.test(t)) return "Only {date} and {link} can be filled in.";
  for (const n of need) if (!t.includes(n)) return `The words need ${n}.`;
  return null;
};
export const checkSafetyWords = (v: string) => okWords(String(v ?? ""), ["{link}"]);
export function parseSignWords(text: unknown): Partial<SignWords> {
  const out: Partial<SignWords> = {};
  for (const line of String(text ?? "").replace(/\r/g, "").split("\n")) {
    const m = /^\s*([A-Za-z]+)\s*:\s*(.+?)\s*$/.exec(line);
    if (m && (SIGN_WORD_NAMES as string[]).includes(m[1])) out[m[1] as keyof SignWords] = m[2];
  }
  return out;
}
export function checkSignWords(text: string): string | null {
  for (const line of String(text ?? "").replace(/\r/g, "").split("\n").filter((l) => l.trim())) {
    const m = /^\s*([A-Za-z]+)\s*:\s*(.*)$/.exec(line);
    if (!m || !(SIGN_WORD_NAMES as string[]).includes(m[1])) return `Write one "name: words" per line. Names: ${SIGN_WORD_NAMES.join(", ")}.`;
    if (!m[2].trim() || m[2].length > 200 || /[<>]/.test(m[2])) return `"${m[1]}": plain words, 1 to 200 characters.`;
  }
  return null;
}

export function safetyRules(s: St) {
  const tpl = Math.floor(Number(s.safetyRulesTemplate));
  const ch = s.safetyRulesChannel;
  const draw = (DRAW_CHOICES as readonly string[]).includes(String(s.safetyRulesDraw)) ? (s.safetyRulesDraw as DrawChoice) : "required";
  const linkWords = String(s.safetyRulesWords ?? "").trim();
  const remindWords = String(s.safetyRulesRemindWords ?? "").trim();
  return {
    on: s.safetyRulesOnline === true && s.signDocsOn === true,
    templateId: Number.isInteger(tpl) && tpl > 0 ? tpl : null,
    channel: (ch === "email" || ch === "both" ? ch : "text") as "text" | "email" | "both",
    draw,
    linkWords: linkWords && !checkSafetyWords(linkWords) ? linkWords : null,
    remind: s.safetyRulesRemindOn === true && Boolean(remindWords) && !checkSafetyWords(remindWords),
    remindWords: remindWords || null,
  };
}

/** The signing page's words: null = Off, or (live site) not every line is the Owner's yet. */
export function signWords(s: St, env: Env = process.env): SignWords | null {
  if (!safetyRules(s).on) return null;
  const own = parseSignWords(s.safetyRulesPageWords);
  if (env.VERCEL_ENV === "production" && SIGN_WORD_NAMES.some((k) => !own[k])) return null;
  return { ...DRAFT_SIGN_WORDS, ...own };
}

export const signLink = async (token: string) => `${(await import("@/lib/config")).config.baseUrl()}/sign/${token}`;
export const fillSafetyWords = (words: string, dateISO: string, link: string) => words.replace(/\{date\}/g, spokenLongDate(dateISO)).replace(/\{link\}/g, link);

/** A drawn signature: a PNG picture from the page, up to 150 KB. null = none drawn. Throws on anything else. */
export function cleanSignature(v: unknown): string | null {
  const t = String(v ?? "").trim();
  if (!t) return null;
  if (!/^data:image\/png;base64,[A-Za-z0-9+/]+=*$/.test(t) || t.length > 200_000) throw new Error("The drawn signature could not be read. Please clear it and sign again.");
  return t;
}
/** The visitor's IP address as the host passed it on (the first one in x-forwarded-for). */
export function ipOf(h: { get(name: string): string | null }): string | null {
  const v = (h.get("x-forwarded-for") ?? "").split(",")[0].trim() || (h.get("x-real-ip") ?? "").trim();
  return /^[0-9a-fA-F:.]{3,45}$/.test(v) ? v : null;
}

/** Sign from the public page: sign-docs checks the words and the required parts; the drawn signature, time and IP are kept as well. */
export async function signOnline(token: string, input: { name: string; agreed: Record<string, boolean>; initials: Record<string, string>; fields: Record<string, string>; signature: unknown; ip: string | null; userAgent?: string | null }, s: St, now = new Date()) {
  const D = await import("@/lib/sign-docs");
  const r = safetyRules(s);
  if (!r.on) throw new D.DocError("Signing online is turned off.");
  const d = await D.docByToken(token);
  if (!d || d.voidedAt || d.status !== "waiting") throw new D.DocError("This document is not open for signing.");
  let signature: string | null;
  try {
    signature = r.draw === "off" ? null : cleanSignature(input.signature);
  } catch (e) {
    throw new D.DocError((e as Error).message);
  }
  if (r.draw === "required" && !signature) throw new D.DocError("Please draw your signature.");
  await D.signDoc(d.id, { name: input.name, agreed: input.agreed, initials: input.initials, fields: input.fields }, "link", { userId: null });
  await db.insert(schema.auditLog).values({ userId: null, action: SAFETY_EVIDENCE, entityType: "signed_doc", entityId: String(d.id), after: { orderId: d.orderId, at: now.toISOString(), ip: input.ip, userAgent: String(input.userAgent ?? "").slice(0, 300) || null, signature } });
  return d.id;
}

const LIVE = ["CONFIRMED", "NEEDS_ATTENTION", "ON_HOLD"] as const;
async function done(action: string, orderId: number) {
  return (await db.execute(sql`SELECT 1 FROM audit_log WHERE action = ${action} AND entity_type = 'order' AND entity_id = ${String(orderId)} LIMIT 1`)).rows.length > 0;
}
async function hasOrderTextConsent(phone: string | null): Promise<boolean> {
  if (!phone) return false;
  const c = await import("@/lib/sms-consent");
  if (await c.orderTextsStopped(db, phone)) return false;
  return (await c.consentState(phone)).transactional?.action === "opt_in";
}
async function tell(o: typeof schema.orders.$inferSelect, body: string, channel: "text" | "email" | "both", event: string): Promise<string | null> {
  const [c] = o.customerId ? await db.select().from(schema.customers).where(eq(schema.customers.id, o.customerId)).limit(1) : [];
  const phone = o.textPhone ?? c?.phone ?? null;
  if (!(await hasOrderTextConsent(phone))) return null;
  const notify = await import("@/lib/notify");
  let how: string | null = null;
  if (channel !== "email" && phone) {
    const t = await notify.sendSms(phone, body, { kind: "transactional", event, orderId: o.id, customerId: o.customerId ?? undefined });
    if (t.sent || t.blocked === "quiet_hours") how = "text";
  }
  if (channel !== "text" && c?.email && (await notify.sendEmail(c.email, "Hup Up Attractions: safety rules for your rental", body)).sent) how = how ? "both" : "email";
  return how;
}

export type SafetyRun = { skipped?: string; made: number; sent: number; reminded: number };

/** The 3-hourly job: the signing link after booking, and the optional reminder the day before. */
export async function runSafetyRules(now = new Date()): Promise<SafetyRun> {
  const s = (await (await import("@/lib/settings")).getSettings()) as unknown as St;
  const r = safetyRules(s);
  if (!r.on) return { skipped: "switch off", made: 0, sent: 0, reminded: 0 };
  if (!r.templateId) return { skipped: "no safety rules template picked", made: 0, sent: 0, reminded: 0 };
  if (!r.linkWords) return { skipped: "words not saved", made: 0, sent: 0, reminded: 0 };
  const { bookingLock } = await import("@/lib/jewish-calendar");
  if (bookingLock(now, s as never).locked) return { skipped: "Shabbos or Yom Tov", made: 0, sent: 0, reminded: 0 };
  const D = await import("@/lib/sign-docs");
  const today = todayISO(now);
  const O = schema.orders;
  const orders = await db.select().from(O).where(and(inArray(O.status, [...LIVE] as never), gte(O.eventDate, today)));
  const docs = await D.docsForOrders(orders.map((o) => o.id));
  let made = 0, sent = 0, reminded = 0;
  for (const o of orders) {
    let doc = docs.find((d) => d.orderId === o.id && d.templateId === r.templateId && !d.voidedAt) ?? null;
    if (!(await done(SAFETY_SENT, o.id))) {
      if (!doc) {
        const m = await D.makeDoc(r.templateId, o.id, [], SYSTEM).catch(() => null);
        if (!m) continue;
        made++;
        doc = await D.docById(m.id);
      }
      if (!doc || doc.status !== "waiting") continue;
      const how = await tell(o, fillSafetyWords(r.linkWords, String(o.eventDate), await signLink(doc.token)), r.channel, "safety_rules_link");
      if (how) {
        sent++;
        await db.insert(schema.auditLog).values({ userId: null, action: SAFETY_SENT, entityType: "order", entityId: String(o.id), after: { docId: doc.id, how } });
      }
      continue;
    }
    // the reminder: once, the day before the event, only when still not signed
    if (!r.remind || !r.remindWords || String(o.eventDate) !== addDays(today, 1) || !doc || doc.status !== "waiting") continue;
    if (await done(SAFETY_REMINDED, o.id)) continue;
    const how = await tell(o, fillSafetyWords(r.remindWords, String(o.eventDate), await signLink(doc.token)), r.channel, "safety_rules_reminder");
    if (how) {
      reminded++;
      await db.insert(schema.auditLog).values({ userId: null, action: SAFETY_REMINDED, entityType: "order", entityId: String(o.id), after: { docId: doc.id, how } });
    }
  }
  return { made, sent, reminded };
}
