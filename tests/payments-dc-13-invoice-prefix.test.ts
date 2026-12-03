import { describe, expect, it } from "vitest";
import { invoiceFor, orderIdFromInvoice } from "@/lib/sola";
import { orderIdFromNumber, orderNumber } from "@/lib/order-number";
import { orderIdFromParam, orderPath } from "@/lib/order-path";
import { ORDER_NUMBER_OFFSET, ORDER_PREFIX_CONNECTED } from "@/lib/order-number-settings";

describe("Payments deep check item 13: one offset, old and prefixed invoices", () => {
  it("HU-1438 and HUP-1438 both match order 438", () => {
    expect(orderIdFromInvoice("HU-1438")).toBe(438);
    expect(orderIdFromInvoice("HUP-1438")).toBe(438);
    expect(orderIdFromInvoice("hu-1438")).toBe(438);
    expect(orderIdFromInvoice(" HUP-1438 ")).toBe(438);
  });
  it("rejects what is not an invoice", () => {
    expect(orderIdFromInvoice("1438")).toBeNull();
    expect(orderIdFromInvoice("TOOLONGP-1438")).toBeNull();
    expect(orderIdFromInvoice("HU-999")).toBeNull();
    expect(orderIdFromInvoice(null)).toBeNull();
  });
  it("invoiceFor stays HU- while the prefix is not connected (no customer-visible change)", () => {
    expect(ORDER_PREFIX_CONNECTED).toBe(false);
    expect(invoiceFor(438)).toBe("HU-1438");
    expect(orderIdFromInvoice(invoiceFor(438))).toBe(438);
  });
  it("every helper uses the same offset", () => {
    expect(ORDER_NUMBER_OFFSET).toBe(1000);
    expect(orderNumber(438)).toBe("1438");
    expect(orderIdFromNumber(1438)).toBe(438);
    expect(orderIdFromParam("1438")).toBe(438);
    expect(orderPath(438)).toBe("/admin/orders/1438");
  });
});
