import { describe, expect, it, vi } from "vitest";

/* Books Spec P5-30 (Dec 3, 2026): the full Books export with a data dictionary; off to start; Owner only; logged. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
const me = { userId: null as number | null, role: "owner", name: "Owner", phone: "" };
vi.mock("@/lib/auth", async (orig) => ({ ...(await orig<typeof import("@/lib/auth")>()), currentStaff: async () => me }));

import { db, schema } from "@/lib/db";
import { saveSetting } from "@/lib/settings";
import { buildDisasterExport, disasterExportOn } from "@/lib/books-disaster-export";
import { GET } from "@/app/api/admin/books/disaster-export/route";

describe("Books Spec P5-30: full Books export", () => {
  it("off to start: 404; not the Owner: 403", async () => {
    expect(await disasterExportOn()).toBe(false);
    expect((await GET(new Request("http://x/api/admin/books/disaster-export"))).status).toBe(404);
    me.role = "manager";
    expect((await GET(new Request("http://x/api/admin/books/disaster-export"))).status).toBe(403);
    me.role = "owner";
  });
  it("every Books table as CSV, a data dictionary and a file list; no file contents", async () => {
    await db.insert(schema.bookEntries).values({ entryDate: "2026-11-02", kind: "income", amountCents: 1234, party: 'Say "hi", ok' } as never);
    const p = await buildDisasterExport(new Date("2026-12-03T12:00:00Z"));
    expect(p.tables).toEqual(expect.arrayContaining(["book_entries", "book_bills", "gl_accounts", "journal_entries", "journal_lines", "paid_services", "refund_requests"]));
    const text = p.zip.toString("latin1");
    expect(text).toContain("00 Data Dictionary.txt");
    expect(text).toContain("00 File List.txt");
    expect(text).toContain("book_entries.csv");
    expect(p.fileName).toBe("hupup-books-full-export-2026-12-03.zip");
  });
  it("on: the Owner downloads it and it is logged", async () => {
    await saveSetting("booksDisasterExport", "on");
    const r = await GET(new Request("http://x/api/admin/books/disaster-export"));
    expect(r.status).toBe(200);
    expect(r.headers.get("Content-Type")).toBe("application/zip");
    const log = (await db.select().from(schema.auditLog)).filter((a) => a.action === "books.export" && a.entityId === "disaster-export");
    expect(log).toHaveLength(1);
  });
});
