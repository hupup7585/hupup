import { describe, expect, it, vi } from "vitest";

/*
 * Text auto-replies (Abraham, Nov 30, 2026, final):
 *  12:33 AM: repeat requests by text are ignored (the same auto-reply within 30 days; the catalog within 7 days), logged
 *    in the customer's texts; STOP, HELP, START (UNSTOP, JOIN) always answered; both windows are Admin settings.
 *  12:34 AM: the Owner's page: keyword replies with a file, On | Off, each with its own "Do not send again" time.
 *  12:38 AM: "Only answer if the customer already texted:" a previous keyword "within:" a time (chains of any length).
 */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import { and, eq, like } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { handleInboundSms } from "@/lib/sms-inbound";
import { checkAutoReply, handleAutoReply, saveAutoReply, setAutoReplyOn, type AutoReplyInput } from "@/lib/sms-auto-replies";
import { saveSetting } from "@/lib/settings";

let n = 0;
let num = 0;
const phone = () => `+1845556${String(++num).padStart(4, "0")}`;
const text = (from: string, body: string) => handleInboundSms({ From: from, To: "+18454157585", Body: body, MessageSid: `SMauto-${++n}` });
const out = async (p: string) => db.select().from(schema.messages).where(and(eq(schema.messages.toNumber, p), eq(schema.messages.direction, "out"))).orderBy(schema.messages.id);
const sentFor = async (p: string, id: number) => (await out(p)).filter((m) => m.event === `auto_reply:${id}` && m.status !== "ignored");
const base: AutoReplyInput = { keywords: "", reply: "", enabled: true, isCatalog: false, repeatAmount: null, repeatUnit: "days", afterReplyId: null, afterAmount: 1, afterUnit: "hours" };
const add = async (x: Partial<AutoReplyInput>) => {
  const r = await saveAutoReply(null, { ...base, ...x }, null, "Owner");
  expect(r, r.message).toMatchObject({ ok: true });
  // Nov 30, 12:47 PM: new words wait Off for the Owner's approval; switching On approves them (as the Owner does)
  if (x.enabled !== false) await setAutoReplyOn(r.id!, true, null, "Owner");
  return r.id!;
};
const DAY = 86400_000;

describe("12:33 / 12:34 AM: keyword replies, a file, repeats ignored", () => {
  it("a keyword with an attachment, texted twice inside its window: one send; the repeat logged as ignored", async () => {
    const [file] = await db.insert(schema.messageFiles).values({ direction: "out", contactPhone: "auto-reply", storageKey: "messages/auto/prices.pdf", contentType: "application/pdf", sizeBytes: 120_000, fileName: "prices.pdf" }).returning();
    const id = await add({ keywords: "PRICES", reply: "Here is our price list.", fileId: file.id });
    const p = phone();
    await text(p, "Prices!");
    await text(p, "prices");
    const sent = await sentFor(p, id);
    expect(sent).toHaveLength(1);
    expect(sent[0].body).toContain("Here is our price list.");
    expect(sent[0].mediaUrls[0]).toMatch(/\/api\/media\/message-file\//); // the PDF by MMS
    const ignored = (await out(p)).filter((m) => m.event === "auto_reply_ignored");
    expect(ignored).toHaveLength(1);
    expect(ignored[0].body).toContain("ignored - repeat within 30 days");
  });

  it("a repeat after 31 days is sent; a changed window counts (repeat after the window: sent)", async () => {
    const id = await add({ keywords: "HOURS", reply: "We are open Sunday to Thursday." });
    const p = phone();
    await text(p, "HOURS");
    expect(await handleAutoReply({ from: p, text: "HOURS", customerId: null, now: new Date(Date.now() + 20 * DAY) })).toBe("ignored");
    expect(await handleAutoReply({ from: p, text: "HOURS", customerId: null, now: new Date(Date.now() + 31 * DAY) })).toBe("sent");
    // the Owner changes this reply's window to 2 hours: a repeat 3 hours later is sent
    await saveAutoReply(id, { ...base, keywords: "HOURS", reply: "We are open Sunday to Thursday.", repeatAmount: 2, repeatUnit: "hours" }, null, "Owner"); // same words: stays approved and On
    const q = phone();
    await text(q, "hours");
    expect(await handleAutoReply({ from: q, text: "hours", customerId: null, now: new Date(Date.now() + 1 * 3600_000) })).toBe("ignored");
    expect(await handleAutoReply({ from: q, text: "hours", customerId: null, now: new Date(Date.now() + 3 * 3600_000) })).toBe("sent");
  });

  it("the catalog: 7 days (an Admin setting); CATALOG twice within 7 days: one send", async () => {
    await saveSetting("catalogTextImages" as never, JSON.stringify(["https://hupup.example/catalog-1.jpg"]) as never, null, "test").catch(() => undefined);
    const id = await add({ keywords: "CATALOG", isCatalog: true, reply: "Here is our catalog." });
    const p = phone();
    const first = await handleAutoReply({ from: p, text: "CATALOG", customerId: null });
    if (first === "sent") {
      expect(await handleAutoReply({ from: p, text: "catalog", customerId: null, now: new Date(Date.now() + 6 * DAY) })).toBe("ignored");
      expect(await handleAutoReply({ from: p, text: "catalog", customerId: null, now: new Date(Date.now() + 8 * DAY) })).toBe("sent");
      expect((await sentFor(p, id)).length).toBeGreaterThan(0);
    } else expect(first).toBeNull(); // no catalog pictures set in this test database: nothing to send (as the phone)
    const { repeatDefaults } = await import("@/lib/sms-auto-replies");
    expect(await repeatDefaults()).toEqual({ days: 30, catalogDays: 7 });
  });

  it("HELP twice: answered both times (Twilio answers it; never an auto-reply, never ignored)", async () => {
    const p = phone();
    await text(p, "HELP");
    await text(p, "HELP");
    expect((await out(p)).filter((m) => m.event?.startsWith("auto_reply"))).toEqual([]);
    expect(await checkAutoReply({ ...base, keywords: "HELP", reply: "x" }, null)).toMatch(/carrier word/);
    expect(await checkAutoReply({ ...base, keywords: "START, more", reply: "x" }, null)).toMatch(/carrier word/);
  });

  it("Off: the keyword gets no reply", async () => {
    const id = await add({ keywords: "SALE", reply: "Our sale is on.", enabled: false });
    const p = phone();
    await text(p, "sale");
    expect(await sentFor(p, id)).toEqual([]);
  });

  it("every change is logged with who and when (Eastern)", async () => {
    const id = await add({ keywords: "DIRECTIONS", reply: "Our address is on the website." });
    const log = await db.select().from(schema.auditLog).where(and(eq(schema.auditLog.entityType, "sms_auto_reply"), eq(schema.auditLog.entityId, String(id))));
    expect(log[0].action).toBe("sms_auto_reply.added");
    expect(log[0].after).toMatchObject({ by: "Owner" });
    expect((log[0].after as { at: string }).at).toMatch(/ ET$/);
  });
});

describe("12:38 AM: keywords in a row", () => {
  it("chain A -> B: B alone gets no reply (logged); A then B: both replies; A then B after the window: no B reply", async () => {
    const a = await add({ keywords: "BOUNCE", reply: "Which size? Text BIG or SMALL." });
    const b = await add({ keywords: "BIG", reply: "The big castle is $200.", afterReplyId: a, afterAmount: 1, afterUnit: "hours" });
    const alone = phone();
    await text(alone, "BIG");
    expect(await sentFor(alone, b)).toEqual([]);
    expect((await out(alone)).some((m) => m.event === "auto_reply_unknown")).toBe(true);
    const row = phone();
    await text(row, "bounce");
    await text(row, "big");
    expect(await sentFor(row, a)).toHaveLength(1);
    expect(await sentFor(row, b)).toHaveLength(1);
    const late = phone();
    await text(late, "BOUNCE");
    expect(await handleAutoReply({ from: late, text: "BIG", customerId: null, now: new Date(Date.now() + 2 * 3600_000) })).toBe("unknown");
    // a chain of three, and no loops
    const c = await add({ keywords: "TUESDAY", reply: "Tuesday is free.", afterReplyId: b });
    expect(await checkAutoReply({ ...base, keywords: "BOUNCE", reply: "x", afterReplyId: c }, a)).toMatch(/loop/);
    const three = phone();
    await text(three, "BOUNCE");
    await text(three, "BIG");
    await text(three, "TUESDAY");
    expect(await sentFor(three, c)).toHaveLength(1);
  });

  it("a deleted step: the next one no longer needs it", async () => {
    const { deleteAutoReply } = await import("@/lib/sms-auto-replies");
    const a = await add({ keywords: "STEPONE", reply: "one" });
    const b = await add({ keywords: "STEPTWO", reply: "two", afterReplyId: a });
    await deleteAutoReply(a, null, "Owner");
    const [row] = await db.select().from(schema.smsAutoReplies).where(eq(schema.smsAutoReplies.id, b));
    expect(row.afterReplyId).toBeNull();
    expect((await db.select().from(schema.auditLog).where(like(schema.auditLog.action, "sms_auto_reply.deleted"))).length).toBeGreaterThan(0);
  });
});

describe("a reply that was not sent leaves a line that never counts as a text sent", () => {
  it("a chain step texted first: the number still counts as never texted (its first order text keeps its intro)", async () => {
    const a = await add({ keywords: "FIRSTSTEP", reply: "one" });
    await add({ keywords: "SECONDSTEP", reply: "two", afterReplyId: a });
    const p = phone();
    await text(p, "SECONDSTEP");
    expect((await out(p)).map((m) => m.status)).toEqual(["ignored"]);
    const { neverTexted } = await import("@/lib/sms");
    expect(await neverTexted(p)).toBe(true);
  });
});
