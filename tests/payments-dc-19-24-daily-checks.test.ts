import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

/*
 * Payments deep check (Dec 2, 2026) items 19, 20, 22, 24: Owner-only payment checks, each Off by default.
 * 19 yearly card security reminder + recording warning; 20 Sola health check (3 failures = one email and the down
 * mark, the next success clears it; optional payment link only while down); 22 daily money check (a Sola sale not
 * recorded here is listed); 24 daily export (yesterday's rows, files older than 30 days removed).
 */
const h = vi.hoisted(() => ({ emails: [] as { to: string; subject: string; text: string }[] }));
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/notify", async (orig) => ({ ...(await orig<typeof import("@/lib/notify")>()), sendSms: async () => ({ sent: true }), sendEmail: async (to: string, subject: string, text: string) => (h.emails.push({ to, subject, text }), { sent: true }) }));
vi.mock("@/lib/payments-closed", async (orig) => ({ ...(await orig<typeof import("@/lib/payments-closed")>()), paymentsClosed: async () => null }));

import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { getSettings, saveSetting, SETTING_DEFAULTS } from "@/lib/settings";
import { STATE_KEY, exportKey, readState, runPaymentsDaily, runPaymentsExport, runPciChecks, runSolaHealthCheck, runSolaReconcile, toCsv } from "@/lib/payments-daily";
import { phonePayOffered } from "@/lib/sola-phonepay";

const set = (k: string, v: unknown) => saveSetting(k as never, v as never);
const settings = async () => (await getSettings()) as unknown as Record<string, unknown>;
const eastern = (d: Date) => d.toLocaleString("sv-SE", { timeZone: "America/New_York" });
function solaFetch(rows: { ref: string; cents: number; at: Date; invoice?: string }[] | "fail") {
  return (async () => {
    if (rows === "fail") throw new Error("Sola timed out");
    return new Response(JSON.stringify({ xResult: "S", xReportData: rows.map((r) => ({ xRefNum: r.ref, xAmount: (r.cents / 100).toFixed(2), xEnteredDate: eastern(r.at), xCommand: "cc:sale", ...(r.invoice ? { xInvoice: r.invoice } : {}) })) }));
  }) as unknown as typeof fetch;
}
const resetState = () => db.update(schema.appSettings).set({ value: {} as never }).where(eq(schema.appSettings.key, STATE_KEY));

beforeAll(() => {
  process.env.ADMIN_EMAIL = "owner@example.com";
  process.env.SOLA_API_KEY = "test";
  process.env.SOLA_PHONEPAY_PIN = "1234";
});
beforeEach(async () => {
  h.emails.length = 0;
  await resetState();
});

describe("every new switch is Off by default (today)", () => {
  it("defaults", () => {
    const d = SETTING_DEFAULTS as Record<string, unknown>;
    expect([d.pciReminderMonth, d.solaHealthCheck, d.solaDownAutoLinkOnly, d.dailySolaReconcile, d.dailySolaReconcileTime, d.dailyPaymentsExport, d.solaHealthDown]).toEqual(["", false, false, false, "08:00", false, false]);
  });
  it("with everything off, a run does nothing and sends nothing", async () => {
    const out = await runPaymentsDaily({ now: new Date("2027-03-10T15:00:00Z"), fetcher: solaFetch("fail") });
    expect(out).toMatchObject({ pci: [], health: null, reconcile: null, export: null });
    expect(h.emails).toHaveLength(0);
  });
});

describe("item 19: yearly card security reminder", () => {
  it("once in the chosen month, and a monthly warning while recording is on with card by phone", async () => {
    await set("pciReminderMonth", "3");
    await set("pciSaqNote", "Done Mar 2026 by Abraham");
    const march = new Date("2027-03-10T15:00:00Z");
    expect(await runPciChecks(await settings(), march)).toEqual(["pci-reminder"]);
    expect(await runPciChecks(await settings(), new Date("2027-03-20T15:00:00Z"))).toEqual([]);
    expect(h.emails[0].text).toContain("Done Mar 2026 by Abraham");
    expect(await runPciChecks(await settings(), new Date("2027-04-10T15:00:00Z"))).toEqual([]);
    await set("callRecording", true);
    expect(await runPciChecks(await settings(), new Date("2027-04-10T15:00:00Z"))).toEqual(["pci-recording"]);
    expect(await runPciChecks(await settings(), new Date("2027-04-11T15:00:00Z"))).toEqual([]);
    expect(await runPciChecks(await settings(), new Date("2027-05-01T15:00:00Z"))).toEqual(["pci-recording"]);
    await set("callRecording", false);
    await set("pciReminderMonth", "");
  });
});

describe("item 20: Sola health check", () => {
  it("3 failures: one email and the down mark; the next success clears it", async () => {
    await set("solaHealthCheck", true);
    const t0 = new Date("2027-03-10T15:00:00Z"); // 10 AM Eastern
    const at = (i: number) => new Date(t0.getTime() + i * 15 * 60_000);
    expect(await runSolaHealthCheck(await settings(), { now: at(0), fetcher: solaFetch("fail") })).toBe("fail");
    // within the same 15 minutes: not checked again
    expect(await runSolaHealthCheck(await settings(), { now: new Date(at(0).getTime() + 60_000), fetcher: solaFetch("fail") })).toBeNull();
    expect(await runSolaHealthCheck(await settings(), { now: at(1), fetcher: solaFetch("fail") })).toBe("fail");
    expect(await runSolaHealthCheck(await settings(), { now: at(2), fetcher: solaFetch("fail") })).toBe("down");
    expect(await runSolaHealthCheck(await settings(), { now: at(3), fetcher: solaFetch("fail") })).toBe("fail");
    expect(h.emails.filter((e) => e.subject.includes("Sola is not answering"))).toHaveLength(1);
    expect((await readState()).healthDownSince).toBeTruthy();
    expect((await settings()).solaHealthDown).toBe(true);
    expect(await runSolaHealthCheck(await settings(), { now: at(4), fetcher: solaFetch([]) })).toBe("back");
    expect((await readState()).healthDownSince).toBeNull();
    expect((await settings()).solaHealthDown).toBe(false);
    expect(h.emails.filter((e) => e.subject.includes("Sola answers again"))).toHaveLength(1);
  });

  it("outside business hours: no check", async () => {
    expect(await runSolaHealthCheck(await settings(), { now: new Date("2027-03-10T05:00:00Z"), fetcher: solaFetch("fail") })).toBeNull();
    await set("solaHealthCheck", false);
    expect(await runSolaHealthCheck(await settings(), { now: new Date("2027-03-10T15:00:00Z"), fetcher: solaFetch("fail") })).toBeNull();
  });

  it("review fix: turning the check off clears a down mark", async () => {
    await set("solaHealthCheck", true);
    const t0 = new Date("2027-03-17T15:00:00Z");
    for (let i = 0; i < 3; i++) await runSolaHealthCheck(await settings(), { now: new Date(t0.getTime() + i * 15 * 60_000), fetcher: solaFetch("fail") });
    expect((await settings()).solaHealthDown).toBe(true);
    await set("solaHealthCheck", false);
    expect(await runSolaHealthCheck(await settings(), { now: new Date(t0.getTime() + 50 * 60_000), fetcher: solaFetch("fail") })).toBe("cleared");
    expect((await readState()).healthDownSince).toBeNull();
    expect((await settings()).solaHealthDown).toBe(false);
    // nothing to clear the next time: nothing happens
    expect(await runSolaHealthCheck(await settings(), { now: new Date(t0.getTime() + 65 * 60_000), fetcher: solaFetch("fail") })).toBeNull();
  });

  it("review fix: while marked down, the recovery check runs at night too", async () => {
    await set("solaHealthCheck", true);
    const t0 = new Date("2027-03-18T01:20:00Z"); // 9:20 PM Eastern
    for (let i = 0; i < 3; i++) await runSolaHealthCheck(await settings(), { now: new Date(t0.getTime() + i * 15 * 60_000), fetcher: solaFetch("fail") });
    expect((await settings()).solaHealthDown).toBe(true);
    // 10:30 PM Eastern, outside the usual hours: Sola answers, the mark clears
    expect(await runSolaHealthCheck(await settings(), { now: new Date("2027-03-18T02:30:00Z"), fetcher: solaFetch([]) })).toBe("back");
    expect((await settings()).solaHealthDown).toBe(false);
    // not marked down: no check at night, as before
    expect(await runSolaHealthCheck(await settings(), { now: new Date("2027-03-18T03:00:00Z"), fetcher: solaFetch("fail") })).toBeNull();
  });

  it("payment link only while Sola is down, only with its switch on", () => {
    const base = { solaPhonePayOn: true, solaPhonePayOwnerOnly: false };
    expect(phonePayOffered("+18455550100", { ...base, solaHealthDown: true })).toBe(true);
    expect(phonePayOffered("+18455550100", { ...base, solaHealthDown: true, solaDownAutoLinkOnly: true, solaHealthCheck: true } as never)).toBe(false);
    // review fix (Dec 3, 2026): with the health check off, a leftover mark never keeps card payment by phone off
    expect(phonePayOffered("+18455550100", { ...base, solaHealthDown: true, solaDownAutoLinkOnly: true })).toBe(true);
    expect(phonePayOffered("+18455550100", { ...base, solaHealthDown: false, solaDownAutoLinkOnly: true })).toBe(true);
  });
});

describe("item 22: daily money check", () => {
  it("a Sola sale not recorded here is listed; once a day, after the set time", async () => {
    await set("dailySolaReconcile", true);
    const [c] = await db.insert(schema.categories).values({ name: "Jumping Balloons", ivrDigit: 1, sortOrder: 1, active: true }).returning();
    const pid = (await db.insert(schema.products).values({ categoryId: c.id, name: "Soft Hop", priceCents: 16500, quantity: 5, active: true }).returning())[0].id;
    const { reserveItem } = await import("@/lib/orders");
    const r = await reserveItem({ orderId: null, productId: pid, qty: 1, eventDate: "2027-03-20", channel: "PHONE", status: "PENDING_PAYMENT", holdExpiresAt: new Date(Date.now() + 600_000), callSid: "CArec1" });
    if (!r.ok) throw new Error("no hold");
    await db.update(schema.orders).set({ solaRefNum: "R-ON-ORDER", paidCents: 10000, status: "CONFIRMED", paymentResultAt: new Date("2027-03-09T16:00:00Z") }).where(eq(schema.orders.id, r.orderId));
    const yesterday = new Date("2027-03-09T16:00:00Z");
    const fetcher = solaFetch([
      { ref: "R-ON-ORDER", cents: 10000, at: yesterday, invoice: "HU-11001" },
      { ref: "R-MISSING", cents: 4500, at: yesterday, invoice: "8455550100" },
    ]);
    expect(await runSolaReconcile(await settings(), { now: new Date("2027-03-10T12:30:00Z"), fetcher })).toBeNull(); // 7:30 AM Eastern: before 08:00
    const res = await runSolaReconcile(await settings(), { now: new Date("2027-03-10T13:30:00Z"), fetcher });
    expect(res?.day).toBe("2027-03-09");
    expect(res?.missing.map((m) => m.ref)).toEqual(["R-MISSING"]);
    expect(res?.sola).toBe(14500);
    expect(res?.recorded).toBe(10000);
    expect(h.emails.filter((e) => e.subject.includes("daily money check"))).toHaveLength(1);
    expect(h.emails[0].text).toContain("R-MISSING");
    expect(await runSolaReconcile(await settings(), { now: new Date("2027-03-10T16:30:00Z"), fetcher })).toBeNull(); // once a day
    await set("dailySolaReconcile", false);
  });
});

describe("item 24: daily export of payment records", () => {
  it("writes yesterday's rows and removes files older than 30 days", async () => {
    await set("dailyPaymentsExport", true);
    const put: Record<string, string> = {};
    const deleted: string[] = [];
    const r2 = { ready: () => true, put: async (k: string, d: Uint8Array) => void (put[k] = new TextDecoder().decode(d)), del: async (k: string) => void deleted.push(k) };
    await db.insert(schema.phonepayAttempts).values({ orderId: null, callSid: "CAexp1", amountCents: 777, startedAt: new Date("2027-03-09T18:00:00Z") });
    await db.insert(schema.phonepayAttempts).values({ orderId: null, callSid: "CAexp-today", amountCents: 888, startedAt: new Date("2027-03-10T15:00:00Z") });
    const res = await runPaymentsExport(await settings(), { now: new Date("2027-03-10T12:00:00Z"), r2 });
    expect(res?.day).toBe("2027-03-09");
    expect(put[exportKey("2027-03-09", "phonepay_attempts")]).toContain("CAexp1");
    expect(put[exportKey("2027-03-09", "phonepay_attempts")]).not.toContain("CAexp-today");
    expect(Object.keys(put)).toHaveLength(4);
    expect(deleted).toContain(exportKey("2027-02-07", "phonepay_attempts")); // 31 days before Mar 10
    expect(deleted).not.toContain(exportKey("2027-02-08", "phonepay_attempts"));
    expect(await runPaymentsExport(await settings(), { now: new Date("2027-03-10T14:00:00Z"), r2 })).toBeNull(); // once a day
    await set("dailyPaymentsExport", false);
  });
  it("CSV quoting", () => {
    expect(toCsv([{ a: 'x,"y"', b: null, c: 5 }])).toBe('a,b,c\n"x,""y""",,5\n');
  });
});
