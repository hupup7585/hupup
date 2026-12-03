import { beforeAll, describe, expect, it, vi } from "vitest";

/* Payments deep check (Dec 2, 2026) item 1.3: Sola PhonePay charges not on any order are emailed to the Owner once
   each (Admin switch unmatchedPhoneChargeReport, Off by default). Never voided or recorded. Sola is simulated. */
const h = vi.hoisted(() => ({ emails: [] as { subject: string; text: string }[], rows: [] as Record<string, string>[], calls: [] as string[] }));
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/notify", async (orig) => ({ ...(await orig<typeof import("@/lib/notify")>()), sendEmail: async (_to: string, subject: string, text: string) => (h.emails.push({ subject, text }), { sent: true }), sendSms: async () => ({ sent: true }) }));

import { db, schema } from "@/lib/db";
import { saveSetting } from "@/lib/settings";
import { runUnmatchedPhoneChargeReport } from "@/lib/unmatched-phone-charges";

const eastern = (d: Date) => d.toLocaleString("sv-SE", { timeZone: "America/New_York" });
const fetcher = (async (_u: string, init: { body: string }) => {
  const cmd = JSON.parse(init.body).xCommand;
  h.calls.push(cmd);
  return new Response(JSON.stringify({ xResult: "S", xReportData: cmd === "Report:Approved" ? h.rows : [] }));
}) as unknown as typeof fetch;

beforeAll(() => {
  process.env.SOLA_API_KEY = "test";
  process.env.ADMIN_EMAIL = "owner@example.com";
});

describe("unmatched phone charges report", () => {
  it("Off (the default): nothing read, nothing sent", async () => {
    h.rows = [{ xRefNum: "UM1", xAmount: "150.00", xEnteredDate: eastern(new Date(Date.now() - 10 * 60_000)), xInvoice: "8455550111", xMaskedCardNumber: "4xxxxxxxxxxx4242" }];
    expect(await runUnmatchedPhoneChargeReport({ fetcher })).toEqual({ emailed: [] });
    expect(h.calls).toEqual([]);
    expect(h.emails).toEqual([]);
  });

  it("On: a phone charge on no order is emailed once with the matching call; recorded or order-invoice sales are not; never voided", async () => {
    await saveSetting("unmatchedPhoneChargeReport" as never, true as never);
    const at = new Date(Date.now() - 10 * 60_000);
    const [o] = await db.insert(schema.orders).values({ status: "HOLD", channel: "PHONE", eventDate: "2027-11-01", pickupDate: "2027-11-02", subtotalCents: 15000, totalCents: 15000 }).returning();
    await db.insert(schema.phonepayAttempts).values({ orderId: o.id, callSid: "CAum1", amountCents: 15000, startedAt: new Date(at.getTime() - 60_000), tryNumber: 1, result: "declined" });
    await db.insert(schema.phonepayAttempts).values({ orderId: o.id, callSid: "CAum2", amountCents: 9000, startedAt: at, tryNumber: 1, result: "paid", solaRef: "UM2" });
    h.rows = [
      { xRefNum: "UM1", xAmount: "150.00", xEnteredDate: eastern(at), xInvoice: "8455550111", xMaskedCardNumber: "4xxxxxxxxxxx4242" },
      { xRefNum: "UM2", xAmount: "90.00", xEnteredDate: eastern(at), xInvoice: "8455550112" }, // recorded on a try
      { xRefNum: "UM3", xAmount: "150.00", xEnteredDate: eastern(at), xInvoice: "HU-1438" }, // a website / link sale
    ];
    expect(await runUnmatchedPhoneChargeReport({ fetcher })).toEqual({ emailed: ["UM1"] });
    expect(h.emails).toHaveLength(1);
    expect(h.emails[0].subject).toContain("1 phone card charge not on any order");
    expect(h.emails[0].text).toContain("$150.00");
    expect(h.emails[0].text).toContain("Sola reference UM1");
    expect(h.emails[0].text).toContain("card ending 4242");
    expect(h.emails[0].text).toMatch(/try declined/);
    expect(h.calls.some((c) => /void|refund/i.test(c))).toBe(false);
    expect(await runUnmatchedPhoneChargeReport({ fetcher })).toEqual({ emailed: [] }); // a second run sends none
    expect(h.emails).toHaveLength(1);
  });
});
