import { beforeEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";

/* Phase plan item 8 (Website-First p9, approved Dec 3, 2026): Outstanding Balances and Payment Exceptions as CSV or
   Excel, Owner only and read only, linked from the Payment Exceptions List. Off (today) = the sheet only says it is off. */
const h = vi.hoisted(() => ({ s: {} as Record<string, unknown> }));
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/settings", async (orig) => {
  const real = await orig<typeof import("@/lib/settings")>();
  return { ...real, getSettings: async () => ({ ...real.SETTING_DEFAULTS, ...h.s }) };
});

import { db, schema } from "@/lib/db";
import { REPORTS, REPORT_SECTION, reportFor } from "@/lib/reports";
import { orderNumber } from "@/lib/orders";

beforeEach(() => {
  h.s = {};
  globalThis.fetch = (async () => {
    throw new Error("no network in this test");
  }) as unknown as typeof fetch;
});

describe("payment downloads", () => {
  it("are Owner only, with their screen for the Staff > Roles tick", () => {
    for (const k of ["balances", "payment-exceptions"]) {
      expect(REPORTS[k].roles).toEqual(["owner"]);
      expect(REPORT_SECTION[k]).toBe("/admin/payments/exceptions");
      expect(reportFor(k, "secretary")).toMatchObject({ status: 403 });
      expect(reportFor(k, "delivery")).toMatchObject({ status: 403 });
    }
  });

  it("Off (today): no rows, only a note that the report is switched off", async () => {
    for (const k of ["balances", "payment-exceptions"]) {
      const [sheet] = await REPORTS[k].build({});
      expect(sheet.rows).toEqual([["This report is switched off: turn on Payment Exceptions List in All Settings (Payments)."]]);
    }
  });

  it("On: each order with money due is listed once, and the totals equal the rows (unpaid orders included)", async () => {
    h.s = { paymentExceptionsOn: true };
    const mk = async (status: string, total: number, paid: number) =>
      (await db.insert(schema.orders).values({ status: status as never, channel: "PHONE", eventDate: "2027-06-01", pickupDate: "2027-06-02", subtotalCents: total, totalCents: total, paidCents: paid }).returning())[0].id;
    const a = await mk("CONFIRMED", 20000, 5000);
    const b = await mk("CONFIRMED", 9000, 0);
    const paid = await mk("CONFIRMED", 7000, 7000);
    const gone = await mk("CANCELLED", 7000, 0);
    const [sheet] = await REPORTS.balances.build({});
    const ids = sheet.rows.map((r) => r[0]);
    expect(ids).toContain(orderNumber(a));
    expect(ids).toContain(orderNumber(b));
    expect(ids).not.toContain(orderNumber(paid));
    expect(ids).not.toContain(orderNumber(gone));
    const body = sheet.rows.filter((r) => typeof r[0] === "string" && !String(r[0]).startsWith("Total"));
    const booked = sheet.rows.find((r) => r[0] === "Total booked")!;
    const sum = body.filter((r) => r[4] === "Booked").reduce((t, r) => t + Number(r[5]), 0);
    expect(Number(booked[5])).toBeCloseTo(sum, 2);
    expect(body.find((r) => r[0] === orderNumber(a))![5]).toBe(150);
  });

  it("On: the exceptions sheet has one row per exception on the list, with its kind", async () => {
    h.s = { paymentExceptionsOn: true };
    const { listPaymentExceptions } = await import("@/lib/payment-exceptions");
    const list = await listPaymentExceptions();
    const [sheet] = await REPORTS["payment-exceptions"].build({});
    expect(sheet.rows.length).toBe(list.length);
    expect(sheet.header[0]).toBe("Kind");
  });

  it("the Payment Exceptions List links both downloads", () => {
    const page = readFileSync("src/app/admin/(app)/payments/exceptions/page.tsx", "utf8");
    expect(page).toContain('href="/api/admin/export/payment-exceptions?format=csv"');
    expect(page).toContain('href="/api/admin/export/balances?format=csv"');
  });
});
