import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { connected, payLinkMethods } from "@/lib/payment-methods";
import { SETTING_DEFAULTS } from "@/lib/settings";

/*
 * Payments audit (Dec 2, 2026), item 59 follow-up: the Owner's own paid-by-hand methods can show on the payment link
 * with their How to pay words. Off to start (the link is exactly as before); turning it on is Abraham's OK of the words.
 */
const list = JSON.stringify([
  { key: "mvenmo", name: "Venmo", on: true, builtIn: false, shows: ["payLink", "bookkeeping"], instructions: "Send to @hupup and write your order number." },
  { key: "mcashapp", name: "Cash App", on: false, builtIn: false, shows: ["payLink"], instructions: "Send to $hupup." },
  { key: "mwire", name: "Wire", on: true, builtIn: false, shows: ["bookkeeping"], instructions: "Ask us." },
  { key: "mnoword", name: "No Words", on: true, builtIn: false, shows: ["payLink"], instructions: "" },
]);

describe("own payment methods on the payment link", () => {
  it("off to start: nothing shows", () => {
    expect(SETTING_DEFAULTS.payLinkOwnMethodsOn).toBe(false);
    expect(payLinkMethods({ paymentMethodList: list })).toEqual([]);
    expect(payLinkMethods({ paymentMethodList: list, payLinkOwnMethodsOn: false })).toEqual([]);
  });
  it("on: only methods that are on, tick Payment Link and have words; built-in methods never", () => {
    expect(payLinkMethods({ paymentMethodList: list, payLinkOwnMethodsOn: true }).map((m) => m.key)).toEqual(["mvenmo"]);
    expect(connected({ key: "mvenmo", builtIn: false }, "payLink")).toBe(true);
    expect(connected({ key: "zelle", builtIn: true }, "payLink")).toBe(false);
  });
  it("the pay page shows them only while there is something to pay; Admin has the switch, draft heading and Undo", () => {
    const page = readFileSync("src/app/pay/[orderId]/page.tsx", "utf8");
    expect(page).toContain('o.status === "PENDING_PAYMENT" && due > 0 && !paidInFull && (await (async () => {');
    expect(page).toContain("data-pay-own-methods");
    const admin = readFileSync("src/app/admin/(app)/settings/PaymentMethodsSection.tsx", "utf8");
    expect(admin).toContain("data-pay-link-methods");
    const actions = readFileSync("src/app/admin/(app)/settings/payment-methods-actions.ts", "utf8");
    expect(actions).toContain('undoLastPageChange(["paymentMethodList", "payLinkOwnMethodsOn", "payLinkOwnMethodsTitle"]');
    expect(actions.match(/requireOwner\("[^"]+"\)/g)?.length).toBe(actions.match(/export async function/g)?.length);
  });
});
