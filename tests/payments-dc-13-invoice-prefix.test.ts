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
    // review fix (Dec 3, 2026): another business's invoice on the same Sola account is never ours
    expect(orderIdFromInvoice("INV-1052")).toBeNull();
    expect(orderIdFromInvoice("PO-1200")).toBeNull();
    expect(orderIdFromInvoice("CK-1100")).toBeNull();
    // a number past the highest order number (a phone number typed as an invoice) is not an order, so the hourly
    // check never asks the database for an id out of range
    expect(orderIdFromInvoice("HU-8457777585")).toBeNull();
    expect(orderIdFromInvoice("HU-99999999")).toBe(99_999_999 - 1000);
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
