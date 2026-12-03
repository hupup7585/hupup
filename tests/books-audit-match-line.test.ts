import { describe, expect, it, vi } from "vitest";

/* Books audit Dec 2, 2026: matching a statement line by hand never checked the entry numbers. A typo matched the line
   to an entry that does not exist, and one entry could be matched to two lines. Equipment took 2.5 units and failed
   with "Something went wrong". */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/books", async (orig) => ({ ...(await orig<typeof import("@/lib/books")>()), requireBooks: async () => ({ userId: null, role: "owner" }) }));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));
vi.mock("next/navigation", () => ({ redirect: (u: string) => { throw Object.assign(new Error("NEXT_REDIRECT"), { url: u }); } }));

import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { addEntry } from "@/lib/books";
import { BUILT_IN } from "@/lib/payment-methods";

const form = (o: Record<string, string>) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(o)) f.set(k, v);
  return f;
};
const call = async (fn: (f: FormData) => Promise<unknown>, o: Record<string, string>) => decodeURIComponent((await fn(form(o)).catch((e: { url?: string }) => e.url)) as string);
const line = async (desc: string) => (await db.insert(schema.bookBankLines).values({ account: "bank", lineDate: "2027-02-03", description: desc, amountCents: -2500 } as never).returning())[0];
const status = async (id: number) => (await db.select().from(schema.bookBankLines).where(eq(schema.bookBankLines.id, id)))[0];

describe("matching a statement line by hand", () => {
  it("a number that is not an entry is refused and the line stays unmatched", async () => {
    const { matchLineAction } = await import("@/app/admin/(app)/bookkeeping/actions");
    const l = await line("Typo");
    const url = await call(matchLineAction, { id: String(l.id), entryIds: "999999" });
    expect(url).toContain("There is no entry number 999999 in the books.");
    expect((await status(l.id)).status).toBe("unmatched");
  });
  it("a real entry is matched; the same entry on a second line is refused", async () => {
    const { matchLineAction } = await import("@/app/admin/(app)/bookkeeping/actions");
    const e = await addEntry({ entryDate: "2027-02-03", kind: "expense", category: "Fuel", amountCents: 2500, method: "card" } as never, null);
    const a = await line("First");
    const b = await line("Second");
    expect(await call(matchLineAction, { id: String(a.id), entryIds: `#${e.id}` })).toContain("Line matched.");
    expect((await status(a.id)).matchedEntryIds).toEqual([e.id]);
    expect(await call(matchLineAction, { id: String(b.id), entryIds: String(e.id) })).toContain(`Entry number ${e.id} is already matched to another statement line.`);
    expect((await status(b.id)).status).toBe("unmatched");
  });
  it("ignoring a line needs no entry number (as before)", async () => {
    const { matchLineAction } = await import("@/app/admin/(app)/bookkeeping/actions");
    const l = await line("Transfer");
    expect(await call(matchLineAction, { id: String(l.id), ignore: "1" })).toContain("Line marked as ignored.");
  });
});

describe("equipment", () => {
  it("quantity and years are whole numbers", async () => {
    const { addEquipmentAction } = await import("@/app/admin/(app)/bookkeeping/actions");
    for (const [qty, lifeYears] of [["2.5", "5"], ["2", "4.5"]]) {
      expect(await call(addEquipmentAction, { name: "Bounce house", purchaseDate: "2027-01-05", cost: "1000", qty, lifeYears })).toContain("Check the quantity and years.");
    }
    expect(await call(addEquipmentAction, { name: "Bounce house", purchaseDate: "2027-01-05", cost: "1000", qty: "2", lifeYears: "5" })).toContain("Bounce house added to equipment.");
  });
});

describe("bills", () => {
  it("a due date before the bill date is refused; the same day or later is saved", async () => {
    const { addBillAction } = await import("@/app/admin/(app)/bookkeeping/actions");
    expect(await call(addBillAction, { vendor: "Fuel Co", billDate: "2027-03-10", dueDate: "2027-03-01", amount: "50" })).toContain("The due date can't be before the bill date.");
    expect(await call(addBillAction, { vendor: "Fuel Co", billDate: "2027-03-10", dueDate: "2027-03-10", amount: "50" })).toMatch(/Bill number \d+ saved\./);
  });
});

describe("categories", () => {
  it("renaming to a name another category has is refused with a plain message; too long is refused", async () => {
    const { toggleCategoryAction } = await import("@/app/admin/(app)/bookkeeping/actions");
    const [a] = await db.insert(schema.bookCategories).values({ name: "Audit Fuel", kind: "expense" }).returning();
    await db.insert(schema.bookCategories).values({ name: "Audit Tolls", kind: "expense" });
    expect(await call(toggleCategoryAction, { id: String(a.id), rename: "Audit Tolls", active: "on" })).toContain('There is already a category called "Audit Tolls".');
    expect(await call(toggleCategoryAction, { id: String(a.id), rename: "x".repeat(61), active: "on" })).toContain("60 characters at most");
    expect(await call(toggleCategoryAction, { id: String(a.id), rename: "Audit Gas", active: "on" })).toContain("Category updated.");
    expect(await call(toggleCategoryAction, { id: String(a.id), active: "" })).toContain("Category updated.");
    const [row] = await db.select().from(schema.bookCategories).where(eq(schema.bookCategories.id, a.id));
    expect(row).toMatchObject({ name: "Audit Gas", active: false });
  });
});

describe("the Owner's own payment methods on bills and recurring expenses (item 59 follow-up)", () => {
  const venmo = () => JSON.stringify([
    ...BUILT_IN.map((m) => ({ ...m, shows: [...m.shows] })),
    { key: "mvenmo", name: "Venmo", on: true, builtIn: false, shows: ["bookkeeping"], instructions: "" },
  ]);
  it("a bill paid by the Owner's own method is booked as other with its name (it was refused)", async () => {
    const { addBillAction, payBillAction } = await import("@/app/admin/(app)/bookkeeping/actions");
    const { saveSetting } = await import("@/lib/settings");
    await saveSetting("paymentMethodList", venmo());
    const id = Number((await call(addBillAction, { vendor: "Venmo Vendor", billDate: "2027-03-10", dueDate: "2027-03-20", amount: "40" })).match(/Bill number (\d+)/)![1]);
    expect(await call(payBillAction, { billId: String(id), amount: "40", date: "2027-03-12", method: "mvenmo" })).toContain(`recorded on bill number ${id}`);
    const [e] = await db.select().from(schema.bookEntries).where(eq(schema.bookEntries.billId, id));
    expect(e).toMatchObject({ method: "other", notes: "Paid by Venmo." });
    expect(await call(payBillAction, { billId: String(id), amount: "1", date: "2027-03-12", method: "bitcoin" })).toContain("Choose how it was paid from the list.");
    await saveSetting("paymentMethodList", "");
  });
  it("a recurring expense with the Owner's own method records (it failed every time); a plain one is as before", async () => {
    const { addRecurringAction, recordRecurringAction } = await import("@/app/admin/(app)/bookkeeping/actions");
    const { saveSetting } = await import("@/lib/settings");
    await saveSetting("paymentMethodList", venmo());
    for (const [vendor, method] of [["Audit Venmo Sub", "mvenmo"], ["Audit Cash Sub", "cash"]]) {
      expect(await call(addRecurringAction, { vendor, amount: "12", method, frequency: "monthly", nextDate: "2027-01-05" })).toContain("saved");
      const [r] = await db.select().from(schema.bookRecurring).where(eq(schema.bookRecurring.vendor, vendor));
      expect(await call(recordRecurringAction, { id: String(r.id) })).toContain(`Recorded ${vendor}.`);
      const [e] = await db.select().from(schema.bookEntries).where(eq(schema.bookEntries.party, vendor));
      if (method === "mvenmo") expect(e).toMatchObject({ method: "other", notes: "Recurring (monthly). Paid by Venmo." });
      else expect(e).toMatchObject({ method: "cash", notes: "Recurring (monthly)" });
    }
    await saveSetting("paymentMethodList", "");
  });
});

describe("amounts and dates typed in", () => {
  it("a date that is not on the calendar is refused with a plain message", async () => {
    const { isoDate } = await import("@/lib/books");
    expect(isoDate("2027-02-28")).toBe("2027-02-28");
    expect(isoDate("2028-02-29")).toBe("2028-02-29");
    for (const bad of ["2027-02-31", "2027-02-29", "2027-13-01", "2027-00-10", "abc", ""]) expect(isoDate(bad)).toBeNull();
    const { addEntryAction } = await import("@/app/admin/(app)/bookkeeping/actions");
    expect(await call(addEntryAction, { kind: "expense", amount: "10", date: "2027-02-31", tab: "expenses" })).toContain("Enter the date.");
  });
  it("a negative tax, tip or delivery is refused", async () => {
    const { addEntryAction } = await import("@/app/admin/(app)/bookkeeping/actions");
    for (const k of ["tax", "tip", "delivery"]) expect(await call(addEntryAction, { kind: "income", amount: "100", [k]: "-5", date: "2027-02-10", tab: "income" })).toContain(`Check the ${k} amount.`);
    expect(await call(addEntryAction, { kind: "income", amount: "100", tax: "8.13", date: "2027-02-10", tab: "income" })).toMatch(/Saved entry number \d+\./);
  });
});

describe("automatic bank matching", () => {
  it("skips an entry that was corrected and its correction; matches the real one", async () => {
    const { autoMatch, reverseEntry } = await import("@/lib/books");
    const wrong = await addEntry({ entryDate: "2027-06-10", kind: "expense", category: "Fuel", amountCents: 7_123, method: "card" } as never, null);
    await reverseEntry(wrong.id, "Booked twice", null, "2027-06-10");
    const real = await addEntry({ entryDate: "2027-06-10", kind: "expense", category: "Fuel", amountCents: 7_123, method: "card" } as never, null);
    const l = await line("Gas station");
    await db.update(schema.bookBankLines).set({ amountCents: -7_123, lineDate: "2027-06-11" }).where(eq(schema.bookBankLines.id, l.id));
    await autoMatch("0", "0", 5);
    expect((await status(l.id)).matchedEntryIds).toEqual([real.id]);
  });
});

describe("mileage in a locked month", () => {
  it("a trip dated in a locked month is refused; an open month is saved", async () => {
    const { addMileageAction } = await import("@/app/admin/(app)/bookkeeping/actions");
    await db.insert(schema.bookLocks).values({ month: "2026-01" } as never);
    expect(await call(addMileageAction, { miles: "12", tripDate: "2026-01-15" })).toContain("2026-01 is locked. Date the trip in an open month.");
    expect(await call(addMileageAction, { miles: "12", tripDate: "2026-02-15" })).toContain("Trip saved (12 miles).");
  });
});

describe("equipment in a locked month", () => {
  it("a purchase dated in a locked month is refused; an open month is saved", async () => {
    const { addEquipmentAction } = await import("@/app/admin/(app)/bookkeeping/actions");
    await db.insert(schema.bookLocks).values({ month: "2025-11" } as never);
    expect(await call(addEquipmentAction, { name: "Slide", purchaseDate: "2025-11-20", cost: "500", qty: "1", lifeYears: "5" })).toContain("2025-11 is locked. Use a purchase date in an open month.");
    expect(await call(addEquipmentAction, { name: "Slide", purchaseDate: "2025-12-20", cost: "500", qty: "1", lifeYears: "5" })).toContain("Slide added to equipment.");
  });
});

describe("correcting an entry matched to a statement line", () => {
  it("puts the line back with the lines waiting for a match; other lines stay matched", async () => {
    const { matchLineAction } = await import("@/app/admin/(app)/bookkeeping/actions");
    const { reverseEntry } = await import("@/lib/books");
    const a = await addEntry({ entryDate: "2027-07-01", kind: "expense", category: "Fuel", amountCents: 3_100, method: "card" } as never, null);
    const b = await addEntry({ entryDate: "2027-07-01", kind: "expense", category: "Fuel", amountCents: 3_200, method: "card" } as never, null);
    const la = await line("Corrected later");
    const lb = await line("Stays matched");
    await call(matchLineAction, { id: String(la.id), entryIds: String(a.id) });
    await call(matchLineAction, { id: String(lb.id), entryIds: String(b.id) });
    await reverseEntry(a.id, "Wrong amount", null, "2027-07-02");
    expect(await status(la.id)).toMatchObject({ status: "unmatched", matchedEntryIds: [] });
    expect((await status(la.id)).matchNote).toContain(`entry number ${a.id} was corrected`);
    expect(await status(lb.id)).toMatchObject({ status: "matched", matchedEntryIds: [b.id] });
  });
});

describe("voiding an invoice with payments on it", () => {
  async function inv(name: string) {
    const { createDoc, issueDoc } = await import("@/lib/invoices");
    const d = await createDoc({ kind: "invoice", customerName: name, issueDate: "2027-08-01", lines: [{ description: "Bounce house", qty: 1, unitCents: 10_000 }], taxCents: 0 } as never, null);
    await issueDoc(d.id, null);
    return d.id;
  }
  it("is refused while money is paid on it; once refunded in full, or with none paid, it is voided", async () => {
    const { voidInvoiceAction } = await import("@/app/admin/(app)/bookkeeping/actions");
    const paid = await inv("Void Paid");
    await addEntry({ entryDate: "2027-08-02", kind: "income", category: "Invoices", amountCents: 4_000, method: "cash", invoiceId: paid } as never, null);
    expect(await call(voidInvoiceAction, { id: String(paid), reason: "Typo" })).toContain("This invoice has payments on it ($40).");
    await addEntry({ entryDate: "2027-08-03", kind: "refund", category: "Invoices", amountCents: 4_000, method: "cash", invoiceId: paid } as never, null);
    expect(await call(voidInvoiceAction, { id: String(paid), reason: "Typo" })).toContain(`Invoice number ${paid} voided`);
    const unpaid = await inv("Void Unpaid");
    expect(await call(voidInvoiceAction, { id: String(unpaid), reason: "Typo" })).toContain(`Invoice number ${unpaid} voided`);
  });
});

describe("paying a bill", () => {
  it("more than is still owed is refused; the rest, then nothing more", async () => {
    const { addBillAction, payBillAction } = await import("@/app/admin/(app)/bookkeeping/actions");
    const id = Number((await call(addBillAction, { vendor: "Over Vendor", billDate: "2027-11-01", dueDate: "2027-11-10", amount: "100" })).match(/Bill number (\d+)/)![1]);
    expect(await call(payBillAction, { billId: String(id), amount: "1000", date: "2027-11-02", method: "cash" })).toContain("That is more than the $100 still owed on this bill.");
    expect(await call(payBillAction, { billId: String(id), amount: "60", date: "2027-11-02", method: "cash" })).toContain(`recorded on bill number ${id}`);
    expect(await call(payBillAction, { billId: String(id), amount: "50", date: "2027-11-03", method: "cash" })).toContain("That is more than the $40 still owed on this bill.");
    expect(await call(payBillAction, { billId: String(id), amount: "40", date: "2027-11-03", method: "cash" })).toContain(`recorded on bill number ${id}`);
    expect(await call(payBillAction, { billId: String(id), amount: "1", date: "2027-11-04", method: "cash" })).toContain("This bill is already paid in full.");
  });
});
