import { describe, expect, it, vi } from "vitest";

/* Q14 (built behind a Books Options choice; today stays): the Owner removes an old Books file after review. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import { readFileSync } from "node:fs";
import { db, schema } from "@/lib/db";
import { saveSetting } from "@/lib/settings";
import { removeOldFile } from "@/lib/books-retention";

const today = "2026-12-03";
const go = (fileId: number, typed = "remove", role = "owner") => removeOldFile({ fileId, typed, today, userId: null, role });

describe("Q14: remove old Books files after review", () => {
  it("off (today) refused; on: Owner only, typed remove (any case), only files past the years kept; content cleared, record and fingerprint kept", async () => {
    const [old] = await db.insert(schema.bookFiles).values({ name: "receipt-2018.pdf", contentType: "application/pdf", sizeBytes: 4, data: Buffer.from("%PDF"), createdAt: new Date("2018-05-01T12:00:00Z") }).returning();
    const [fresh] = await db.insert(schema.bookFiles).values({ name: "receipt-2025.pdf", contentType: "application/pdf", sizeBytes: 4, data: Buffer.from("%PDF"), createdAt: new Date("2025-05-01T12:00:00Z") }).returning();
    await saveSetting("booksRetentionYears", "7");
    await expect(go(old.id)).rejects.toThrow(/kept for good/);
    await saveSetting("booksRetentionRemove", "afterReview");
    await expect(go(old.id, "remove", "secretary")).rejects.toThrow(/Only the Owner/);
    await expect(go(old.id, "delete")).rejects.toThrow(/Type the word remove/);
    await expect(go(fresh.id)).rejects.toThrow(/older than the years kept/);
    await go(old.id);
    const rows = await db.select().from(schema.bookFiles);
    expect(rows).toHaveLength(2);
    expect(rows.find((r) => r.id === old.id)).toMatchObject({ name: "receipt-2018.pdf", sizeBytes: 0 });
    expect(rows.find((r) => r.id === old.id)!.data.length).toBe(0);
    expect(rows.find((r) => r.id === fresh.id)!.sizeBytes).toBe(4);
    const log = (await db.select().from(schema.auditLog)).find((a) => a.action === "books.file_removed_after_review")!;
    expect((log.after as { before: { sha256: string } }).before.sha256).toMatch(/^[0-9a-f]{64}$/);
    await expect(go(old.id)).rejects.toThrow(/already removed/);
  });

  it("no scheduled job calls it; the file link says it was removed", () => {
    expect(readFileSync("src/app/api/cron/release-holds/route.ts", "utf8")).not.toContain("removeOldFile");
    expect(readFileSync("src/app/admin/(app)/bookkeeping/files/[id]/route.ts", "utf8")).toContain("status: 410");
  });
});

describe("Books audit Dec 4: an old file still needed inside the years kept is never removed", () => {
  it("an old exempt certificate reused on a new booking is listed as still needed and refused", async () => {
    const { filesPastRetention } = await import("@/lib/books-retention");
    const { orderNumber } = await import("@/lib/order-number");
    const [cert] = await db.insert(schema.bookFiles).values({ name: "st119-2017.pdf", contentType: "application/pdf", sizeBytes: 4, data: Buffer.from("%PDF"), createdAt: new Date("2017-03-01T12:00:00Z") }).returning();
    const [o] = await db.insert(schema.orders).values({ status: "CONFIRMED", channel: "PHONE", eventDate: "2026-12-20", pickupDate: "2026-12-21", subtotalCents: 100, totalCents: 100, taxExempt: true, exemptFileId: cert.id } as never).returning();
    await saveSetting("booksRetentionYears", "7");
    await saveSetting("booksRetentionRemove", "afterReview");
    const row = (await filesPastRetention(today))!.rows.find((r) => r.id === cert.id)!;
    expect(row.stillNeeded).toBe(`Order ${orderNumber(o.id)}`);
    await expect(go(cert.id)).rejects.toThrow(/still needed by Order/);
    expect((await db.select().from(schema.bookFiles)).find((r) => r.id === cert.id)!.sizeBytes).toBe(4);
  });
});

