import { describe, expect, it, vi } from "vitest";

/* Deep check W-15 (Dec 2, 2026): Add to Calendar (.ics) and the receipt PDF on /paid and in the receipt email, Off. */
process.env.AUTH_SECRET ??= "test-secret-w15-paid-extras";
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import { readFileSync } from "node:fs";
import { db, schema } from "@/lib/db";
import { orderIcs, paidExtras, receiptPdf } from "@/lib/paid-extras";
import { payToken } from "@/lib/rental-terms";
import { saveSetting } from "@/lib/settings";
import { GET } from "@/app/paid/file/route";

const SUMMARY = { number: "1077", days: [{ orderId: 77, eventDate: "2026-12-20", pickupDate: "2026-12-21", deliveryTime: "8:00 AM to 12:00 PM", pickupTime: "by 9:00 AM", address: "1 Main St, Monroe, NY", items: ["Castle, big; fun"] }], paidCents: 20000, balanceCents: 0, delivered: true, someoneHome: null };

describe("W-15: calendar file and receipt PDF", () => {
  it("Off (default): no links, no files", async () => {
    expect(paidExtras({})).toEqual({ calendar: null, pdf: null });
    const [o] = await db.insert(schema.orders).values({ status: "CONFIRMED", channel: "PHONE", eventDate: "2026-12-20", pickupDate: "2026-12-21", paidCents: 20000, subtotalCents: 20000, totalCents: 20000 }).returning();
    const r = await GET(new Request(`http://x/paid/file?order=${o.id}&t=${payToken(o.id)}&f=ics`));
    expect(r.status).toBe(404);
  });
  it("the calendar file: all-day delivery and pickup entries, text escaped", () => {
    const ics = orderIcs(SUMMARY as never, { now: new Date("2026-12-03T12:00:00Z") });
    expect(ics.startsWith("BEGIN:VCALENDAR\r\n")).toBe(true);
    expect(ics).toContain("DTSTART;VALUE=DATE:20261220");
    expect(ics).toContain("DTSTART;VALUE=DATE:20261221");
    expect(ics).toContain("Castle\\, big\; fun");
    expect(ics.match(/BEGIN:VEVENT/g)).toHaveLength(2);
  });
  it("the PDF is a real PDF with the receipt's lines", () => {
    const pdf = receiptPdf(["Order #1077", "Paid: $200.00 (in full)"]);
    const s = pdf.toString("latin1");
    expect(s.startsWith("%PDF-1.4")).toBe(true);
    expect(s.trimEnd().endsWith("%%EOF")).toBe(true);
    expect(s).toContain("(Paid: $200.00 \\(in full\\)) Tj");
    const xref = Number(s.match(/startxref\n(\d+)/)![1]);
    expect(s.slice(xref, xref + 4)).toBe("xref");
  });
  it("On: a signed link of a paid order gets its file; a wrong token or an unpaid order gets nothing", async () => {
    await saveSetting("paidCalendarOn" as never, true as never);
    await saveSetting("paidReceiptPdfOn" as never, true as never);
    const [o] = await db.insert(schema.orders).values({ status: "CONFIRMED", channel: "PHONE", eventDate: "2026-12-20", pickupDate: "2026-12-21", paidCents: 20000, subtotalCents: 20000, totalCents: 20000 }).returning();
    const ok = await GET(new Request(`http://x/paid/file?order=${o.id}&t=${payToken(o.id)}&f=ics`));
    expect(ok.status).toBe(200);
    expect(ok.headers.get("content-type")).toContain("text/calendar");
    const pdf = await GET(new Request(`http://x/paid/file?order=${o.id}&t=${payToken(o.id)}&f=pdf`));
    expect(pdf.headers.get("content-type")).toBe("application/pdf");
    expect((await GET(new Request(`http://x/paid/file?order=${o.id}&t=wrong&f=ics`))).status).toBe(404);
    const [u] = await db.insert(schema.orders).values({ status: "PENDING_PAYMENT", channel: "PHONE", eventDate: "2026-12-20", pickupDate: "2026-12-21", subtotalCents: 20000 }).returning();
    expect((await GET(new Request(`http://x/paid/file?order=${u.id}&t=${payToken(u.id)}&f=ics`))).status).toBe(404);
  });
  it("the receipt email attaches them only while on", () => {
    const src = readFileSync("src/lib/payment-result.ts", "utf8");
    expect(src).toContain("...(x.calendar ? [{ filename: `hup-up-order-${num}.ics`");
    expect(src).toContain("...(x.pdf ? [{ filename: `hup-up-receipt-${num}.pdf`");
  });
});
