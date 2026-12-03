import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { driverNotes } from "@/lib/delivery-stops";
import { PRESET_PERMS } from "@/lib/permissions";

/*
 * Website-First Master Developer Specification, section 13 and mandatory test 10: "Role tests prove drivers cannot see
 * financial data." Payments' part: the payment lines the payment code writes into an order's notes (including the new
 * deposit line, B-20) never reach a Delivery login, the Delivery preset opens no money screen, and the drivers' day
 * screen shows no amount.
 */
describe("Website-First test 10 (Payments part): drivers see no money", () => {
  it("every payment line the payment code writes is hidden from a Delivery login", () => {
    const lines = [
      "Deposit $150.00 paid; $150.00 due by Sunday, December 6, 2026.",
      "Paid $100.00 of $300.00.",
      "Paid $100.00 of $300.00; $200.00 still due (a partial card payment staff chose).",
      "Second payment of $300.00 (sola, 123456) on an order already paid in full: refund it.",
      "Paid $20.00 more than the total: check it and refund the difference if it was not meant as a tip.",
      "Payment arrived after the hold ended; the items were still free, confirmed.",
      "Refunded $15.00: Took off one item",
    ];
    for (const l of lines) expect(driverNotes(l), l).toBe("");
  });

  it("delivery directions stay, without the money in the same note", () => {
    const out = driverNotes("Gate code 4521.\nDeposit $150.00 paid; $150.00 due by Sunday, December 6, 2026.\nBack yard, left side.");
    expect(out).toContain("4521");
    expect(out).toContain("Back yard");
    expect(out).not.toMatch(/\$|150|Deposit|paid/i);
  });

  it("the Delivery preset opens only Deliveries and Tasks (no orders, payments, Books or reports)", () => {
    // screens only ("action:driver" is the driver buttons on the deliveries screen, not a screen)
    expect([...PRESET_PERMS.delivery].filter((p) => p.startsWith("/")).sort()).toEqual(["/admin/deliveries", "/admin/tasks"]);
    expect([...PRESET_PERMS.delivery].filter((p) => !p.startsWith("/"))).toEqual(["action:driver"]);
  });

  it("the drivers' day screen shows no amount and passes notes through driverNotes", () => {
    const page = readFileSync("src/app/admin/deliveries/page.tsx", "utf8");
    expect(page).not.toMatch(/toFixed|totalCents|subtotalCents|refundedCents|paymentMethod|offerDiscountCents/);
    expect(page).toContain("driverNotes");
  });
});
