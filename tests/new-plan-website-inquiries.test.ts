import { afterEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";

/* New plan NP-W28..W33 (Website-First 3.2 F and G, 4.3, 15.3; Dec 3, 2026): the website inquiry forms. */
const h = vi.hoisted(() => ({ alerts: [] as { id: string; subject: string }[] }));
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("next/headers", () => ({ headers: async () => new Headers({ "x-forwarded-for": "198.51.100.170", "user-agent": "UA" }) }));
vi.mock("@/lib/owner-alert-routes", async (orig) => ({
  ...(await orig<typeof import("@/lib/owner-alert-routes")>()),
  ownerAlertEmail: async (id: string, _to: string, subject: string) => (h.alerts.push({ id, subject }), { sent: true }),
}));

import { count, eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { saveSetting } from "@/lib/settings";
import { DRAFT_INQUIRY_WORDS, checkInquiryWords, parseInquiryWords } from "@/lib/inquiry-copy";
import { changeInquiry, checkInquiry, inquiryFormOn, submitInquiry } from "@/lib/inquiries";
import { sendContactInquiry, sendOrgInquiry } from "@/app/contact/actions";
import { OWNER_ALERT_LIST } from "@/lib/owner-alert-routes";

const env = { ...process.env };
afterEach(() => {
  process.env = { ...env };
});
const ctx = (ip = "203.0.113.5") => ({ ip, userAgent: "UA", page: "/contact" });
const n = async (t: Parameters<typeof db.select>[0] extends never ? never : any) => Number((await db.select({ n: count() }).from(t))[0].n);
const form = (o: Record<string, string>) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(o)) f.set(k, v);
  return f;
};

describe("switches and words", () => {
  it("both forms are off by default; on the live site a form needs the Owner's approved words", () => {
    expect(inquiryFormOn("contact", {}, {})).toBe(false);
    expect(inquiryFormOn("organization", {}, {})).toBe(false);
    expect(inquiryFormOn("contact", { siteInquiryFormOn: true }, { VERCEL_ENV: "preview" })).toBe(true);
    expect(inquiryFormOn("contact", { siteInquiryFormOn: true }, { VERCEL_ENV: "production" })).toBe(false);
    expect(inquiryFormOn("contact", { siteInquiryFormOn: true, siteInquiryWords: "send: Send" }, { VERCEL_ENV: "production" })).toBe(true);
    expect(inquiryFormOn("organization", { siteInquiryFormOn: true }, { VERCEL_ENV: "preview" })).toBe(false);
  });
  it("own words: name: words lines; unknown names refused", () => {
    expect(parseInquiryWords("send: Send My Question\nnope: x")).toEqual({ send: "Send My Question" });
    expect(checkInquiryWords("send: Send")).toBeNull();
    expect(checkInquiryWords("nope: x")).toMatch(/not one of/);
    expect(checkInquiryWords("send: <b>")).toMatch(/Plain words/);
  });
  it("the draft text boxes say optional, and the page never ticks them", () => {
    expect(DRAFT_INQUIRY_WORDS.orderTexts).toMatch(/optional/);
    expect(DRAFT_INQUIRY_WORDS.promoTexts).toMatch(/optional/);
    const src = readFileSync("src/app/contact/InquiryForm.tsx", "utf8");
    expect(src).not.toMatch(/defaultChecked|checked=\{true\}|checked\s*$/m);
    expect(src.match(/type="checkbox" name="(orderTexts|promoTexts)"/g)).toHaveLength(2);
  });
  it("the Owner alert is listed on Owner alerts", () => {
    expect(OWNER_ALERT_LIST.some((a) => a.id === "website_inquiry")).toBe(true);
  });
});

describe("a form makes a lead only", () => {
  it("checks the fields in plain words", () => {
    expect(checkInquiry("contact", { name: "", phone: "8455550000" })).toMatchObject({ ok: false, field: "name" });
    expect(checkInquiry("contact", { name: "A", phone: "12" })).toMatchObject({ ok: false, field: "phone" });
    expect(checkInquiry("contact", { name: "A", phone: "8455550100", email: "bad" })).toMatchObject({ ok: false, field: "email" });
    expect(checkInquiry("contact", { name: "A", phone: "8455550100", eventDate: "12/25" })).toMatchObject({ ok: false, field: "eventDate" });
    expect(checkInquiry("contact", { name: "A", phone: "8455550100" })).toMatchObject({ ok: false, field: "interest" });
    expect(checkInquiry("organization", { name: "A", phone: "8455550100" })).toMatchObject({ ok: false, field: "orgName" });
    expect(checkInquiry("organization", { name: "A", phone: "8455550100", orgName: "School", attendance: "lots" })).toMatchObject({ ok: false, field: "attendance" });
    expect(checkInquiry("contact", { name: "A", phone: "8455550100", interest: "Bounce house" }).ok).toBe(true);
  });
  it("saves the lead with both boxes empty, alerts once, and touches no order, hold or texting sign-up", async () => {
    const before = { orders: await n(schema.orders), holds: await n(schema.unitBookings), consents: await n(schema.smsConsents) };
    const r = await submitInquiry("contact", { name: "Test Person", phone: "845-555-0201", interest: "Bounce house", eventDate: "2027-06-01" }, ctx());
    expect(r).toMatchObject({ ok: true, duplicateOf: null, alerted: true });
    const [row] = await db.select().from(schema.websiteInquiries).where(eq(schema.websiteInquiries.phone, "+18455550201"));
    expect(row).toMatchObject({ kind: "contact", status: "new", orderTextsAsked: false, promoTextsAsked: false, eventDate: "2027-06-01", sourcePage: "/contact" });
    expect(row.consentWords).toContain(`[ ] ${DRAFT_INQUIRY_WORDS.promoTexts}`);
    expect({ orders: await n(schema.orders), holds: await n(schema.unitBookings), consents: await n(schema.smsConsents) }).toEqual(before);
    expect(h.alerts.at(-1)).toMatchObject({ id: "website_inquiry" });
  });
  it("a repeat from the same person is kept and linked, with no second alert", async () => {
    const alerts = h.alerts.length;
    const r = await submitInquiry("contact", { name: "Test Person", phone: "8455550201", message: "Also a maze?" }, ctx());
    expect(r.ok && r.duplicateOf).toBeTruthy();
    expect(r).toMatchObject({ alerted: false });
    expect(h.alerts.length).toBe(alerts);
    expect(await db.select().from(schema.websiteInquiries).where(eq(schema.websiteInquiries.phone, "+18455550201"))).toHaveLength(2);
  });
  it("the trap field saves nothing; the 4th form from one phone in an hour is refused", async () => {
    const all = await n(schema.websiteInquiries);
    expect(await submitInquiry("contact", { name: "Bot", phone: "8455550202", interest: "x", trap: "http://spam" }, ctx())).toMatchObject({ ok: false, trap: true });
    expect(await n(schema.websiteInquiries)).toBe(all);
    for (let i = 0; i < 3; i++) expect((await submitInquiry("contact", { name: "Busy", phone: "8455550203", interest: "x" }, ctx(`203.0.113.${20 + i}`))).ok).toBe(true);
    expect(await submitInquiry("contact", { name: "Busy", phone: "8455550203", interest: "x" }, ctx("203.0.113.30"))).toMatchObject({ ok: false, limit: true });
  });
  it("the internet address limit follows the Owner's number", async () => {
    await saveSetting("siteInquiryPerIpHour" as never, "2" as never);
    expect((await submitInquiry("contact", { name: "A", phone: "8455550211", interest: "x" }, ctx("203.0.113.99"))).ok).toBe(true);
    expect((await submitInquiry("contact", { name: "B", phone: "8455550212", interest: "x" }, ctx("203.0.113.99"))).ok).toBe(true);
    expect(await submitInquiry("contact", { name: "C", phone: "8455550213", interest: "x" }, ctx("203.0.113.99"))).toMatchObject({ limit: true });
    await saveSetting("siteInquiryPerIpHour" as never, "10" as never);
  });
  it("the per-phone limit follows the Owner's number (long list C)", async () => {
    await saveSetting("siteInquiryPerPhoneHour" as never, "1" as never);
    expect((await submitInquiry("contact", { name: "P", phone: "8455550241", interest: "x" }, ctx("203.0.113.120"))).ok).toBe(true);
    expect(await submitInquiry("contact", { name: "P", phone: "8455550241", interest: "x" }, ctx("203.0.113.121"))).toMatchObject({ limit: true });
    await saveSetting("siteInquiryPerPhoneHour" as never, "3" as never);
  });
  it("the organization form makes an organization lead in the same list", async () => {
    const r = await submitInquiry("organization", { name: "Contact Person", phone: "8455550221", orgName: "Test School", attendance: "250", poRequired: true, location: "Gym" }, ctx("203.0.113.40"));
    expect(r.ok).toBe(true);
    const [row] = await db.select().from(schema.websiteInquiries).where(eq(schema.websiteInquiries.phone, "+18455550221"));
    expect(row).toMatchObject({ kind: "organization", orgName: "Test School", attendance: 250, poRequired: true });
  });
});

describe("the website pages post only while switched on", () => {
  it("off: the action refuses and saves nothing; on (preview): it saves", async () => {
    const all = await n(schema.websiteInquiries);
    expect(await sendContactInquiry({}, form({ name: "X", phone: "8455550231", interest: "y" }))).toMatchObject({ error: expect.stringMatching(/not available/) });
    expect(await sendOrgInquiry({}, form({ name: "X", phone: "8455550231", orgName: "Z" }))).toMatchObject({ error: expect.stringMatching(/not available/) });
    expect(await n(schema.websiteInquiries)).toBe(all);
    Object.assign(process.env, { VERCEL_ENV: "preview" });
    await saveSetting("siteInquiryFormOn" as never, true as never);
    expect(await sendContactInquiry({}, form({ name: "X", phone: "8455550231", interest: "y", orderTexts: "on" }))).toEqual({ done: true });
    const [row] = await db.select().from(schema.websiteInquiries).where(eq(schema.websiteInquiries.phone, "+18455550231"));
    expect(row).toMatchObject({ orderTextsAsked: true, promoTextsAsked: false });
    Object.assign(process.env, { VERCEL_ENV: "production" });
    expect(await sendContactInquiry({}, form({ name: "Y", phone: "8455550232", interest: "y" }))).toMatchObject({ error: expect.stringMatching(/not available/) }); // draft words: never on the live site
    await saveSetting("siteInquiryFormOn" as never, false as never);
  });
});

describe("staff side", () => {
  it("status, assignment, notes and customer link are kept in the history; bad values refused", async () => {
    const [row] = await db.select().from(schema.websiteInquiries).where(eq(schema.websiteInquiries.phone, "+18455550221"));
    expect(await changeInquiry(row.id, "Owner", { status: "flying" })).toMatchObject({ ok: false });
    expect(await changeInquiry(row.id, "Owner", { customerId: 999999 })).toMatchObject({ ok: false });
    expect(await changeInquiry(row.id, "Owner", { status: "contacted", note: "Called, will send a quote" })).toMatchObject({ ok: true });
    const [after] = await db.select().from(schema.websiteInquiries).where(eq(schema.websiteInquiries.id, row.id));
    expect(after.status).toBe("contacted");
    expect(after.staffNotes).toContain("Called");
    expect((after.history as { what: string }[]).at(-1)?.what).toMatch(/status new to contacted; note added/);
    expect(await changeInquiry(row.id, "Owner", {})).toMatchObject({ message: "Nothing changed." });
  });
  it("audit: two notes saved at once are both kept", async () => {
    const [row] = await db.select().from(schema.websiteInquiries).where(eq(schema.websiteInquiries.phone, "+18455550221"));
    await Promise.all([changeInquiry(row.id, "Owner", { note: "Note one at once" }), changeInquiry(row.id, "Secretary", { note: "Note two at once" })]);
    const [after] = await db.select().from(schema.websiteInquiries).where(eq(schema.websiteInquiries.id, row.id));
    expect(after.staffNotes).toContain("Note one at once");
    expect(after.staffNotes).toContain("Note two at once");
    expect((after.history as unknown[]).length).toBe(((row.history as unknown[]) ?? []).length + 2);
  });
  it("only the Owner and Secretary open the list and change a lead (never Delivery)", () => {
    for (const f of ["src/app/admin/(app)/inquiries/page.tsx", "src/app/admin/(app)/inquiries/actions.ts"]) expect(readFileSync(f, "utf8")).toContain('requireStaff(["owner", "secretary"])');
  });
});
