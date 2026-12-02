import { beforeAll, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";

/* Placed By (Abraham, Nov 30, 2026, 10:49 PM ET): every order page shows who placed the order: "Website", "Phone Line"
   with the caller's number, or "Staff in Admin: [name] ([role])"; saved when the order is made (never edited); old
   orders are filled in from the records when the maker can be known, else "Not recorded (before Nov 30, 2026)"; the
   Orders list has a Placed By column and filter; the first Status History line names the staff member, not "System". */
const who = vi.hoisted(() => ({ s: { userId: null as number | null, role: "owner", name: "Owner" } }));
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/auth", async (orig) => ({ ...(await orig<typeof import("@/lib/auth")>()), requireAdmin: async () => who.s, requireOwner: async () => who.s }));
vi.mock("next/headers", () => ({ headers: async () => new Headers() }));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));
vi.mock("@/lib/notify", async (orig) => ({ ...(await orig<typeof import("@/lib/notify")>()), sendSms: async () => ({ sent: true }), sendEmail: async () => ({ sent: true }), sendOrderText: async () => ({ texted: true, emailed: false, message: "" }) }));

import { eq, sql } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { createBookingAction } from "@/app/admin/(app)/pos/actions";
import { listOrders } from "@/lib/admin-queries";
import { NOT_RECORDED, placedBy } from "@/lib/placed-by";
import { OWNER_FULL_NAME } from "@/lib/config";

vi.useFakeTimers({ toFake: ["Date"] });
vi.setSystemTime(new Date("2026-12-01T17:00:00Z")); // a Tuesday noon in New York (booking open)

let castle = 0;
let secretaryId = 0;
const base = { name: "Sara Klein", email: "", deliveryTime: "", notes: "", termsVia: "phone", amountPaid: "", address: "12 Forest Road, Kiryas Joel, NY 10950" };
const get = async (id: number) => (await db.select().from(schema.orders).where(eq(schema.orders.id, id)))[0];

beforeAll(async () => {
  process.env.PUBLIC_BASE_URL = "https://hupup.example";
  const [c] = await db.insert(schema.categories).values({ name: "Jumping Balloons", sortOrder: 1, active: true }).returning();
  castle = (await db.insert(schema.products).values({ categoryId: c.id, name: "Royal Castle", priceCents: 18999, quantity: 9, active: true }).returning())[0].id;
  secretaryId = (await db.insert(schema.adminUsers).values({ name: "Rivky Weiss", phone: "+18457770188", role: "secretary", active: true }).returning())[0].id;
});

describe("Placed By", () => {
  it("an order made by a Secretary login shows her name and role, saved on the order", async () => {
    who.s = { userId: secretaryId, role: "secretary", name: "Rivky Weiss" };
    const r = await createBookingAction({ ...base, date: "2027-02-09", items: { [castle]: 1 }, phone: "845-555-0161", payment: "later" } as never);
    expect(r.ok).toBe(true);
    const o = await get(r.orderId!);
    expect([o.createdByStaffId, o.createdByRole, o.createdByName]).toEqual([secretaryId, "secretary", "Rivky Weiss"]);
    expect(placedBy(o)).toBe("Staff in Admin: Rivky Weiss (Secretary)");
  });

  it("the Owner's own sign-in (no staff row) shows the Owner's name", async () => {
    who.s = { userId: null, role: "owner", name: OWNER_FULL_NAME };
    const r = await createBookingAction({ ...base, date: "2027-02-10", items: { [castle]: 1 }, phone: "845-555-0162", payment: "later" } as never);
    expect(placedBy(await get(r.orderId!))).toBe(`Staff in Admin: ${OWNER_FULL_NAME} (Owner)`);
  });

  it("a website order shows Website; a hotline order shows Phone Line and the number that called", async () => {
    expect(placedBy({ channel: "WEB", createdByRole: null, createdByName: null, createdByStaffId: null })).toBe("Website");
    const [call] = await db.insert(schema.callSessions).values({ callSid: "CA-placed-by-1", fromNumber: "+18455550177" }).returning();
    const [o] = await db.insert(schema.orders).values({ status: "CONFIRMED", channel: "PHONE", eventDate: "2027-02-11", pickupDate: "2027-02-12", subtotalCents: 1, callSid: call.callSid }).returning();
    const [row] = await listOrders({ placedBy: "phone", status: "ALL" });
    expect(row.id).toBe(o.id);
    expect(placedBy({ channel: "PHONE", createdByRole: null, createdByName: null, createdByStaffId: null }, row.caller_phone)).toBe("Phone Line, (845) 555-0177");
  });

  it("an old order with no record says 'Not recorded (before Nov 30, 2026)'", () => {
    expect(placedBy({ channel: "POS", createdByRole: null, createdByName: null, createdByStaffId: null })).toBe(NOT_RECORDED);
    expect(NOT_RECORDED).toBe("Not recorded (before Nov 30, 2026)");
  });

  it("backfill: an old New booking order is filled in from the record it logged (card billing by the Secretary)", async () => {
    const [o] = await db.insert(schema.orders).values({ status: "CONFIRMED", channel: "POS", eventDate: "2027-02-16", pickupDate: "2027-02-17", subtotalCents: 1 }).returning();
    await db.insert(schema.auditLog).values({ userId: secretaryId, action: "order.card_billing", entityType: "order", entityId: String(o.id), after: { at: "new booking" } });
    const migration = readFileSync("drizzle/0116_placed_by.sql", "utf8").split("--> statement-breakpoint").slice(3);
    for (const stmt of migration) await db.execute(sql.raw(stmt));
    const after = await get(o.id);
    expect(placedBy(after)).toBe("Staff in Admin: Rivky Weiss (Secretary)");
  });

  it("the Orders list filters by Placed By (each staff member, the Owner, Website, Phone Line)", async () => {
    const mine = await listOrders({ placedBy: `staff:${secretaryId}`, status: "ALL" });
    expect(mine.length).toBe(2);
    expect(mine.every((r) => r.created_by_staff_id === secretaryId)).toBe(true);
    expect((await listOrders({ placedBy: "owner", status: "ALL" })).length).toBe(1);
    expect(await listOrders({ placedBy: "web", status: "ALL" })).toEqual([]);
  });

  it("order page: the Placed By line, the first Status History line names the maker; the Orders list column; nothing to edit it", () => {
    const page = readFileSync("src/app/admin/(app)/orders/[id]/page.tsx", "utf8");
    expect(page).toContain("<b>Placed By:</b>");
    expect(page).toContain('n === 0 && staffName(o) ? staffName(o) : "System"');
    const list = readFileSync("src/app/admin/(app)/orders/page.tsx", "utf8");
    expect(list).toContain('"placedBy"');
    expect(list).toContain("data-placed-by-filter");
    // staff cannot edit it: no action anywhere writes it except New booking at creation
    const writers = ["src/app/admin/(app)/pos/actions.ts"];
    expect(readFileSync(writers[0], "utf8")).toContain("createdByStaffId: session.userId ?? null, createdByRole: session.role");
    for (const f of ["src/app/admin/(app)/orders/actions.ts", "src/app/admin/(app)/pos/edit-actions.ts"]) expect(readFileSync(f, "utf8")).not.toContain("createdBy");
  });
});

describe("Deep audit (Dec 1, 2026): a website order is never called 'in person' on Admin screens", () => {
  it("the customer page and the dashboard name the website channel", () => {
    expect(readFileSync("src/app/admin/(app)/customers/[id]/page.tsx", "utf8")).toContain('o.channel === "WEB" ? "Booked on the website"');
    expect(readFileSync("src/app/admin/(app)/page.tsx", "utf8")).toContain('o.channel === "WEB" ? "Website"');
    expect(readFileSync("src/app/admin/(app)/orders/[id]/page.tsx", "utf8")).toContain('o.channel === "WEB" ? "Booked on the website"');
  });
});
