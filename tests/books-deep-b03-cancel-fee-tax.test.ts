import { describe, expect, it, vi } from "vitest";

/* Books deep check B-03 (Dec 3, 2026): a kept cancellation fee: the sales tax stays counted as collected (today), or
   (Books option, with the accountant's OK) comes out; the county uses the towns the Owner added; booked once. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));
vi.mock("@/lib/auth", async (orig) => ({ ...(await orig<typeof import("@/lib/auth")>()), currentStaff: async () => ({ userId: null, role: "owner" }), requireOwner: async () => ({ userId: null, role: "owner" }) }));

import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import * as B from "@/lib/books";
import { todayISO } from "@/lib/dates";
import { booksOption } from "@/lib/books-options";
import { saveSetting } from "@/lib/settings";

async function cancelled(town: string) {
  const [o] = await db.insert(schema.orders).values({ status: "CANCELLED", channel: "POS", eventDate: "2027-05-10", pickupDate: "2027-05-11", subtotalCents: 10_000, taxCents: 813, totalCents: 10_813, paidCents: 10_813, refundedCents: 0, deliveryAddress: `1 Main St, ${town}, NY 10950` }).returning();
  await B.recordBookingPayment(o.id, 10_813, "cash", null, todayISO());
  return o.id;
}

describe("a kept cancellation fee and its sales tax", () => {
  it("the option starts at today's; 'Take it out' works only with the accountant's OK", async () => {
    expect(booksOption({}, "booksCancelFeeTax")).toBe("");
    expect(booksOption({ booksCancelFeeTax: "remove" }, "booksCancelFeeTax")).toBe("");
    expect(booksOption({ booksCancelFeeTax: "remove", booksOptionsAccountantOk: "booksCancelFeeTax" }, "booksCancelFeeTax")).toBe("remove");
    expect(booksOption({ booksCancelFeeTax: "nonsense", booksOptionsAccountantOk: "booksCancelFeeTax" }, "booksCancelFeeTax")).toBe("");
    const { saveBooksOptionsAction } = await import("@/app/admin/(app)/bookkeeping/books-options-actions");
    expect((await saveBooksOptionsAction({ booksCancelFeeTax: "remove" }, [])).message).toContain("tick that the accountant said OK first");
  });
  it("today: the tax stays collected; booked once", async () => {
    const { bookCancellationFee } = await import("@/lib/cancel-refund");
    const id = await cancelled("Monroe");
    expect(await bookCancellationFee(id, 10_813, null)).toBe(10_813);
    expect(await bookCancellationFee(id, 10_813, null)).toBe(0);
    const lines = await db.select().from(schema.bookEntries).where(eq(schema.bookEntries.orderId, id));
    expect(lines.reduce((t, l) => t + (l.kind === "refund" ? -l.taxCents : l.taxCents), 0)).toBe(813);
  });
  it("'Take it out': the tax collected for the booking drops to $0; the county uses the Owner's added towns", async () => {
    await saveSetting("booksCountyTowns" as never, "Rockland: Hillcrest" as never, null, "test");
    const { saveBooksOptionsAction } = await import("@/app/admin/(app)/bookkeeping/books-options-actions");
    expect((await saveBooksOptionsAction({ booksCancelFeeTax: "remove" }, ["booksCancelFeeTax"])).ok).toBe(true);
    const { bookCancellationFee } = await import("@/lib/cancel-refund");
    const id = await cancelled("Hillcrest");
    await bookCancellationFee(id, 10_813, null);
    const lines = await db.select().from(schema.bookEntries).where(eq(schema.bookEntries.orderId, id));
    expect(lines.reduce((t, l) => t + (l.kind === "refund" ? -l.taxCents : l.taxCents), 0)).toBe(0);
    expect(lines.filter((l) => l.source === "manual").every((l) => l.county === "Rockland")).toBe(true);
    const fee = lines.find((l) => l.kind === "cancellation_fee")!;
    expect(fee).toMatchObject({ amountCents: 10_813, taxCents: 0 });
  });
});
