import { readFileSync } from "node:fs";
import { beforeAll, describe, expect, it, vi } from "vitest";

/* New plan CR-A-315 (approved Dec 3, 2026), migration 0171: a Note for the Customer, apart from the staff-only order
   notes, behind customerNoteOn (Off). Staff notes never reach a customer page, invoice or message. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("next/navigation", () => ({ redirect: (u: string) => { throw new Error(`REDIRECT ${u}`); }, notFound: () => { throw new Error("NOT FOUND"); } }));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));
vi.mock("@/lib/auth", async (orig) => ({ ...(await orig<typeof import("@/lib/auth")>()), requireStaff: async () => ({ userId: null, role: "owner" }) }));

import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { saveSetting, SETTING_DEFAULTS } from "@/lib/settings";
import { checkCustomerNote, customerNotesFor } from "@/lib/customer-note";
import { saveCustomerNoteAction } from "@/app/admin/(app)/orders/[id]/customer-note-actions";

let order = 0;
const form = (note: string) => {
  const f = new FormData();
  f.set("orderId", String(order));
  f.set("customerNote", note);
  return f;
};
const run = async (fn: () => Promise<unknown>) => {
  try {
    await fn();
    return "";
  } catch (e) {
    return decodeURIComponent(String((e as Error).message));
  }
};

beforeAll(async () => {
  order = (await db.insert(schema.orders).values({ status: "CONFIRMED", channel: "PHONE", eventDate: "2027-06-01", pickupDate: "2027-06-02", subtotalCents: 1, totalCents: 1, notes: "STAFF ONLY gate code 1234" } as never).returning())[0].id;
});

describe("CR-A-315 note for the customer", () => {
  it("Off by default; checks length, plain words and card numbers", () => {
    expect((SETTING_DEFAULTS as Record<string, unknown>).customerNoteOn).toBe(false);
    expect(checkCustomerNote("  Please   leave the gate open. ")).toBe("Please leave the gate open.");
    expect(checkCustomerNote("")).toBe("");
    expect(() => checkCustomerNote("x".repeat(301))).toThrow(/300/);
    expect(() => checkCustomerNote("<b>hi</b>")).toThrow(/Plain words/);
    expect(() => checkCustomerNote("card 4111 1111 1111 1111")).toThrow(/card numbers/);
  });
  it("refused while Off; saves and logs while On; staff notes are never in the customer list", async () => {
    expect(await run(() => saveCustomerNoteAction(form("Hi")))).toMatch(/turned off in Settings/);
    await saveSetting("customerNoteOn" as never, true as never, null);
    expect(await run(() => saveCustomerNoteAction(form("We will call 30 minutes before.")))).toMatch(/Note for the customer saved/);
    expect(await run(() => saveCustomerNoteAction(form("We will call 30 minutes before.")))).toMatch(/No changes/);
    const [o] = await db.select().from(schema.orders).where(eq(schema.orders.id, order));
    expect(o.customerNote).toBe("We will call 30 minutes before.");
    expect(o.notes).toBe("STAFF ONLY gate code 1234");
    const log = await db.select().from(schema.auditLog).where(eq(schema.auditLog.action, "order.customer_note"));
    expect(log).toHaveLength(1);
    expect(customerNotesFor({ customerNoteOn: true }, [o])).toEqual(["We will call 30 minutes before."]);
    expect(customerNotesFor({ customerNoteOn: false }, [o])).toEqual([]);
    expect(JSON.stringify(customerNotesFor({ customerNoteOn: true }, [o]))).not.toContain("STAFF ONLY");
  });
  it("customer pages, invoices and payment prefill never read the staff order notes", () => {
    const files = ["src/app/pay/[orderId]/page.tsx", "src/lib/pay-breakdown.ts", "src/lib/pay-prefill.ts", "src/app/paid/page.tsx"];
    for (const f of files) {
      let s = "";
      try {
        s = readFileSync(f, "utf8");
      } catch {
        continue;
      }
      expect(s, f).not.toMatch(/order\.notes\b|\bo\.notes\b/);
    }
    // invoices.ts: notes there are the invoice's own notes typed for the customer, never orders.notes
    expect(readFileSync("src/lib/invoices.ts", "utf8")).not.toMatch(/schema\.orders\.notes|order\.notes\b/);
  });
});
