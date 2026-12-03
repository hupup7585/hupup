import { isValidISO, todayISO } from "@/lib/dates";
import { and, desc, eq, gt, inArray, notInArray, or, sql } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { toE164 } from "@/lib/phone";
import { DRAFT_INQUIRY_WORDS, INQUIRY_STATUSES, parseInquiryWords, type InquiryKind, type InquiryStatus, type InquiryWords } from "@/lib/inquiry-copy";

/**
 * New plan NP-W28..W33 and W48/W49/W52 (Website-First spec 3.2 F and G, 4.3; Hark for Abraham, Dec 3, 2026).
 *
 * The website's two inquiry forms (contact; schools, corporate and organizations). An inquiry is a LEAD ONLY: it never
 * makes an order, never holds an item and never takes a payment (WF 15.3). Staff call back, check the date and make the
 * order themselves. Both forms are OFF by default (Admin > All settings > Website: inquiry forms). The words are a
 * DRAFT: with the Owner's own words empty, the forms show only on the preview site; the live site shows a form only
 * when it is switched on AND the Owner saved and approved his own words.
 *
 * The two text boxes are never ticked in advance, either can be left empty, and ticking them only records the wish on
 * the lead (staff sign the customer up the approved way); a box is never a texting sign-up by itself.
 *
 * One service for the website and any future app (WF rule 2, 9): submitInquiry is the only way a lead is made.
 */
export const INQUIRY_DUPLICATE_DAYS = 30;
export const INQUIRY_PER_PHONE_HOUR = 3;
export const INQUIRY_PER_IP_HOUR_DEFAULT = 10;
const CLOSED: InquiryStatus[] = ["converted", "not_proceeding", "spam"];

const on = (v: unknown) => v === true || v === "on" || v === "true";

export function inquiryWordsFor(s: Record<string, unknown>): InquiryWords {
  return { ...DRAFT_INQUIRY_WORDS, ...parseInquiryWords(String(s.siteInquiryWords ?? "")) };
}
export const inquiryWordsApproved = (s: Record<string, unknown>) => String(s.siteInquiryWords ?? "").trim() !== "";

/** Whether this form shows: its switch on, and on the live site only with the Owner's approved words. */
export function inquiryFormOn(kind: InquiryKind, s: Record<string, unknown>, env: Record<string, string | undefined> = process.env): boolean {
  const sw = kind === "contact" ? s.siteInquiryFormOn : s.siteInquiryOrgFormOn;
  if (!on(sw)) return false;
  return env.VERCEL_ENV !== "production" || inquiryWordsApproved(s);
}

export async function inquiryFormNow(kind: InquiryKind, env: Record<string, string | undefined> = process.env): Promise<InquiryWords | null> {
  const { getSettings } = await import("@/lib/settings");
  const s = (await getSettings()) as Record<string, unknown>;
  return inquiryFormOn(kind, s, env) ? inquiryWordsFor(s) : null;
}

export type InquiryInput = {
  name: string;
  phone: string;
  email?: string;
  eventDate?: string;
  town?: string;
  address?: string;
  interest?: string;
  message?: string;
  callbackTime?: string;
  orgName?: string;
  attendance?: string;
  poRequired?: boolean;
  location?: string;
  orderTexts?: boolean;
  promoTexts?: boolean;
  /** the hidden trap field: people never fill it */
  trap?: string;
};
export type InquiryContext = { ip: string | null; userAgent: string | null; page: string | null; now?: Date };
export type InquiryResult = { ok: true; id: number; duplicateOf: number | null; alerted: boolean } | { ok: false; error: string; field?: string } | { ok: false; limit: true } | { ok: false; trap: true };

const clean = (v: unknown, max: number) => String(v ?? "").replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, "").trim().slice(0, max + 1);
const EMAIL = /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]{2,}$/;

/** Field checks, in plain words (the same checks for the website and any future app). */
export function checkInquiry(kind: InquiryKind, x: InquiryInput): { ok: true; value: Required<Omit<InquiryInput, "trap" | "attendance">> & { attendance: number | null; phoneE164: string } } | { ok: false; error: string; field: string } {
  const name = clean(x.name, 80);
  if (!name) return { ok: false, field: "name", error: "Please write your name." };
  if (name.length > 80) return { ok: false, field: "name", error: "Please keep the name to 80 characters." };
  const phoneE164 = toE164(x.phone);
  if (!phoneE164) return { ok: false, field: "phone", error: "Please write a 10-digit phone number." };
  const email = clean(x.email, 120);
  if (email && (!EMAIL.test(email) || email.length > 120)) return { ok: false, field: "email", error: "Please check the email address." };
  const eventDate = clean(x.eventDate, 10);
  // a real calendar day, today or later in New York (long list A, Dec 3, 2026)
  if (eventDate && (!/^\d{4}-\d{2}-\d{2}$/.test(eventDate) || !isValidISO(eventDate) || eventDate < todayISO())) return { ok: false, field: "eventDate", error: "Please pick the event date from the calendar." };
  const limits: [keyof InquiryInput, number][] = [["town", 80], ["address", 200], ["interest", 200], ["message", 2000], ["callbackTime", 100], ["orgName", 120], ["location", 200]];
  const v: Record<string, string> = {};
  for (const [k, max] of limits) {
    v[k] = clean(x[k], max);
    if (v[k].length > max) return { ok: false, field: k, error: `Please keep this to ${max} characters.` };
  }
  if (kind === "contact" && !v.interest && !v.message) return { ok: false, field: "interest", error: "Please tell us what rental you are interested in." };
  let attendance: number | null = null;
  if (kind === "organization") {
    if (!v.orgName) return { ok: false, field: "orgName", error: "Please write the organization name." };
    const a = clean(x.attendance, 7);
    if (a) {
      const n = Number(a.replace(/,/g, ""));
      if (!Number.isInteger(n) || n < 1 || n > 100000) return { ok: false, field: "attendance", error: "Please write about how many people, as a number." };
      attendance = n;
    }
  }
  return {
    ok: true,
    value: {
      name,
      phone: x.phone,
      phoneE164,
      email,
      eventDate,
      town: v.town,
      address: v.address,
      interest: v.interest,
      message: v.message,
      callbackTime: v.callbackTime,
      orgName: kind === "organization" ? v.orgName : "",
      location: kind === "organization" ? v.location : "",
      attendance,
      poRequired: kind === "organization" && x.poRequired === true,
      orderTexts: x.orderTexts === true,
      promoTexts: x.promoTexts === true,
    },
  };
}

/**
 * Make the lead. Every real submission is kept. Limits (under a lock so many at once cannot pass): the Owner's numbers per phone
 * (3) and per internet address (10) in an hour. Same phone or email as an open lead from the Owner's number of days (30) = kept and
 * linked to the first one, and no second alert. Never touches orders, holds or payments.
 */
export async function submitInquiry(kind: InquiryKind, input: InquiryInput, ctx: InquiryContext, words: InquiryWords = DRAFT_INQUIRY_WORDS): Promise<InquiryResult> {
  if (String(input.trap ?? "").trim()) return { ok: false, trap: true };
  const c = checkInquiry(kind, input);
  if (!c.ok) return c;
  const x = c.value;
  const now = ctx.now ?? new Date();
  const { getSettings } = await import("@/lib/settings");
  const s = (await getSettings()) as Record<string, unknown>;
  const perIp = Math.max(1, Math.min(100, Math.round(Number(s.siteInquiryPerIpHour ?? INQUIRY_PER_IP_HOUR_DEFAULT)) || INQUIRY_PER_IP_HOUR_DEFAULT));
  // long list C (Dec 3, 2026): both are Admin numbers; 3 and 30 = today
  const num = (v: unknown, d: number, lo: number, hi: number) => {
    const n = Math.round(Number(v ?? d));
    return Number.isFinite(n) && n >= lo && n <= hi ? n : d;
  };
  const perPhone = num(s.siteInquiryPerPhoneHour, INQUIRY_PER_PHONE_HOUR, 1, 20);
  const dupDays = num(s.siteInquiryDuplicateDays, INQUIRY_DUPLICATE_DAYS, 1, 365);
  const hourAgo = new Date(now.getTime() - 3600 * 1000);
  const since = new Date(now.getTime() - dupDays * 86400 * 1000);
  const consentWords = [x.orderTexts ? `[x] ${words.orderTexts}` : `[ ] ${words.orderTexts}`, x.promoTexts ? `[x] ${words.promoTexts}` : `[ ] ${words.promoTexts}`].join("\n");

  const made = await db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${"inquiry-phone:" + x.phoneE164}))`);
    if (ctx.ip) await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${"inquiry-ip:" + ctx.ip}))`);
    const count = async (cond: ReturnType<typeof eq>) => Number((await tx.select({ n: sql<number>`count(*)` }).from(schema.websiteInquiries).where(and(gt(schema.websiteInquiries.createdAt, hourAgo), cond)))[0]?.n ?? 0);
    if ((await count(eq(schema.websiteInquiries.phone, x.phoneE164))) >= perPhone) return "limit" as const;
    if (ctx.ip && (await count(eq(schema.websiteInquiries.ip, ctx.ip))) >= perIp) return "limit" as const;
    const match = x.email ? or(eq(schema.websiteInquiries.phone, x.phoneE164), sql`lower(${schema.websiteInquiries.email}) = ${x.email.toLowerCase()}`) : eq(schema.websiteInquiries.phone, x.phoneE164);
    const [first] = await tx
      .select({ id: schema.websiteInquiries.id, duplicateOf: schema.websiteInquiries.duplicateOf })
      .from(schema.websiteInquiries)
      .where(and(match, gt(schema.websiteInquiries.createdAt, since), notInArray(schema.websiteInquiries.status, CLOSED)))
      .orderBy(schema.websiteInquiries.id)
      .limit(1);
    const duplicateOf = first ? (first.duplicateOf ?? first.id) : null;
    const [row] = await tx
      .insert(schema.websiteInquiries)
      .values({
        kind,
        name: x.name,
        phone: x.phoneE164,
        email: x.email || null,
        eventDate: x.eventDate || null,
        town: x.town || null,
        address: x.address || null,
        interest: x.interest || null,
        message: x.message || null,
        callbackTime: x.callbackTime || null,
        orgName: x.orgName || null,
        attendance: x.attendance,
        poRequired: x.poRequired,
        location: x.location || null,
        orderTextsAsked: x.orderTexts,
        promoTextsAsked: x.promoTexts,
        consentWords,
        sourcePage: ctx.page ? ctx.page.slice(0, 300) : null,
        ip: ctx.ip,
        userAgent: ctx.userAgent ? ctx.userAgent.slice(0, 300) : null,
        duplicateOf,
        history: [{ at: now.toISOString(), by: "website", what: duplicateOf ? `received (same person as inquiry ${duplicateOf})` : "received" }],
        createdAt: now,
        updatedAt: now,
      })
      .returning({ id: schema.websiteInquiries.id });
    return { id: row.id, duplicateOf };
  });
  if (made === "limit") return { ok: false, limit: true };

  let alerted = false;
  if (!made.duplicateOf) {
    try {
      const { config } = await import("@/lib/config");
      const who = kind === "organization" ? `${x.orgName} (${x.name})` : x.name;
      const subject = `Hup Up Attractions: new website inquiry from ${who}`;
      const body = [
        `A new ${kind === "organization" ? "organization" : "contact"} inquiry came in from the website (inquiry ${made.id}). It is a lead only: nothing is booked or held.`,
        `Name: ${x.name}`,
        `Phone: ${x.phoneE164}`,
        x.email && `Email: ${x.email}`,
        x.orgName && `Organization: ${x.orgName}`,
        x.eventDate && `Event date: ${x.eventDate}`,
        x.town && `Town: ${x.town}`,
        x.interest && `Interested in: ${x.interest}`,
        x.callbackTime && `Best time to call: ${x.callbackTime}`,
        `Open it in Admin > Website Inquiries.`,
      ]
        .filter(Boolean)
        .join("\n");
      alerted = (await (await import("@/lib/owner-alert-routes")).ownerAlertEmail("website_inquiry", config.adminEmail(), subject, body)).sent;
    } catch {
      alerted = false; // the lead is saved either way and shows in Admin
    }
  }
  return { ok: true, id: made.id, duplicateOf: made.duplicateOf, alerted };
}

/* ------------------------------ staff side (Admin > Website Inquiries) ------------------------------ */

export type InquiryRow = typeof schema.websiteInquiries.$inferSelect;
export type HistoryLine = { at: string; by: string; what: string };

export async function listInquiries(f: { status?: string; kind?: string; limit?: number } = {}): Promise<InquiryRow[]> {
  const conds = [];
  if (f.status && (INQUIRY_STATUSES as readonly string[]).includes(f.status)) conds.push(eq(schema.websiteInquiries.status, f.status));
  if (f.status === "open") conds.push(notInArray(schema.websiteInquiries.status, CLOSED));
  if (f.kind === "contact" || f.kind === "organization") conds.push(eq(schema.websiteInquiries.kind, f.kind));
  return db
    .select()
    .from(schema.websiteInquiries)
    .where(conds.length ? and(...conds) : undefined)
    .orderBy(desc(schema.websiteInquiries.id))
    .limit(Math.min(500, f.limit ?? 200));
}

/** One staff change (status, assignment, a note, a customer link): kept in the lead's history with who and when. */
export async function changeInquiry(id: number, by: string, change: { status?: string; assignedTo?: number | null; note?: string; customerId?: number | null }, now = new Date()): Promise<{ ok: boolean; message: string }> {
  // audit (Dec 3, 2026): the lead is locked while it is changed, so two staff saving notes at once both keep theirs
  return db.transaction(async (tx) => {
  const [row] = await tx.select().from(schema.websiteInquiries).where(eq(schema.websiteInquiries.id, id)).for("update");
  if (!row) return { ok: false, message: "That inquiry was not found." };
  const set: Partial<typeof schema.websiteInquiries.$inferInsert> = { updatedAt: now };
  const what: string[] = [];
  if (change.status !== undefined) {
    if (!(INQUIRY_STATUSES as readonly string[]).includes(change.status)) return { ok: false, message: "Pick a status from the list." };
    if (change.status !== row.status) {
      set.status = change.status;
      what.push(`status ${row.status} to ${change.status}`);
    }
  }
  if (change.assignedTo !== undefined && change.assignedTo !== row.assignedTo) {
    if (change.assignedTo !== null) {
      const [u] = await tx.select({ id: schema.adminUsers.id, active: schema.adminUsers.active }).from(schema.adminUsers).where(eq(schema.adminUsers.id, change.assignedTo));
      if (!u?.active) return { ok: false, message: "Pick an active staff member." };
    }
    set.assignedTo = change.assignedTo;
    what.push(change.assignedTo === null ? "unassigned" : `assigned to staff ${change.assignedTo}`);
    if (change.status === undefined && row.status === "new" && change.assignedTo !== null) set.status = "assigned";
  }
  if (change.customerId !== undefined && change.customerId !== row.customerId) {
    if (change.customerId !== null) {
      const [cu] = await tx.select({ id: schema.customers.id }).from(schema.customers).where(eq(schema.customers.id, change.customerId));
      if (!cu) return { ok: false, message: "That customer was not found." };
    }
    set.customerId = change.customerId;
    what.push(change.customerId === null ? "customer link removed" : `linked to customer ${change.customerId}`);
  }
  const note = String(change.note ?? "").trim().slice(0, 2000);
  if (note) {
    set.staffNotes = row.staffNotes ? `${row.staffNotes}\n${note}` : note;
    what.push("note added");
  }
  if (!what.length) return { ok: true, message: "Nothing changed." };
  set.history = [...((row.history as HistoryLine[]) ?? []), { at: now.toISOString(), by, what: what.join("; ") }];
  await tx.update(schema.websiteInquiries).set(set).where(eq(schema.websiteInquiries.id, id));
  return { ok: true, message: "Saved." };
  });
}

/** Customers that may be the same person (same phone or email): staff confirm before linking (never automatic). */
export async function possibleCustomers(row: Pick<InquiryRow, "phone" | "email">): Promise<{ id: number; name: string | null; phone: string | null }[]> {
  const conds = [eq(schema.customers.phone, row.phone)];
  if (row.email) conds.push(sql`lower(${schema.customers.email}) = ${row.email.toLowerCase()}`);
  return db.select({ id: schema.customers.id, name: schema.customers.name, phone: schema.customers.phone }).from(schema.customers).where(or(...conds)).limit(5);
}

export const openInquiryCount = async () => Number((await db.select({ n: sql<number>`count(*)` }).from(schema.websiteInquiries).where(inArray(schema.websiteInquiries.status, ["new"])))[0]?.n ?? 0);
