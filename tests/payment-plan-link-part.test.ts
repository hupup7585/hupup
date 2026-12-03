import { readFileSync } from "node:fs";
import { beforeEach, describe, expect, it, vi } from "vitest";

/* Question (c) for Abraham (Dec 3, 2026), built Off: "Payment Plan: Payment Link Takes the Next Part". Off (today): the
   link asks for the whole balance and a short payment needs attention. On (with payment plans on): a one-day order with
   a valid plan pays its next part on the link; the first part confirms the order like a deposit (no underpaid email);
   later parts are paid on the same link. Payments are recorded with markPaid only; no card company is called. */
const h = vi.hoisted(() => ({ s: {} as Record<string, unknown>, emails: [] as string[] }));
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/settings", async (orig) => {
  const real = await orig<typeof import("@/lib/settings")>();
  return { ...real, getSettings: async () => ({ ...real.SETTING_DEFAULTS, ...h.s }) };
});
vi.mock("@/lib/notify", async (orig) => ({
  ...(await orig<typeof import("@/lib/notify")>()),
  sendEmail: async (_to: string, subject: string) => (h.emails.push(subject), { sent: true }),
  sendSms: async () => ({ sent: true }),
}));
process.env.AUTH_SECRET = "test-secret-at-least-24-characters-long";
process.env.ADMIN_EMAIL = "owner@example.com";

import { and, eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { markPaid } from "@/lib/orders";
import { planLinkPart, savePlan } from "@/lib/payment-plan";
import { linkBalance } from "@/lib/deposit-balance-link";
import { SETTING_DEFAULTS } from "@/lib/settings";
import { configDef } from "@/lib/config-registry";

const ON = { paymentPlanOn: true, paymentPlanLinkPart: true };
async function planned(total = 20000) {
  const [o] = await db.insert(schema.orders).values({ status: "PENDING_PAYMENT", channel: "WEB", eventDate: "2027-10-20", pickupDate: "2027-10-21", subtotalCents: total, totalCents: total }).returning();
  const r = await savePlan(o.id, "2027-10-01 = 80.00\n2027-10-15 = 120.00", { userId: null, role: "owner" }, { paymentPlanOn: true });
  expect(r.ok).toBe(true);
  return o;
}
const row = async (id: number) => (await db.select().from(schema.orders).where(eq(schema.orders.id, id)))[0];

beforeEach(() => {
  h.s = {};
  h.emails = [];
});

describe("payment plan: the link takes the next part", () => {
  it("Off to start, editable in Admin", () => {
    expect(SETTING_DEFAULTS.paymentPlanLinkPart).toBe(false);
    expect(configDef("paymentPlanLinkPart")).toMatchObject({ mode: "edit", type: "bool", group: "Payments" });
  });

  it("Off (or plans off): no part, and a short payment needs attention as today", async () => {
    const o = await planned();
    h.s = { paymentPlanOn: true };
    expect(await planLinkPart(h.s, await row(o.id))).toBeNull();
    h.s = { paymentPlanLinkPart: true };
    expect(await planLinkPart(h.s, await row(o.id))).toBeNull();
    h.s = { paymentPlanOn: true };
    await markPaid(o.id, 8000, "sola", "P-OFF-1");
    expect((await row(o.id)).status).toBe("NEEDS_ATTENTION");
  });

  it("On: the first part confirms the order (no underpaid email), the next part is paid on the same link", async () => {
    h.s = ON;
    const o = await planned();
    expect(await planLinkPart(h.s, await row(o.id))).toEqual({ cents: 8000, date: "2027-10-01", firstCents: 8000 });
    await markPaid(o.id, 8000, "sola", "P-ON-1");
    const after = await row(o.id);
    expect(after.status).toBe("CONFIRMED");
    expect(h.emails.filter((s) => /underpaid|less than/i.test(s))).toEqual([]);
    const log = await db.select().from(schema.auditLog).where(and(eq(schema.auditLog.action, "order.plan_part_confirmed"), eq(schema.auditLog.entityId, String(o.id))));
    expect(log).toHaveLength(1);
    // never counted as a B-20 deposit
    expect(await db.select().from(schema.auditLog).where(and(eq(schema.auditLog.action, "order.deposit_confirmed"), eq(schema.auditLog.entityId, String(o.id))))).toHaveLength(0);
    // the later part: the same link takes 120.00, due on its own day
    const bal = await linkBalance([{ order: after }], h.s);
    expect(bal).toEqual({ cents: 12000, orderIds: [o.id], dueDate: "2027-10-15" });
    await markPaid(o.id, 12000, "sola", "P-ON-2");
    expect((await row(o.id)).paidCents).toBe(20000);
    expect(await linkBalance([{ order: await row(o.id) }], h.s)).toBeNull();
  });

  it("On, but less than the first part: needs attention as today", async () => {
    h.s = ON;
    const o = await planned();
    await markPaid(o.id, 5000, "sola", "P-LOW-1");
    expect((await row(o.id)).status).toBe("NEEDS_ATTENTION");
  });

  it("the pay page and its server action use the same next part (worked out on the server)", () => {
    const page = readFileSync("src/app/pay/[orderId]/page.tsx", "utf8");
    const act = readFileSync("src/app/pay/[orderId]/actions.ts", "utf8");
    expect(page).toContain("planLinkPart(depositSt, group.orders[0].order)");
    expect(act).toContain("planLinkPart(linkSt, group.orders[0].order)");
  });
});

describe("payment plan link and reminders", () => {
  it("a confirmed plan order can get the reminder with the link while the link takes parts", async () => {
    const { sendPaymentReminderNow } = await import("@/lib/payment-reminders");
    const [c] = await db.insert(schema.customers).values({ name: "Test", phone: "+18455550199", email: "plan@example.com" }).returning();
    h.s = ON;
    const o = await planned();
    await db.update(schema.orders).set({ customerId: c.id }).where(eq(schema.orders.id, o.id));
    await markPaid(o.id, 8000, "sola", "P-REM-1");
    const R = { paymentRemindersOn: true, paymentReminderSubject: "Test {order}", paymentReminderWords: "Test {balance} due {date}. {link}" };
    h.s = { ...R, paymentPlanOn: true }; // link part Off: no usable link for a confirmed order
    expect((await sendPaymentReminderNow(o.id, null, new Date("2027-10-12T15:00:00Z"))).ok).toBe(false);
    h.s = { ...R, ...ON };
    expect((await sendPaymentReminderNow(o.id, null, new Date("2027-10-12T15:00:00Z"))).ok).toBe(true);
  });
});
