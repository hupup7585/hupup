import { describe, expect, it, vi } from "vitest";

/* Books deep check B-14 (Dec 3, 2026): the Books files (receipts, certificates) as one zip with an index; the weekly
   backup email carries it only with "Back Up the Books Files" on (Off to start): attached up to 8 MB, else a saved
   copy in R2 and a link, else (no R2) the download link. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import { db, schema } from "@/lib/db";
import { orderNumber } from "@/lib/order-number";
import { makeZip, readZip } from "@/lib/zip";
import { BOOKS_FILES_ATTACH_MAX, BOOKS_FILES_R2_KEY, booksFilesForBackupEmail, buildBooksFilesZip } from "@/lib/books-files-backup";
import { saveSetting } from "@/lib/settings";

const now = new Date("2027-01-10T15:00:00Z");

describe("the Books files zip", () => {
  it("a zip round-trips byte for byte, UTF-8 names too", () => {
    const z = makeZip([{ name: "a.txt", data: Buffer.from("hello") }, { name: "files/2-קבלה.pdf", data: Buffer.from([0, 1, 2, 255]) }]);
    expect(readZip(z)).toEqual([{ name: "a.txt", data: Buffer.from("hello") }, { name: "files/2-קבלה.pdf", data: Buffer.from([0, 1, 2, 255]) }]);
    expect(z.readUInt32LE(z.length - 22)).toBe(0x06054b50);
  });

  it("every file with an index saying what it is attached to", async () => {
    const [f1] = await db.insert(schema.bookFiles).values({ name: "gas receipt.pdf", contentType: "application/pdf", sizeBytes: 4, data: Buffer.from("PDF1") }).returning();
    const [f2] = await db.insert(schema.bookFiles).values({ name: "st119/cert.jpg", contentType: "image/jpeg", sizeBytes: 3, data: Buffer.from("JPG") }).returning();
    const [o] = await db.insert(schema.orders).values({ status: "CONFIRMED", channel: "POS", eventDate: "2027-01-05", pickupDate: "2027-01-05", subtotalCents: 100, taxCents: 0, totalCents: 100, taxExempt: true, exemptFileId: f2.id }).returning();
    const b = await buildBooksFilesZip(now);
    expect(b.count).toBe(2);
    expect(b.fileName).toBe("hupup-books-files-2027-01-10.zip");
    const files = readZip(b.zip);
    expect(files.map((f) => f.name)).toEqual(["index.csv", `files/${f1.id}-gas receipt.pdf`, `files/${f2.id}-st119_cert.jpg`]);
    expect(files[1].data.toString()).toBe("PDF1");
    const index = files[0].data.toString();
    expect(index).toContain(`"Order ${orderNumber(o.id)} (tax exempt)"`); // the order number staff see, not the id
    expect(orderNumber(o.id)).not.toBe(String(o.id));
    expect(index).toContain('"Nothing (not attached)"');
  });

  it("Off (today): nothing in the backup email; Weekly: attached when small", async () => {
    expect(await booksFilesForBackupEmail(now, "https://x")).toBeNull();
    await saveSetting("booksFilesBackup", "weekly");
    const r = await booksFilesForBackupEmail(now, "https://x");
    expect(r?.attachment?.filename).toBe("hupup-books-files-2027-01-10.zip");
    expect(readZip(Buffer.from(r!.attachment!.content, "base64")).length).toBe(3);
    expect(r?.text).toContain("2, in the attached zip");
  });

  it("too big: a saved copy in R2 when there is room, else the download link", async () => {
    await db.insert(schema.bookFiles).values({ name: "big.pdf", contentType: "application/pdf", sizeBytes: BOOKS_FILES_ATTACH_MAX, data: Buffer.alloc(BOOKS_FILES_ATTACH_MAX, 1) });
    const put = vi.fn(async () => undefined);
    const saved = await booksFilesForBackupEmail(now, "https://x", { r2Ready: () => true, r2Used: async () => 0, r2Put: put });
    expect(put).toHaveBeenCalledWith(BOOKS_FILES_R2_KEY, expect.any(Buffer), "application/zip");
    expect(saved).toMatchObject({ attachment: null });
    expect(saved?.text).toContain("https://x/api/admin/books/files-backup?saved=1");
    const noR2 = await booksFilesForBackupEmail(now, "https://x", { r2Ready: () => false, r2Put: put });
    expect(noR2?.text).toContain("Download them here:\nhttps://x/api/admin/books/files-backup");
    expect(put).toHaveBeenCalledTimes(1);
    const full = await booksFilesForBackupEmail(now, "https://x", { r2Ready: () => true, r2Used: async () => 8 * 1024 ** 3, r2Put: put });
    expect(full?.text).not.toContain("saved=1");
    expect(put).toHaveBeenCalledTimes(1);
  });
});

describe("Books audit Dec 4: invoices in the backup index", () => {
  it("named by their own number; a draft says it has none yet", async () => {
    const [f3] = await db.insert(schema.bookFiles).values({ name: "cert2.pdf", contentType: "application/pdf", sizeBytes: 1, data: Buffer.from("C") }).returning();
    const [f4] = await db.insert(schema.bookFiles).values({ name: "cert3.pdf", contentType: "application/pdf", sizeBytes: 1, data: Buffer.from("D") }).returning();
    await db.insert(schema.bookInvoices).values({ customerName: "A", issueDate: "2027-01-01", dueDate: "2027-01-01", amountCents: 1, number: "INV-7001", status: "open", exemptFileId: f3.id } as never);
    await db.insert(schema.bookInvoices).values({ customerName: "B", issueDate: "2027-01-01", dueDate: "2027-01-01", amountCents: 1, status: "draft", exemptFileId: f4.id } as never);
    const index2 = readZip((await buildBooksFilesZip(now)).zip)[0].data.toString();
    expect(index2).toContain("Invoice INV-7001 (tax exempt)");
    expect(index2).toContain("Invoice draft (no number yet) (tax exempt)");
  });
});
