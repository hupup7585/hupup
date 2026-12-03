import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { adminOrderNumber, orderNumber } from "@/lib/order-number";

/* Deep check AD-02 (Abraham, Dec 2, 2026, 8:40 PM ET): where the order number prefix shows. none (default) = nowhere,
   as today; admin = Admin's order page and Orders list. Customers keep the plain number until Abraham approves. */
describe("AD-02: the order number prefix", () => {
  it("none (default): the plain number, even with a prefix saved", () => {
    expect(adminOrderNumber(10001, { orderNumberPrefix: "HU" })).toBe("11001");
    expect(adminOrderNumber(10001, {})).toBe(orderNumber(10001));
  });
  it("admin: the prefix before the number on Admin screens only", () => {
    expect(adminOrderNumber(10001, { orderNumberPrefix: "hu-", orderPrefixShow: "admin" })).toBe("HU-11001");
    expect(adminOrderNumber(10001, { orderNumberPrefix: "", orderPrefixShow: "admin" })).toBe("11001");
    expect(orderNumber(10001)).toBe("11001"); // customers, texts, phone: unchanged
    expect(readFileSync("src/app/admin/(app)/orders/page.tsx", "utf8")).toContain("{adminOrderNumber(o.id, editSt)}</Link>");
    expect(readFileSync("src/app/admin/(app)/orders/[id]/page.tsx", "utf8")).toContain("Order Number {(await import(\"@/lib/order-number\")).adminOrderNumber(o.id,");
  });
});
