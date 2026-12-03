import { beforeAll, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";

/* Deep check A-01 and A-04 (Abraham, Dec 2, 2026, 8:40 PM ET): six ticks on Staff > Roles did nothing. Each is now
   checked on the server (not only by hiding a button): Approve orders, Approve wording, Approve settings, Edit Order on
   Delivered (add items / full edit) and Change prices. The Owner always can; the Secretary preset keeps what it had, so
   nothing changes for Leah until the Owner changes a tick. A-04: typing a service amount on an order needs Change
   prices only when the Owner turns that switch on (Off = today). */
const who = vi.hoisted(() => ({ userId: null as number | null, role: "owner" as string, name: "Owner" }));
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));
vi.mock("next/navigation", () => ({ redirect: (u: string) => { throw new Error(`REDIRECT ${u}`); } }));
vi.mock("@/lib/auth", async (orig) => {
  const me = async () => ({ userId: who.userId, role: who.role, name: who.name, phone: "" });
  return { ...(await orig<typeof import("@/lib/auth")>()), requireOwner: me, requireAdmin: me, currentStaff: me };
});

import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { saveSetting } from "@/lib/settings";
import { PRESET_PERMS } from "@/lib/permissions";
import { actionRefusal } from "@/lib/staff-perms";
import { canEditOrder, editRights } from "@/lib/edit-order";
import { recordPaymentAction, updateStatusAction } from "@/app/admin/(app)/orders/actions";
import { addCatalogServiceAction } from "@/app/admin/(app)/services/actions";
import { saveSalesTaxAction } from "@/app/admin/(app)/settings/pricing-actions";
import { addServiceAction } from "@/app/admin/(app)/orders/[id]/services-actions";

const ids: Record<string, number> = {};
const as = (k: string) => Object.assign(who, { userId: ids[k], role: "secretary", name: k });
const asOwner = () => Object.assign(who, { userId: null, role: "owner", name: "Owner" });
const REFUSED = /^Only the Owner, or someone the Owner allowed \(Staff > Roles: /;

beforeAll(async () => {
  const [plain] = await db.insert(schema.staffRoles).values({ name: "Plain A01", perms: ["/admin/orders", "/admin/services", "/admin/owner-settings"] }).returning();
  const [rec] = await db.insert(schema.staffRoles).values({ name: "Record A01", perms: ["/admin/orders", "action:recordPayments"] }).returning();
  [{ id: ids.recorder }] = await db.insert(schema.adminUsers).values({ name: "recorder", phone: "+18455550799", role: "secretary", roleId: rec.id }).returning();
  const [rich] = await db.insert(schema.staffRoles).values({ name: "Rich A01", perms: ["/admin/orders", "/admin/services", "/admin/owner-settings", "action:approveOrders", "action:prices", "action:editOrderAdd", "action:editOrderFull"] }).returning();
  // the Secretary preset as the migration saved it (the same row live uses)
  const [sec] = await db.select().from(schema.staffRoles).where(eq(schema.staffRoles.preset, "secretary"));
  expect(sec.perms).toEqual(expect.arrayContaining(PRESET_PERMS.secretary));
  for (const [k, r] of [["plain", plain], ["rich", rich], ["leah", sec]] as const) [{ id: ids[k] }] = await db.insert(schema.adminUsers).values({ name: k, phone: `+18455550${700 + Object.keys(ids).length}`, role: "secretary", roleId: r.id }).returning();
});

describe("A-01: the ticks are checked on the server", () => {
  it("the Owner always can; a role without a tick gets the reason with the tick's name", async () => {
    expect(await actionRefusal({ userId: null, role: "owner" }, "action:prices")).toBeNull();
    expect(await actionRefusal({ userId: ids.plain, role: "secretary" }, "action:prices")).toBe("Only the Owner, or someone the Owner allowed (Staff > Roles: Change prices), can do this.");
    expect(await actionRefusal({ userId: ids.rich, role: "secretary" }, "action:prices")).toBeNull();
  });
  it("Approve orders: confirming a waiting order", async () => {
    const [o] = await db.insert(schema.orders).values({ status: "PENDING_PAYMENT", channel: "POS", eventDate: "2030-08-06", pickupDate: "2030-08-06", subtotalCents: 1000, holdExpiresAt: new Date(Date.now() + 3600_000) }).returning();
    as("plain");
    expect((await updateStatusAction(o.id, "CONFIRMED")).message).toMatch(REFUSED);
    as("leah"); // the Secretary preset has it, as today
    expect((await updateStatusAction(o.id, "CONFIRMED")).message).not.toMatch(REFUSED);
  });
  it("Edit Order on Delivered: add items needs its tick; full edit only with the full tick (Owner: the setting)", async () => {
    const st = { editDeliveredOrders: "yes" };
    expect(await editRights({ userId: null, role: "owner" }, st)).toEqual({ add: true, full: false });
    expect(await editRights({ userId: null, role: "owner" }, { editDeliveredOrders: "full" })).toEqual({ add: true, full: true });
    expect(await editRights({ userId: ids.leah, role: "secretary" }, st)).toEqual({ add: true, full: false });
    const plain = await editRights({ userId: ids.plain, role: "secretary" }, st);
    expect(canEditOrder("secretary", "DELIVERED", st, plain)).toBe(false);
    expect(canEditOrder("secretary", "CONFIRMED", st, plain)).toBe(true); // other statuses as before
    expect(canEditOrder("secretary", "DELIVERED", st, await editRights({ userId: ids.rich, role: "secretary" }, st))).toBe(true);
    expect(canEditOrder("secretary", "DELIVERED", { editDeliveredOrders: "no" }, await editRights({ userId: ids.rich, role: "secretary" }, st))).toBe(false);
  });
  it("AD-05 (c) owner: only the Owner adds items on Delivered; other statuses as before", async () => {
    const st = { editDeliveredOrders: "owner" };
    expect(await editRights({ userId: null, role: "owner" }, st)).toEqual({ add: true, full: false });
    const rich = await editRights({ userId: ids.rich, role: "secretary" }, st);
    expect(rich).toEqual({ add: false, full: false });
    expect(canEditOrder("secretary", "DELIVERED", st, rich)).toBe(false);
    expect(canEditOrder("secretary", "CONFIRMED", st, rich)).toBe(true);
    expect(canEditOrder("owner", "DELIVERED", st, await editRights({ userId: null, role: "owner" }, st))).toBe(true);
  });
  it("Change prices: services list and sales tax refuse without the tick", async () => {
    as("plain");
    expect((await addCatalogServiceAction({ name: "Setup", price: "150", taxable: true })).message).toMatch(REFUSED);
    expect((await saveSalesTaxAction(null, Object.assign(new FormData(), {})))?.message).toMatch(REFUSED);
    as("rich");
    expect((await addCatalogServiceAction({ name: "Setup A01", price: "150", taxable: true })).message).not.toMatch(REFUSED);
    asOwner();
  });
  it("every price button checks the tick (catalog price, discounts, fees, delivery prices, offers)", () => {
    const A = "src/app/admin/(app)/";
    expect(readFileSync(A + "catalog/actions.ts", "utf8")).toMatch(/if \(!was \|\| was\.priceCents !== priceCents\) \{\n\s+const noPrices = await \(await import\("@\/lib\/staff-perms"\)\)\.actionRefusal\(me, "action:prices"\)/);
    for (const [f, n] of [["discounts/actions.ts", 4], ["settings/fees-actions.ts", 4], ["delivery-settings/area-actions.ts", 2], ["offers/actions.ts", 3]] as const)
      expect(readFileSync(A + f, "utf8").match(/requireTick\(owner, "action:prices"\)/g)?.length, f).toBe(n);
  });
  it("Approve wording and Approve settings", () => {
    const A = "src/app/admin/(app)/";
    expect(readFileSync(A + "owner-settings/draft-words-actions.ts", "utf8")).toContain('"action:approveWording"');
    expect(readFileSync(A + "phone/prompts/actions.ts", "utf8").match(/"action:approveWording"/g)).toHaveLength(2);
    expect(readFileSync(A + "config/actions.ts", "utf8")).toContain('"action:approveWording"');
    expect(readFileSync(A + "phone/screens/actions.ts", "utf8")).toContain('"action:approveWording"');
    // an Owner screen ticked for someone is view only for its buttons without Approve settings
    expect(readFileSync("src/lib/auth.ts", "utf8")).toMatch(/if \(!\(await isButtonPress\(\)\)\) return s;\n\s+const \{ can \} = await import\("@\/lib\/staff-perms"\);\n\s+if \(await can\(s, "action:approveSettings"\)\) return s;/);
  });
});

describe("A-04: custom service amounts on an order", () => {
  let order = 0;
  beforeAll(async () => {
    [{ id: order }] = await db.insert(schema.orders).values({ status: "CONFIRMED", channel: "POS", eventDate: "2030-08-13", pickupDate: "2030-08-13", subtotalCents: 1000, totalCents: 1000 }).returning();
  });
  const form = () => { const f = new FormData(); f.set("name", "Setup"); f.set("amount", "150"); return f; };
  it("Off (default): any office staff may type an amount, as today", async () => {
    as("plain");
    expect((await addServiceAction(order, form())).message).not.toMatch(REFUSED);
  });
  it("On: only the Owner and people ticked for Change prices", async () => {
    await saveSetting("customServicePricesTick", true as never);
    as("plain");
    expect((await addServiceAction(order, form())).message).toMatch(REFUSED);
    as("rich");
    expect((await addServiceAction(order, form())).message).not.toMatch(REFUSED);
    asOwner();
    expect((await addServiceAction(order, form())).message).not.toMatch(REFUSED);
  });
});

describe("A-11: a reason to confirm an unpaid order", () => {
  const waiting = async () => (await db.insert(schema.orders).values({ status: "PENDING_PAYMENT", channel: "POS", eventDate: "2030-08-20", pickupDate: "2030-08-20", subtotalCents: 5000, totalCents: 5000, holdExpiresAt: new Date(Date.now() + 3600_000) }).returning())[0].id;
  it("Off (default): confirmed without a reason, as today", async () => {
    asOwner();
    expect((await updateStatusAction(await waiting(), "CONFIRMED")).message).not.toMatch(/Why is it confirmed/);
  });
  it("On: refused without a reason; with one it is kept in Status History; the order page shows the badge", async () => {
    await saveSetting("confirmUnpaidNeedsReason", true as never);
    const id = await waiting();
    expect(await updateStatusAction(id, "CONFIRMED")).toEqual({ ok: false, message: "Why is it confirmed without payment? Write the reason first." });
    expect((await updateStatusAction(id, "CONFIRMED", "Pays cash on delivery")).ok).toBe(true);
    const hist = await db.select().from(schema.orderStatusHistory).where(eq(schema.orderStatusHistory.orderId, id));
    expect(hist.map((x) => x.reason).join(" ")).toContain("Pays cash on delivery");
    expect(readFileSync("src/app/admin/(app)/orders/[id]/page.tsx", "utf8")).toContain(">Confirmed Without Full Payment</span>");
  });
});

describe("AD-04 (b): Record cash, check and other payments, not card charges", () => {
  it("default: the Secretary preset has neither (as built); the tick records cash but never a card payment", async () => {
    expect(PRESET_PERMS.secretary).not.toContain("action:recordPayments");
    const [o] = await db.insert(schema.orders).values({ status: "PENDING_PAYMENT", channel: "POS", eventDate: "2030-08-27", pickupDate: "2030-08-27", subtotalCents: 5000, totalCents: 5000 }).returning();
    as("plain");
    expect((await recordPaymentAction(o.id, "10", "cash")).message).toMatch(/can record a payment\.$/);
    as("recorder");
    expect((await recordPaymentAction(o.id, "10", "sola", "123")).message).toMatch(/can record a card payment\.$/);
    expect((await recordPaymentAction(o.id, "10", "cash")).ok).toBe(true);
    asOwner();
    expect(readFileSync("src/app/admin/(app)/orders/[id]/OrderActions.tsx", "utf8")).toContain('.filter((m) => props.canChargeCard || m.value !== "sola")');
  });
});
