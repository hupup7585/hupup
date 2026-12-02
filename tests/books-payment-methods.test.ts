import { describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";

/* Item 59 follow-up (Payments, Dec 2, 2026): Bookkeeping follows General settings > Payment Methods. The Owner's own
   methods (on, shown in Bookkeeping) are offered in Add entry and on an invoice's payment, booked as "other" with
   their name; an invoice made from a booking follows "Record a payment" on the order page. Nothing set = as before. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/books", async (orig) => ({ ...(await orig<typeof import("@/lib/books")>()), requireBooks: async () => ({ userId: null, role: "owner" }) }));
vi.mock("@/lib/notify", () => ({ sendSms: async () => ({ sent: true }), sendMessage: async () => ({ sent: true }), sendOrderText: async () => ({ texted: true }), sendEmail: async () => ({ sent: true }) }));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));
vi.mock("next/navigation", () => ({ redirect: (u: string) => { throw Object.assign(new Error("NEXT_REDIRECT"), { url: u }); } }));

import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { METHODS, bookMethod, ownBookMethods, paidByNote } from "@/lib/books";
import { BUILT_IN, parseMethods, type PayMethod } from "@/lib/payment-methods";

const today = parseMethods("");
const withOwn = (extra: Partial<PayMethod>[] = [], changes: Record<string, Partial<PayMethod>> = {}): PayMethod[] => [
  ...BUILT_IN.map((m) => ({ ...m, shows: [...m.shows], ...(changes[m.key] ?? {}) })),
  ...extra.map((e) => ({ key: "mvenmo", name: "Venmo", on: true, builtIn: false, shows: ["bookkeeping" as const], instructions: "", ...e })),
];

describe("nothing set in Admin: exactly as before", () => {
  it("no extra options", () => {
    expect(ownBookMethods(today)).toEqual([]);
  });
  it("every books method is booked as itself", () => {
    for (const m of METHODS) expect(bookMethod(m, today)).toEqual({ method: m, name: null });
    expect(bookMethod("", today)).toEqual({ method: "", name: null });
  });
  it("an invoice made from a booking: the five record methods as themselves, card, Stripe and bank as other", () => {
    for (const m of ["cash", "check", "zelle", "sola", "other"]) expect(bookMethod(m, today, true)).toEqual({ method: m, name: null });
    for (const m of ["card", "stripe", "bank"]) expect(bookMethod(m, today, true)).toEqual({ method: "other", name: null });
  });
  it("a method not on any list is refused", () => {
    expect(bookMethod("bitcoin", today)).toBeNull();
    expect(bookMethod("mnothere", today)).toBeNull();
  });
});

describe("the Owner's own methods", () => {
  it("one that is on and shown in Bookkeeping is offered and booked as other with its name", () => {
    const list = withOwn([{}]);
    expect(ownBookMethods(list)).toEqual([{ value: "mvenmo", label: "Venmo" }]);
    expect(bookMethod("mvenmo", list)).toEqual({ method: "other", name: "Venmo" });
    expect(bookMethod("mvenmo", list, true)).toEqual({ method: "other", name: "Venmo" });
    expect(paidByNote(null, "Venmo")).toBe("Paid by Venmo.");
    expect(paidByNote("Deposit", "Venmo")).toBe("Deposit Paid by Venmo.");
    expect(paidByNote("Deposit", null)).toBe("Deposit");
  });
  it("one turned off, or not shown in Bookkeeping, is neither offered nor booked", () => {
    for (const list of [withOwn([{ on: false }]), withOwn([{ shows: ["phone"] }])]) {
      expect(ownBookMethods(list)).toEqual([]);
      expect(bookMethod("mvenmo", list)).toBeNull();
    }
  });
  it("a record method turned off is refused on an invoice made from a booking (as on the order page)", () => {
    const list = withOwn([], { zelle: { on: false } });
    expect(bookMethod("zelle", list, true)).toBeNull();
    expect(bookMethod("cash", list, true)).toEqual({ method: "cash", name: null });
    // the books' own entries (expenses too) still take it
    expect(bookMethod("zelle", list)).toEqual({ method: "zelle", name: null });
  });
});

describe("in the app", () => {
  const form = (o: Record<string, string>) => {
    const f = new FormData();
    for (const [k, v] of Object.entries(o)) f.set(k, v);
    return f;
  };
  async function invoice(name: string) {
    const { createDoc, issueDoc } = await import("@/lib/invoices");
    const d = await createDoc({ kind: "invoice", customerName: name, issueDate: "2027-03-01", lines: [{ description: "Bounce house", qty: 1, unitCents: 10000 }], taxCents: 0 } as never, null);
    await issueDoc(d.id, null);
    return d.id;
  }
  const pay = async (id: number, method: string) => {
    const { payInvoiceAction } = await import("@/app/admin/(app)/bookkeeping/actions");
    return (await payInvoiceAction(form({ invoiceId: String(id), amount: "100.00", date: "2027-03-05", method, checkNo: "1201" })).catch((e: { url?: string }) => e.url)) as string;
  };
  const entries = (invoiceId: number) => db.select().from(schema.bookEntries).where(eq(schema.bookEntries.invoiceId, invoiceId));

  it("nothing set: an invoice paid by check is booked as before", async () => {
    const id = await invoice("PM Check");
    await pay(id, "check");
    const [e] = await entries(id);
    expect(e.method).toBe("check");
    expect(e.notes ?? "").not.toContain("Paid by");
  });
  it("an unknown method is refused and nothing is booked", async () => {
    const id = await invoice("PM Unknown");
    const url = await pay(id, "mvenmo");
    expect(decodeURIComponent(url)).toContain("Choose how it was paid from the list.");
    expect(await entries(id)).toHaveLength(0);
  });
  it("the Owner's own method: booked as other, with its name in the note", async () => {
    const { saveSetting } = await import("@/lib/settings");
    await saveSetting("paymentMethodList", JSON.stringify(withOwn([{}])));
    const id = await invoice("PM Venmo");
    await pay(id, "mvenmo");
    const [e] = await entries(id);
    expect(e.method).toBe("other");
    expect(e.notes).toBe("Paid by Venmo.");
    await saveSetting("paymentMethodList", "");
  });

  it("a booking invoice's quick payment form hides a record method turned off (none set = none hidden)", async () => {
    const { recordMethodsOff } = await import("@/app/admin/(app)/bookkeeping/ui");
    const { saveSetting } = await import("@/lib/settings");
    expect(await recordMethodsOff()).toEqual([]);
    await saveSetting("paymentMethodList", JSON.stringify(withOwn([], { zelle: { on: false } })));
    expect(await recordMethodsOff()).toEqual(["zelle"]);
    await saveSetting("paymentMethodList", "");
    const page = readFileSync("src/app/admin/(app)/bookkeeping/page.tsx", "utf8");
    expect(page).toContain("!(d.orderId && recordOff.includes(v))");
  });

  it("Add entry and the invoice payment offer the Owner's own methods; bills and expenses keep their list", () => {
    const ui = readFileSync("src/app/admin/(app)/bookkeeping/ui.tsx", "utf8");
    expect(ui).toMatch(/export async function MethodSelect[\s\S]*ownMethodOptions\(\)[\s\S]*data-own-method/);
    const page = readFileSync("src/app/admin/(app)/bookkeeping/page.tsx", "utf8");
    const invoices = page.slice(page.indexOf("async function Invoices"), page.indexOf("async function Expenses"));
    expect(invoices).toContain("ownMethodOptions()");
    expect(invoices).toContain("data-own-method");
    const actions = readFileSync("src/app/admin/(app)/bookkeeping/actions.ts", "utf8");
    const payInv = actions.slice(actions.indexOf("export async function payInvoiceAction"), actions.indexOf("export async function payBillAction"));
    expect(payInv).toContain('chosenMethod(f, "check", true)');
    expect(payInv).toContain('chosenMethod(f, "check")');
    expect(payInv).not.toContain('["cash", "check", "sola", "other", "zelle"]');
  });
});
