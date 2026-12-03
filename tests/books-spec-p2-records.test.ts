import { describe, expect, it, vi } from "vitest";

/* Books Spec P2-22, P2-45, P2-57 to P2-60 (Dec 3, 2026): Books Records; off to start; never pays, renews or deletes. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));
vi.mock("next/navigation", () => ({ redirect: (u: string) => { throw new Error(`REDIRECT ${decodeURIComponent(u)}`); } }));
const me = { userId: null as number | null, role: "owner", name: "Owner", phone: "" };
vi.mock("@/lib/auth", async (orig) => ({ ...(await orig<typeof import("@/lib/auth")>()), currentStaff: async () => me, requireOwner: async () => me, requireStaff: async () => me }));

import { db, schema } from "@/lib/db";
import { saveSetting } from "@/lib/settings";
import { addRecord, decideRecord, recordReminders, recordsOn } from "@/lib/books-records";

describe("Books Spec P2 records", () => {
  it("off to start: no reminders, the action refuses", async () => {
    expect(await recordsOn()).toBe(false);
    expect(await recordReminders("2026-12-03", "2026-12-17")).toEqual([]);
    const { addRecordAction } = await import("@/app/admin/(app)/bookkeeping/actions");
    const f = new FormData();
    f.set("kind", "insurance");
    f.set("title", "Liability");
    await expect(addRecordAction(f)).rejects.toThrow(/Turn on Books Records/);
  });
  it("insurance and permits: a reminder 30 days before the end; nothing renews", async () => {
    await saveSetting("booksRecords", "on");
    await expect(addRecord({ kind: "nope", title: "x", details: {}, userId: null })).rejects.toThrow(/kind/);
    await expect(addRecord({ kind: "insurance", title: "Liability", details: {}, startsOn: "2026-12-31", endsOn: "2026-01-01", userId: null })).rejects.toThrow(/end date/);
    await addRecord({ kind: "insurance", title: "Liability policy", details: { company: "Example Insurance", number: "P-1", junk: "dropped" }, startsOn: "2026-01-10", endsOn: "2027-01-10", userId: null });
    await addRecord({ kind: "permit", title: "Van registration", details: { type: "Vehicle registration" }, endsOn: "2027-06-01", userId: null });
    const rem = await recordReminders("2026-12-03", "2026-12-17");
    expect(rem.map((r) => r.label)).toEqual(["Insurance Policy ends 2027-01-10: Liability policy (renew it yourself; nothing renews here)"]);
    expect(rem[0].due).toBe("2026-12-11");
    const [r] = await db.select().from(schema.bookRecords);
    expect(r.details).toEqual({ company: "Example Insurance", number: "P-1" });
    const { reminders } = await import("@/lib/books");
    expect((await reminders(14, "2026-12-03")).some((x) => x.kind === "record")).toBe(true);
  });
  it("reimbursement: amount needed; only the Owner decides, once; approval pays nothing", async () => {
    await expect(addRecord({ kind: "reimbursement", title: "Gas", details: { who: "Driver" }, userId: 5 })).rejects.toThrow(/amount/);
    const r = await addRecord({ kind: "reimbursement", title: "Gas for delivery", details: { who: "Driver", what: "Fuel" }, amountCents: 4500, userId: 5 });
    expect(r.status).toBe("requested");
    await expect(decideRecord(r.id, "approved", { role: "manager", userId: 5 })).rejects.toThrow(/Only the Owner/);
    await expect(decideRecord(r.id, "closed", { role: "owner", userId: null })).rejects.toThrow(/approved or declined/);
    const d = await decideRecord(r.id, "approved", { role: "owner", userId: null });
    expect(d.status).toBe("approved");
    await expect(decideRecord(r.id, "declined", { role: "owner", userId: null })).rejects.toThrow(/already decided/);
    expect(await db.select().from(schema.bookEntries)).toEqual([]);
  });
  it("collection note with a follow-up; records close, never delete; card numbers refused", async () => {
    const c = await addRecord({ kind: "collection", title: "School balance", details: { how: "Phone", said: "Pays Friday", promised: "2026-12-05" }, followUpOn: "2026-12-08", userId: null });
    expect((await recordReminders("2026-12-03", "2026-12-17")).map((x) => x.label)).toContain("Follow up: School balance");
    await decideRecord(c.id, "closed", { role: "manager", userId: 2 }, "Paid");
    await expect(decideRecord(c.id, "closed", { role: "owner", userId: null })).rejects.toThrow(/already closed/);
    expect((await recordReminders("2026-12-03", "2026-12-17")).map((x) => x.label)).not.toContain("Follow up: School balance");
    await expect(addRecord({ kind: "collection", title: "Card 4111 1111 1111 1111", details: {}, userId: null })).rejects.toThrow();
    const { readFileSync } = await import("node:fs");
    expect(readFileSync("src/lib/books-records.ts", "utf8")).not.toMatch(/\.delete\(/);
  });
  it("vendors and purchase orders (P2-36, P2-43); tax ID numbers are never stored", async () => {
    const v = await addRecord({ kind: "vendor", title: "Fuel Co", details: { terms: "Net 30", account: "Fuel", w9: "2026-01-05", is1099: "No" }, userId: null });
    expect(v.details).toEqual({ terms: "Net 30", account: "Fuel", w9: "2026-01-05", is1099: "No" });
    await expect(addRecord({ kind: "vendor", title: "X", details: { is1099: "maybe" }, userId: null })).rejects.toThrow(/Yes or No/);
    await expect(addRecord({ kind: "vendor", title: "X", details: { w9: "Jan 5" }, userId: null })).rejects.toThrow(/W-9/);
    await expect(addRecord({ kind: "vendor", title: "X", details: { terms: "EIN 12-3456789" }, userId: null })).rejects.toThrow(/Tax ID/);
    await expect(addRecord({ kind: "vendor", title: "SSN 123-45-6789", details: {}, userId: null })).rejects.toThrow(/Tax ID/);
    const po = await addRecord({ kind: "purchase_order", title: "Spring stakes", details: { vendorName: "Hardware Store", items: "200 stakes", number: "PO-7" }, amountCents: 30000, userId: null });
    expect(po.status).toBe("open");
    await decideRecord(po.id, "closed", { role: "manager", userId: 2 }, "Received, bill entered");
    expect((await db.select().from(schema.bookBills)).length).toBe(0); // no bill by itself
  });
});

/* O26 audit sweep follow-up (Dec 3, 2026): addRecordAction and decideRecordAction change the books through a helper that writes the Activity log
   (bookAudit, with who and what; before and after where something is changed). The sweep reads only the action's own
   text, so this proves the record is written. */
describe("every change above is in the Activity log", () => {
  it("has the audit rows", async () => {
    const acts = (await db.select().from(schema.auditLog)).map((a) => a.action);
    for (const a of ["books.record_added", "books.record_approved"]) expect(acts).toContain(a);
  });
});
