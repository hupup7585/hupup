import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

/*
 * Website-First specification p5 and p7, Complete Rental System p10 (Dec 3, 2026): offline payments (cash, check, Zelle,
 * bank transfer, other) recorded by hand with staff identity, time and reference, and an Owner review mark. Three Admin
 * switches, each Off to start: offlineBankTransferOn, offlineReferenceRequired, offlineAwaitingReview.
 */
const h = vi.hoisted(() => ({ s: {} as Record<string, unknown>, staff: { userId: null as number | null, role: "owner", name: "Owner" } }));
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/settings", async (orig) => {
  const real = await orig<typeof import("@/lib/settings")>();
  return { ...real, getSettings: async () => ({ ...real.SETTING_DEFAULTS, ...h.s }) };
});
vi.mock("@/lib/notify", async (orig) => ({ ...(await orig<typeof import("@/lib/notify")>()), sendSms: async () => ({ sent: true }), sendEmail: async () => ({ sent: true }) }));
vi.mock("@/lib/auth", async (orig) => ({ ...(await orig<typeof import("@/lib/auth")>()), requireAdmin: async () => h.staff, currentStaff: async () => h.staff }));
vi.mock("@/lib/staff-perms", async (orig) => ({ ...(await orig<typeof import("@/lib/staff-perms")>()), can: async () => true }));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));

import { and, eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { SETTING_DEFAULTS } from "@/lib/settings";
import { configDef } from "@/lib/config-registry";
import { CONFIG_EXPLANATIONS } from "@/lib/config-explanations";
import { BUILT_IN, parseMethods, recordAs, recordOptions } from "@/lib/payment-methods";
import { markOfflineChecked, offlineAwaitingReview, offlineAwaitingReviewCount, referenceNeeded } from "@/lib/offline-payments";
import { orderPayments } from "@/lib/order-payments";
import { markOfflineCheckedAction, recordPaymentAction } from "@/app/admin/(app)/orders/actions";

const OWNER = { userId: null, role: "owner", name: "Owner" };
const SECRETARY = { userId: 42, role: "secretary", name: "Rivky" };
let n = 0;
async function order(status = "PENDING_PAYMENT") {
  n++;
  const [cu] = await db.insert(schema.customers).values({ name: "Yoel F", phone: `+1845555${String(7000 + n)}` }).returning();
  const [o] = await db
    .insert(schema.orders)
    .values({ status, channel: "POS", customerId: cu.id, eventDate: "2027-08-10", pickupDate: "2027-08-11", deliveryAddress: "12 Forest Road, Monroe", subtotalCents: 20000, deliveryZone: "area", deliveryFeeCents: 1500, taxPercent: "8.125", taxCents: 1747, totalCents: 23247, paidCents: 0, holdExpiresAt: new Date(Date.now() + 600_000), linkHoldKind: "admin" } as never)
    .returning();
  return o.id;
}
const get = async (id: number) => (await db.select().from(schema.orders).where(eq(schema.orders.id, id)))[0];
const books = async (id: number) => (await db.select().from(schema.bookEntries).where(eq(schema.bookEntries.orderId, id))).filter((b) => b.kind === "income");
const recorded = async (id: number) => (await db.select().from(schema.auditLog).where(and(eq(schema.auditLog.action, "order.payment_recorded"), eq(schema.auditLog.entityId, String(id))))).map((a) => a.after as Record<string, unknown>);

beforeAll(() => {
  process.env.AUTH_SECRET = "test-secret";
  process.env.PUBLIC_BASE_URL = "https://hupup.example";
  process.env.ADMIN_EMAIL = "owner@example.com";
});
beforeEach(() => {
  h.s = {};
  h.staff = OWNER;
});

describe("the three switches are in All Settings, Off to start", () => {
  it("defaults are today and each has its label, group and explanation", () => {
    const d = SETTING_DEFAULTS as Record<string, unknown>;
    expect(d.offlineBankTransferOn).toBe(false);
    expect(d.offlineReferenceRequired).toBe("never");
    expect(d.offlineAwaitingReview).toBe(false);
    expect(configDef("offlineBankTransferOn")).toMatchObject({ mode: "edit", type: "bool", group: "Payments", label: "Bank Transfer as a Way to Record a Payment" });
    expect(configDef("offlineReferenceRequired")).toMatchObject({ mode: "edit", type: "choice", group: "Payments", label: "Reference Number for Offline Payments", choices: ["never", "checkAndBank", "allOffline"] });
    expect(configDef("offlineAwaitingReview")).toMatchObject({ mode: "edit", type: "bool", group: "Payments", label: "Offline Payments Wait for Owner Review" });
    for (const k of ["offlineBankTransferOn", "offlineReferenceRequired", "offlineAwaitingReview"]) expect(CONFIG_EXPLANATIONS[k]?.ifChanged).toBeTruthy();
  });
});

describe("defaults: exactly as today", () => {
  it("the methods list is unchanged and bank is refused", () => {
    const list = parseMethods("");
    expect(BUILT_IN.map((m) => m.key)).not.toContain("bank");
    expect(recordOptions(list).map((o) => o.value)).toEqual(["cash", "check", "zelle", "sola", "other"]);
    expect(recordAs("bank", list)).toBeNull();
  });

  it("no reference needed, no review mark, status as before", async () => {
    h.staff = SECRETARY;
    const id = await order();
    const r = await recordPaymentAction(id, "232.47", "check");
    expect(r.ok).toBe(true);
    expect((await get(id)).status).toBe("CONFIRMED");
    expect((await books(id))[0].checkNo).toBeNull();
    expect((await recorded(id))[0].awaitingReview).toBeUndefined();
    expect(await offlineAwaitingReview(id)).toEqual([]);
    expect(await recordPaymentAction(await order(), "10", "bank")).toMatchObject({ ok: false });
  });
});

describe("offlineBankTransferOn", () => {
  it("On: Bank Transfer is offered before Other and booked as bank", async () => {
    h.s = { offlineBankTransferOn: true };
    expect(recordOptions(parseMethods(""), { bank: true }).map((o) => o.value)).toEqual(["cash", "check", "zelle", "sola", "bank", "other"]);
    const id = await order();
    expect(await recordPaymentAction(id, "232.47", "bank")).toMatchObject({ ok: true });
    expect((await books(id))[0].method).toBe("bank");
    expect((await get(id)).paymentMethod).toBe("bank");
    expect((await orderPayments(id))[0].way).toBe("Bank transfer");
  });
});

describe("offlineReferenceRequired", () => {
  it("checkAndBank: a check needs a reference, cash does not; the reference is saved and listed", async () => {
    h.s = { offlineReferenceRequired: "checkAndBank", offlineBankTransferOn: true };
    expect(referenceNeeded(h.s, "check")).toBe(true);
    expect(referenceNeeded(h.s, "bank")).toBe(true);
    expect(referenceNeeded(h.s, "cash")).toBe(false);
    const id = await order();
    const no = await recordPaymentAction(id, "100", "check");
    expect(no.ok).toBe(false);
    expect(no.message).toMatch(/reference/);
    expect(await books(id)).toHaveLength(0);
    expect((await get(id)).paidCents).toBe(0);
    expect(await recordPaymentAction(id, "100", "check", undefined, " 1042 ")).toMatchObject({ ok: true });
    expect((await books(id))[0].checkNo).toBe("1042");
    expect((await recorded(id))[0].reference).toBe("1042");
    expect((await orderPayments(id))[0].ref).toBe("1042");
    expect(await recordPaymentAction(id, "50", "cash")).toMatchObject({ ok: true });
  });

  it("allOffline: cash, Zelle and other need one too; card by Sola keeps its own rule", () => {
    h.s = { offlineReferenceRequired: "allOffline" };
    for (const m of ["cash", "check", "zelle", "bank", "other"]) expect(referenceNeeded(h.s, m)).toBe(true);
    expect(referenceNeeded(h.s, "sola")).toBe(false);
    expect(referenceNeeded({}, "check")).toBe(false);
  });
});

describe("offlineAwaitingReview", () => {
  it("On: staff's payment is marked, counted and the status works out as without it", async () => {
    h.s = { offlineAwaitingReview: true };
    h.staff = SECRETARY;
    const before = await offlineAwaitingReviewCount();
    const id = await order();
    expect(await recordPaymentAction(id, "100", "cash")).toMatchObject({ ok: true });
    const o = await get(id);
    expect(o.paidCents).toBe(10000);
    expect(o.status).toBe("NEEDS_ATTENTION"); // short, as today
    const w = await offlineAwaitingReview(id);
    expect(w).toHaveLength(1);
    expect(w[0]).toMatchObject({ cents: 10000, method: "cash", by: "Rivky" });
    expect(await offlineAwaitingReviewCount()).toBe(before + 1);

    // the same payment with the switch Off: the same status
    h.s = {};
    const id2 = await order();
    await recordPaymentAction(id2, "100", "cash");
    expect((await get(id2)).status).toBe(o.status);

    // only the Owner can mark it checked; it is logged with who and when
    expect(await markOfflineCheckedAction(id, w[0].id)).toMatchObject({ ok: false });
    h.staff = OWNER;
    expect(await markOfflineCheckedAction(id, w[0].id)).toMatchObject({ ok: true });
    const [log] = await db.select().from(schema.auditLog).where(and(eq(schema.auditLog.action, "order.offline_review_checked"), eq(schema.auditLog.entityId, String(id))));
    expect(log.after).toMatchObject({ recordedId: String(w[0].id), by: "Owner" });
    expect(log.createdAt).toBeInstanceOf(Date);
    expect(await offlineAwaitingReview(id)).toEqual([]);
    expect(await offlineAwaitingReviewCount()).toBe(before);
    expect((await get(id)).paidCents).toBe(10000); // no money moved
    expect(await markOfflineChecked(id, w[0].id, { userId: null, name: "Owner", role: "owner" })).toMatchObject({ ok: true, message: "Already checked." });
  });

  it("the Owner's own entry is never marked, nor a card payment by Sola", async () => {
    h.s = { offlineAwaitingReview: true };
    const id = await order();
    await recordPaymentAction(id, "100", "zelle");
    expect(await offlineAwaitingReview(id)).toEqual([]);
    h.staff = SECRETARY;
    await recordPaymentAction(id, "50", "sola", "778899");
    expect(await offlineAwaitingReview(id)).toEqual([]);
  });
});
