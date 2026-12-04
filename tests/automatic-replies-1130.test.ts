import { describe, expect, it, vi } from "vitest";

/*
 * Admin > Automatic Replies (Abraham, Nov 30, 2026, 12:47 PM ET: "make sure we can every time add any automatic reply for
 * the email and sms messages"): text AND email replies the Owner adds, edits, turns On | Off and deletes; new words wait
 * Off for his approval; each with a trigger, a limit and an active time; STOP / START / HELP locked.
 */
const h = vi.hoisted(() => ({ emails: [] as { to: string; subject: string; text: string; attachments: number; headers?: Record<string, string> }[] }));
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/notify", async (orig) => ({
  ...(await orig<typeof import("@/lib/notify")>()),
  sendEmail: async (to: string, subject: string, text: string, attachments: unknown[] = [], opts: { headers?: Record<string, string> } = {}) => (h.emails.push({ to, subject, text, attachments: attachments.length, headers: opts.headers }), { sent: true }),
  sendSms: async () => ({ sent: true }),
}));

import { and, eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { handleInboundSms } from "@/lib/sms-inbound";
import { checkAutoReply, saveAutoReply, setAutoReplyOn, type AutoReplyInput } from "@/lib/sms-auto-replies";
import { fileEmail } from "@/lib/inbox";
import { automaticSender, handleEmailAutoReply, LOOP_CAP } from "@/lib/email-auto-replies";

process.env.ADMIN_EMAIL = "owner@example.com";
process.env.AUTH_SECRET = "test-secret";
process.env.TWILIO_PHONE_NUMBER = "+18454157585";
const base: AutoReplyInput = { keywords: "", reply: "", enabled: true, isCatalog: false, repeatAmount: null, repeatUnit: "days", afterReplyId: null, afterAmount: 1, afterUnit: "hours" };
let n = 0;
const text = (from: string, body: string) => handleInboundSms({ From: from, To: "+18454157585", Body: body, MessageSid: `SMar-${++n}` });
const sentTexts = async (p: string, id: number) => (await db.select().from(schema.messages).where(and(eq(schema.messages.toNumber, p), eq(schema.messages.direction, "out")))).filter((m) => m.event === `auto_reply:${id}` && m.status !== "ignored");
const raw = (from: string, subject: string, extra: string[] = []) => Buffer.from([`From: Customer <${from}>`, "To: info@hupupattractions.com", `Subject: ${subject}`, `Message-ID: <ar${++n}@example.com>`, ...extra, "MIME-Version: 1.0", "Content-Type: text/plain", "", "Hello", ""].join("\r\n"));
const repliesTo = (to: string) => h.emails.filter((e) => e.to === to);
const WEEKDAY_NOON = new Date("2026-12-02T17:00:00Z"); // Wednesday 12 PM in New York (open, not Shabbos)

describe("Automatic Replies", () => {
  it("text: new words wait for the Owner's approval (no reply); On approves them; the keyword matches any capitals; changed words wait again", async () => {
    const r = await saveAutoReply(null, { ...base, keywords: "PARKING, PARK", reply: "Free parking in the back." }, null, "Owner");
    expect(r.message).toContain("waiting for the Owner's approval");
    await text("+18455550601", "parking");
    expect(await sentTexts("+18455550601", r.id!)).toHaveLength(0); // waiting: nothing sent, it goes to the inbox
    await setAutoReplyOn(r.id!, true, null, "Owner");
    await text("+18455550602", "Park!");
    expect(await sentTexts("+18455550602", r.id!)).toHaveLength(1);
    await saveAutoReply(r.id!, { ...base, keywords: "PARKING, PARK", reply: "Parking is free." }, null, "Owner");
    await text("+18455550603", "PARKING");
    expect(await sentTexts("+18455550603", r.id!)).toHaveLength(0); // changed words: off until approved again
  });

  it("text: Off sends nothing; the limit stops a repeat inside its time", async () => {
    const r = await saveAutoReply(null, { ...base, keywords: "HOURS", reply: "We are open Sunday to Thursday.", repeatAmount: 1, repeatUnit: "days" }, null, "Owner");
    await setAutoReplyOn(r.id!, true, null, "Owner");
    await text("+18455550611", "hours");
    await text("+18455550611", "hours");
    expect(await sentTexts("+18455550611", r.id!)).toHaveLength(1);
    await setAutoReplyOn(r.id!, false, null, "Owner");
    await text("+18455550612", "hours");
    expect(await sentTexts("+18455550612", r.id!)).toHaveLength(0);
  });

  it("STOP, START and HELP stay locked: never a trigger, on texts or emails", async () => {
    for (const w of ["STOP", "start", "Help", "UNSTOP", "JOIN"]) {
      expect(await checkAutoReply({ ...base, keywords: w, reply: "x" }, null), w).toMatch(/carrier word/);
      expect(await checkAutoReply({ ...base, channel: "email", keywords: w, reply: "x" }, null), w).toMatch(/carrier word/);
    }
  });

  it("email: the subject contains a word (any capitals) gets the reply with its subject and the catalog PDF flag; once per sender in its time", async () => {
    const r = await saveAutoReply(null, { ...base, channel: "email", keywords: "PRICES, PRICE", reply: "Thank you for asking. Our prices are on hupupattractions.com.", emailSubject: "Our Prices" }, null, "Owner");
    await setAutoReplyOn(r.id!, true, null, "Owner");
    await fileEmail(raw("chana@example.org", "Price list for Sunday?"), null, WEEKDAY_NOON, "chana@example.org");
    expect(repliesTo("chana@example.org")).toEqual([expect.objectContaining({ subject: "Our Prices", text: "Thank you for asking. Our prices are on hupupattractions.com.", headers: { "Auto-Submitted": "auto-replied" } })]);
    await fileEmail(raw("chana@example.org", "PRICES again"), null, WEEKDAY_NOON, "chana@example.org");
    expect(repliesTo("chana@example.org")).toHaveLength(1); // the limit
    await fileEmail(raw("yossi@example.org", "Hello there"), null, WEEKDAY_NOON, "yossi@example.org");
    expect(repliesTo("yossi@example.org")).toHaveLength(0); // no word in the subject, no "any email" reply
  });

  it("email: an 'any email' reply only while closed is quiet in open hours; never to an automatic sender; never doubles the built-in Catalog reply", async () => {
    const r = await saveAutoReply(null, { ...base, channel: "email", emailMatch: "any", keywords: "", reply: "Thank you for your email. We will answer when we open.", activeHours: "shabbos" }, null, "Owner");
    expect(r.ok, r.message).toBe(true);
    await setAutoReplyOn(r.id!, true, null, "Owner");
    expect((await handleEmailAutoReply({ from: "rivky@example.org", subject: "Question", now: WEEKDAY_NOON })).reason).toBe("not_active_now");
    const SHABBOS = new Date("2026-12-05T17:00:00Z"); // Saturday noon in New York
    expect((await handleEmailAutoReply({ from: "rivky@example.org", subject: "Question", now: SHABBOS })).replied).toBe(true);
    expect((await handleEmailAutoReply({ from: "noreply@shop.example", subject: "Your order", now: SHABBOS })).reason).toBe("automatic_sender");
    expect(automaticSender("leah@example.org", { "auto-submitted": "auto-replied" })).toBe(true);
    expect(automaticSender("list@example.org", { "list-id": "<news.example.org>" })).toBe(true);
    // audit Dec 4 (Other): other auto-responder marks are never answered either (no reply loops)
    expect(automaticSender("leah@example.org", { "x-autoreply": "yes" })).toBe(true);
    expect(automaticSender("leah@example.org", { "x-autorespond": "Out of office" })).toBe(true);
    expect(automaticSender("leah@example.org", { precedence: "auto_reply" })).toBe(true);
    expect(automaticSender("leah@example.org", { "x-auto-response-suppress": "All" })).toBe(true);
    expect(automaticSender("leah@example.org", { "x-auto-response-suppress": "OOF, AutoReply" })).toBe(true);
    expect(automaticSender("leah@example.org", { "x-auto-response-suppress": "DR, NDR" })).toBe(false);
    expect(automaticSender("leah@example.org", { "auto-submitted": "no" })).toBe(false);
    expect(automaticSender("info@hupupattractions.com")).toBe(true);
    expect((await handleEmailAutoReply({ from: "dov@example.org", subject: "Catalog", now: SHABBOS })).reason).toBe("catalog_builtin");
  });

  it("C7 (15:00 deep check): a word counts only as a whole word in the subject", async () => {
    const { subjectHas } = await import("@/lib/email-auto-replies");
    expect(subjectHas("My current invoice", "RENT")).toBe(false);
    expect(subjectHas("Attention please", "TENT")).toBe(false);
    expect(subjectHas("Found you on Facebook", "BOOK")).toBe(false);
    expect(subjectHas("Can I book Sunday?", "BOOK")).toBe(true);
    expect(subjectHas("Price list please", "PRICELIST")).toBe(true);
    expect(subjectHas("RE: Tent rental", "TENT")).toBe(true);
  });

  it("audit Dec 4 (Other): with no repeat window every email is answered, up to LOOP_CAP an hour per sender (a reply loop stops)", async () => {
    const r = await saveAutoReply(null, { ...base, channel: "email", keywords: "LOOPTEST", reply: "Thank you.", repeatAmount: 0, repeatUnit: "days" }, null, "Owner");
    await setAutoReplyOn(r.id!, true, null, "Owner");
    const reasons: string[] = [];
    for (let i = 0; i < LOOP_CAP + 2; i++) reasons.push((await handleEmailAutoReply({ from: "bot@example.org", subject: "Re: looptest", now: new Date(WEEKDAY_NOON.getTime() + i * 60_000) })).reason);
    expect(reasons.filter((x) => x === "sent")).toHaveLength(LOOP_CAP);
    expect(reasons.slice(LOOP_CAP)).toEqual(["repeat", "repeat"]);
    expect((await handleEmailAutoReply({ from: "bot@example.org", subject: "looptest", now: new Date(WEEKDAY_NOON.getTime() + 2 * 3_600_000) })).reason).toBe("sent"); // an hour later
    expect((await handleEmailAutoReply({ from: "person@example.org", subject: "looptest", now: new Date(WEEKDAY_NOON.getTime() + 10 * 60_000) })).reason).toBe("sent"); // another sender
  });

  it("only one 'any email' reply at a time", async () => {
    expect(await checkAutoReply({ ...base, channel: "email", emailMatch: "any", keywords: "", reply: "Second" }, null)).toMatch(/already answers any email/);
  });
});
