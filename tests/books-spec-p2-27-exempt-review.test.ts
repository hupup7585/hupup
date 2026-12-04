import { describe, expect, it, vi } from "vitest";

/* Books Spec P2-27 (Dec 3, 2026): tax exempt bookings soon with a missing or old certificate; off to start. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import { db, schema } from "@/lib/db";
import { orderNumber } from "@/lib/order-number";
import { saveSetting } from "@/lib/settings";
import { exemptReminders, parseYears } from "@/lib/books-exempt-review";
import { reminders } from "@/lib/books";
import { BOOKS_OPTIONS } from "@/lib/books-options";

const file = async (at: string) => (await db.insert(schema.bookFiles).values({ name: "st119.pdf", contentType: "application/pdf", sizeBytes: 1, data: Buffer.from("x"), createdAt: new Date(at) }).returning())[0].id;
const order = async (eventDate: string, fileId: number | null, status = "CONFIRMED") =>
  (await db.insert(schema.orders).values({ status: status as never, channel: "PHONE", eventDate, pickupDate: eventDate, subtotalCents: 10000, totalCents: 10000, paidCents: 0, taxExempt: true, exemptFileId: fileId }).returning())[0].id;

describe("Books Spec P2-27: exempt certificate check", () => {
  it("parses only 1 to 10 years", () => {
    expect(parseYears("")).toBeNull();
    expect(parseYears("0")).toBeNull();
    expect(parseYears("11")).toBeNull();
    expect(parseYears("2.5")).toBeNull();
    expect(parseYears(" 3 ")).toBe(3);
    const check = BOOKS_OPTIONS.find((o) => o.key === "booksExemptReview")!.text!.check;
    expect(check("")).toBeNull();
    expect(check("3")).toBeNull();
    expect(check("12")).not.toBeNull();
  });

  it("off to start: no reminders", async () => {
    await order("2026-12-10", null);
    expect(await exemptReminders("2026-12-03")).toEqual([]);
  });

  it("on: missing and old certificates for bookings in the next 30 days; new, far, past and cancelled ones are not", async () => {
    await saveSetting("booksExemptReview", "3");
    const old = await order("2026-12-12", await file("2022-06-01T12:00:00Z"));
    await order("2026-12-14", await file("2025-06-01T12:00:00Z"));
    await order("2027-02-01", null);
    await order("2026-11-20", null);
    await order("2026-12-15", null, "CANCELLED");
    const r = await exemptReminders("2026-12-03");
    expect(r.map((x) => x.due)).toEqual(["2026-12-10", "2026-12-12"]);
    expect(r[0].label).toContain("no certificate on file");
    expect(r[1].label).toBe(`Order ${orderNumber(old)}: exempt certificate on file since 2022-06-01, over 3 years old; check it is still good`);
    expect((await reminders(30, "2026-12-03")).filter((x) => x.label.includes("exempt")).length).toBe(2);
  });

  it("Books audit Dec 4: the certificate date is the New York day (a file added at 9 PM shows that day, not the next)", async () => {
    await saveSetting("booksExemptReview", "3");
    const id = await order("2026-12-20", await file("2022-08-02T01:00:00Z")); // Aug 1, 2022, 9 PM in New York
    const r = await exemptReminders("2026-12-03");
    expect(r.find((x) => x.label.startsWith(`Order ${orderNumber(id)}:`))!.label).toContain("on file since 2022-08-01,");
  });
  it("look-ahead days set in Books Options (empty = 30)", async () => {
    await saveSetting("booksExemptRemindDays", "70");
    expect((await exemptReminders("2026-12-03")).map((x) => x.due)).toContain("2027-02-01");
    await saveSetting("booksExemptRemindDays", "");
    expect((await exemptReminders("2026-12-03")).map((x) => x.due)).not.toContain("2027-02-01");
    const check = BOOKS_OPTIONS.find((o) => o.key === "booksExemptRemindDays")!.text!.check;
    expect([check(""), check("30"), check("0"), check("121"), check("1.5")].map((x) => x === null)).toEqual([true, true, false, false, false]);
  });
});
