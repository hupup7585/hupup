import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/* NEW PLAN Phase 1 (Payments): payment plans in parts. Off to start (no box, no plan used). On: the Owner saves parts
   that add up to the order total; payments pay the parts in date order; reminder emails (when on and approved) use the
   next part's date and amount, with the most sends counted per part. Nothing charges: no Sola or Stripe call. */
const h = vi.hoisted(() => ({ emails: [] as { to: string; subject: string; text: string }[], s: {} as Record<string, unknown> }));
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/settings", async (orig) => {
  const real = await orig<typeof import("@/lib/settings")>();
  return { ...real, getSettings: async () => ({ ...real.SETTING_DEFAULTS, ...h.s }) };
});
vi.mock("@/lib/notify", () => ({
  sendEmail: async (to: string, subject: string, text: string) => (h.emails.push({ to, subject, text }), { sent: true }),
  sendSms: async () => ({ sent: true }),
}));
process.env.AUTH_SECRET = "test-secret-at-least-24-characters-long";

import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import * as PP from "@/lib/payment-plan";
import { paymentReminders, reminderLine } from "@/lib/payment-reminders";
import { SETTING_DEFAULTS } from "@/lib/settings";
import { configDef } from "@/lib/config-registry";

const OWNER = { userId: null, role: "owner" };
const at = (iso: string) => new Date(`${iso}T15:00:00Z`); // 10 AM Eastern on a weekday
let fetchSpy: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
  h.emails = [];
  h.s = {};
  fetchSpy = vi.spyOn(globalThis, "fetch").mockImplementation(async () => new Response("no network", { status: 500 }));
});
afterEach(() => {
  expect(fetchSpy).not.toHaveBeenCalled();
  fetchSpy.mockRestore();
});

async function mkOrder(eventDate: string, total = 30000, paid = 0) {
  const [c] = await db.insert(schema.customers).values({ name: "Test", phone: "+18455550199", email: "plan@example.com" }).returning();
  const [o] = await db.insert(schema.orders).values({ status: "PENDING_PAYMENT", channel: "WEB", customerId: c.id, eventDate, pickupDate: eventDate, subtotalCents: total, totalCents: total, paidCents: paid }).returning();
  return o;
}
const setPaid = (id: number, paid: number) => db.update(schema.orders).set({ paidCents: paid }).where(eq(schema.orders.id, id));
const reload = async (id: number) => (await db.select().from(schema.orders).where(eq(schema.orders.id, id)))[0];

describe("payment plan rules", () => {
  it("Off to start, Owner only, in the Payments group", () => {
    expect(SETTING_DEFAULTS.paymentPlanOn).toBe(false);
    expect(PP.paymentPlanOn(SETTING_DEFAULTS as unknown as Record<string, unknown>)).toBe(false);
    expect(configDef("paymentPlanOn")).toMatchObject({ type: "bool", group: "Payments" });
  });
  it("reads date = amount lines; refuses bad lines, one part, wrong order and too many", () => {
    expect(PP.parsePlan("2026-12-10 = 150.00\n2026-12-20 150")).toEqual({ parts: [{ date: "2026-12-10", cents: 15000 }, { date: "2026-12-20", cents: 15000 }] });
    expect(PP.parsePlan("")).toEqual({ parts: [] });
    expect("error" in PP.parsePlan("Dec 10 = 150")).toBe(true);
    expect("error" in PP.parsePlan("2026-02-30 = 150\n2026-03-01 = 1")).toBe(true);
    expect("error" in PP.parsePlan("2026-12-10 = 300")).toBe(true);
    expect("error" in PP.parsePlan("2026-12-20 = 1\n2026-12-10 = 1")).toBe(true);
    expect("error" in PP.parsePlan("2026-12-10 = 0\n2026-12-11 = 1")).toBe(true);
    const many = Array.from({ length: 13 }, (_, i) => `2027-01-${String(i + 1).padStart(2, "0")} = 1`).join("\n");
    expect("error" in PP.parsePlan(many)).toBe(true);
  });
  it("payments pay the parts in date order", () => {
    const parts = [{ date: "2026-12-10", cents: 10000 }, { date: "2026-12-20", cents: 20000 }];
    expect(PP.nextPart(parts, 0)).toMatchObject({ date: "2026-12-10", leftCents: 10000 });
    expect(PP.nextPart(parts, 12000)).toMatchObject({ date: "2026-12-20", paidCents: 2000, leftCents: 18000 });
    expect(PP.nextPart(parts, 30000)).toBeNull();
    expect(PP.planProblem(parts, 30000)).toBeNull();
    expect(PP.planProblem(parts, 31000)).toMatch(/add up to \$300\.00.*total is \$310\.00/);
  });
});

describe("saving a plan", () => {
  it("Off: refused; Secretary: refused; must match the total; empty removes it; logged, never charged", async () => {
    const o = await mkOrder("2027-01-20");
    expect((await PP.savePlan(o.id, "2027-01-05 = 100\n2027-01-15 = 200", OWNER, {})).ok).toBe(false);
    const on = { paymentPlanOn: true };
    expect((await PP.savePlan(o.id, "2027-01-05 = 100\n2027-01-15 = 200", { userId: null, role: "secretary" }, on)).ok).toBe(false);
    expect((await PP.savePlan(o.id, "2027-01-05 = 100\n2027-01-15 = 100", OWNER, on)).message).toMatch(/add up to/);
    expect(await PP.planFor(o.id)).toEqual([]);
    const r = await PP.savePlan(o.id, "2027-01-05 = 100\n2027-01-15 = 200", OWNER, on);
    expect(r).toEqual({ ok: true, message: "Payment plan saved: 2 parts. Nothing was charged." });
    expect(await PP.planFor(o.id)).toEqual([{ date: "2027-01-05", cents: 10000 }, { date: "2027-01-15", cents: 20000 }]);
    expect(PP.planText(await PP.planFor(o.id))).toBe("2027-01-05 = 100.00\n2027-01-15 = 200.00");
    expect((await PP.savePlan(o.id, "", OWNER, on)).message).toBe("Payment plan removed.");
    expect(await PP.planFor(o.id)).toEqual([]);
    const after = await reload(o.id);
    expect([after.paidCents, after.totalCents, after.status]).toEqual([0, 30000, "PENDING_PAYMENT"]);
  });
});

describe("reminders follow the plan only while it is on", () => {
  const APPROVED = { paymentRemindersOn: true, paymentReminderSubject: "Reminder {order}", paymentReminderWords: "Due {balance} by {date}.", paymentReminderDays: "1", paymentReminderMax: "1" };

  it("Off: the usual due day (the event) and the whole balance, as today", async () => {
    const o = await mkOrder("2027-02-20");
    await PP.savePlan(o.id, "2027-02-05 = 100\n2027-02-15 = 200", OWNER, { paymentPlanOn: true });
    h.s = { ...APPROVED };
    expect((await paymentReminders(at("2027-02-04"))).sent).toBe(0);
    expect((await paymentReminders(at("2027-02-19"))).sent).toBe(1);
    expect(h.emails[0].text).toContain("$300.00");
  });

  it("On: each part's day and amount; the most sends count per part; a part paid moves on to the next", async () => {
    const o = await mkOrder("2027-03-20");
    h.s = { ...APPROVED, paymentPlanOn: true };
    await PP.savePlan(o.id, "2027-03-05 = 100\n2027-03-15 = 200", OWNER, h.s);
    expect((await reminderLine(await reload(o.id), at("2027-03-01")))?.next).toEqual(["2027-03-04"]);
    expect((await paymentReminders(at("2027-03-04"))).sent).toBe(1);
    expect(h.emails.at(-1)!.text).toContain("$100.00");
    expect(h.emails.at(-1)!.text).toMatch(/March 5/);
    await setPaid(o.id, 12000); // the first part and $20.00 of the second
    expect((await paymentReminders(at("2027-03-14"))).sent).toBe(1); // a new part: its own count
    expect(h.emails.at(-1)!.text).toContain("$180.00");
    expect((await paymentReminders(at("2027-03-19"))).sent).toBe(0); // the event day is not a due day under the plan
  });

  it("a plan that no longer matches the order total is not used (the usual due day instead)", async () => {
    const o = await mkOrder("2027-04-20");
    h.s = { ...APPROVED, paymentPlanOn: true };
    await PP.savePlan(o.id, "2027-04-05 = 100\n2027-04-15 = 200", OWNER, h.s);
    await db.update(schema.orders).set({ totalCents: 35000, subtotalCents: 35000 }).where(eq(schema.orders.id, o.id));
    expect(await PP.planDue(h.s, await reload(o.id))).toBeNull();
    expect((await paymentReminders(at("2027-04-04"))).sent).toBe(0);
    expect((await paymentReminders(at("2027-04-19"))).sent).toBe(1);
  });
});

describe("order page wiring", () => {
  it("Owner only, behind the switch, saved by an Owner-only action", () => {
    const page = readFileSync("src/app/admin/(app)/orders/[id]/page.tsx", "utf8");
    expect(page).toMatch(/staff\.role === "owner" && \(await \(async \(\) => \{\s*\/\/ Payment plans in parts[\s\S]*?paymentPlanOn\(/);
    // audit (Dec 3, 2026): a reminder names the next part, but the link asks for the whole balance; the Owner is told
    expect(page).toContain("The payment link still asks for the whole balance due, not one part.");
    const act = readFileSync("src/app/admin/(app)/orders/[id]/reminder-actions.ts", "utf8");
    expect(act).toMatch(/savePaymentPlanAction[\s\S]*requireOwner\("\/admin\/orders\/x"\)/);
    expect(readFileSync("src/lib/payment-plan.ts", "utf8")).not.toMatch(/from "@\/lib\/(sola|stripe|refunds|orders)[^"]*"|markPaid|refundOrder/);
  });
});
