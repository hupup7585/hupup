import { describe, expect, it, vi } from "vitest";

/*
 * Books Spec P5-35 (Dec 3, 2026): the developer specification's 24 acceptance scenarios (section 21). Four are about
 * Books and are checked here: 11 (no refund without permission, by screen or direct request), 12 (Delivery sees no
 * money reports), 20 (every Books switch starts Off, no paid service called) and 23 (the CSV download: amounts, tax,
 * refunds, corrections and stable numbers). The other twenty belong to Booking, Payments, Texts and the website.
 */
const who = vi.hoisted(() => ({ userId: null as number | null, role: "owner" as string, name: "Owner" }));
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));
vi.mock("@/lib/auth", async (orig) => {
  const me = async () => ({ userId: who.userId, role: who.role, name: who.name, phone: "" });
  return { ...(await orig<typeof import("@/lib/auth")>()), currentStaff: me, requireAdmin: me };
});

import { db, schema } from "@/lib/db";
import { canExportBooks, canUseBooks, canWriteBooks } from "@/lib/books";
import { BOOKS_OPTIONS, BOOKS_OPTION_KEYS, booksOptionNow } from "@/lib/books-options";
import { canRefund } from "@/lib/refund-anytime";
import { GET } from "@/app/api/admin/books/export/route";
import { refundPaymentAction } from "@/app/admin/(app)/orders/[id]/stripe-actions";

const as = (userId: number | null, role: string) => Object.assign(who, { userId, role, name: "x" });

describe("Books Spec P5-35: acceptance scenarios for Books", () => {
  it("11: a person without the refund permission cannot refund, by screen or by a direct request", async () => {
    const id = (await db.insert(schema.adminUsers).values({ name: "No Refunds", phone: "+18455550601", role: "secretary" }).returning())[0].id;
    expect(await canRefund({ userId: id, role: "secretary" })).toBe(false);
    expect(await canRefund({ userId: null, role: "delivery" })).toBe(false);
    as(id, "secretary");
    const r = await refundPaymentAction(1, "x", "10.00", "test");
    expect(r.ok).toBe(false);
    expect(r.message).toMatch(/^Not refunded: only the Owner/);
    expect(await db.select().from(schema.orderRefunds)).toEqual([]);
    expect(await db.select().from(schema.refundRequests)).toEqual([]);
  });

  it("12: Delivery cannot open Books or download a money report", async () => {
    const d = { userId: null, role: "delivery" };
    expect([await canUseBooks(d), await canWriteBooks(d), await canExportBooks(d)]).toEqual([false, false, false]);
    as(null, "delivery");
    expect((await GET(new Request("http://x/api/admin/books/export?report=pnl&format=csv"))).status).toBe(403);
  });

  it("20: every Books switch starts at today's behavior (Off) in a new database", async () => {
    expect(BOOKS_OPTIONS.map((o) => o.key).sort()).toEqual([...BOOKS_OPTION_KEYS].sort());
    for (const o of BOOKS_OPTIONS) {
      if (o.choices) expect(o.choices[0].value, o.key).toBe("");
      expect(await booksOptionNow(o.key), o.key).toBe("");
    }
  });

  it("23: the CSV download has the amounts, sales tax, refunds, corrections and stable numbers", async () => {
    as(null, "owner");
    const [inc] = await db.insert(schema.bookEntries).values({ entryDate: "2026-11-10", kind: "income", category: "Bookings", amountCents: 10800, rentalCents: 10000, taxCents: 800, method: "cash", orderId: 501, source: "auto" }).returning();
    const [ref] = await db.insert(schema.bookEntries).values({ entryDate: "2026-11-12", kind: "refund", category: "Bookings", amountCents: 2160, rentalCents: 2000, taxCents: 160, method: "cash", orderId: 501, source: "auto" }).returning();
    const [fix] = await db.insert(schema.bookEntries).values({ entryDate: "2026-11-13", kind: "income", category: "Bookings", amountCents: -100, rentalCents: -100, method: "cash", orderId: 501, correctsId: inc.id, source: "manual" }).returning();
    await db.insert(schema.bookEntries).values({ entryDate: "2026-12-01", kind: "income", category: "Bookings", amountCents: 999, rentalCents: 999, method: "cash", source: "auto" });
    const csv = await (await GET(new Request("http://x/api/admin/books/export?report=ledger&from=2026-11-01&to=2026-11-30&format=csv"))).text();
    const rows = csv.split("\n").map((l) => l.split(",").map((c) => c.replace(/^"|"$/g, "")));
    const h = rows[0];
    const col = (n: string) => h.indexOf(n);
    const row = (id: number) => rows.find((r) => r[0] === String(id))!;
    expect(rows.length).toBe(4); // the filter: only November, the December entry is left out
    expect(row(inc.id)[col("Amount")]).toBe("108");
    expect(row(inc.id)[col("Sales tax")]).toBe("8");
    expect(row(inc.id)[col("Booking")]).toBe("501");
    expect(row(ref.id)[col("Amount")]).toBe("21.6");
    expect(row(ref.id)[col("Sales tax")]).toBe("1.6");
    expect(row(fix.id)[col("Corrects #")]).toBe(String(inc.id));
    expect(row(fix.id)[col("Amount")]).toBe("-1");
    // the same download twice: the same numbers (stable identifiers)
    const again = await (await GET(new Request("http://x/api/admin/books/export?report=ledger&from=2026-11-01&to=2026-11-30&format=csv"))).text();
    expect(again).toBe(csv);
  });
});
