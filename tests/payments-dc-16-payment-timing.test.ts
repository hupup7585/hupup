import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { PAYMENT_TIMING, paymentTiming, rememberPaymentTiming } from "@/lib/payment-timing";
import { SETTING_DEFAULTS } from "@/lib/settings";
import { specFor } from "@/lib/config-registry";
import { CHECK_BUDGET_MS, ANSWER_BUDGET_MS, VOID_TIMEOUT_MS, END_LEG_WAIT_MS } from "@/lib/sola-phonepay";
import { WATCH_STOP_MS, PREVIOUS_TRY_SLACK_MS } from "@/lib/phonepay-watch";
import { MAX_TRIES } from "@/lib/stripe-pay-voice";

describe("Payments deep check item 16: payment timing values in Admin", () => {
  it("every default is today's value", () => {
    const d = SETTING_DEFAULTS as Record<string, unknown>;
    expect(paymentTiming("payCheckBudgetMs", {})).toBe(CHECK_BUDGET_MS);
    expect(paymentTiming("payAnswerBudgetMs", {})).toBe(ANSWER_BUDGET_MS);
    expect(paymentTiming("payVoidTimeoutMs", {})).toBe(VOID_TIMEOUT_MS);
    expect(paymentTiming("payEndLegWaitMs", {})).toBe(END_LEG_WAIT_MS);
    expect(paymentTiming("payWatchStopMinutes", {}) * 60_000).toBe(WATCH_STOP_MS);
    expect(paymentTiming("payPreviousTrySlackSeconds", {}) * 1000).toBe(PREVIOUS_TRY_SLACK_MS);
    expect(paymentTiming("stripePayMaxTries", {})).toBe(MAX_TRIES);
    expect([paymentTiming("payDialTimeoutSeconds", {}), paymentTiming("payDialTimeLimitSeconds", {}), paymentTiming("payTryLookbackHours", {}), paymentTiming("payCheckFailedWindowMinutes", {})]).toEqual([30, 900, 48, 60]);
    expect([paymentTiming("stripePayCardWaitSeconds", {}), paymentTiming("stripePayRetryWaitSeconds", {}), paymentTiming("paySolaNoticeAlertMinutes", {})]).toEqual([10, 8, 60]);
    for (const [k, v] of Object.entries(PAYMENT_TIMING)) {
      expect(d[k]).toBe(String(v.def));
      expect(specFor(k)).toMatchObject({ mode: "edit", group: "Payments", type: "int", min: v.min, max: v.max });
    }
  });

  it("an Admin value inside the range is used; outside it, or not a whole number, today's value", () => {
    expect(paymentTiming("payCheckBudgetMs", { payCheckBudgetMs: "7000" })).toBe(7000);
    expect(paymentTiming("payCheckBudgetMs", { payCheckBudgetMs: "20000" })).toBe(9000);
    expect(paymentTiming("payCheckBudgetMs", { payCheckBudgetMs: "abc" })).toBe(9000);
    expect(paymentTiming("payCheckBudgetMs", { payCheckBudgetMs: "7000.5" })).toBe(9000);
    expect(paymentTiming("stripePayMaxTries", { stripePayMaxTries: "4" })).toBe(3);
    expect(paymentTiming("stripePayMaxTries", { stripePayMaxTries: 2 })).toBe(2);
    expect(paymentTiming("payEndLegWaitMs", { payEndLegWaitMs: "0" })).toBe(0);
  });

  it("the last settings load is what the code reads", () => {
    rememberPaymentTiming({ payWatchStopMinutes: "20" });
    expect(paymentTiming("payWatchStopMinutes")).toBe(20);
    rememberPaymentTiming({});
    expect(paymentTiming("payWatchStopMinutes")).toBe(16);
  });

  it("the code reads the Admin values, not fixed numbers", () => {
    const sp = readFileSync("src/lib/sola-phonepay.ts", "utf8");
    for (const k of ["payCheckBudgetMs", "payAnswerBudgetMs", "payVoidTimeoutMs", "payEndLegWaitMs", "payDialTimeoutSeconds", "payDialTimeLimitSeconds", "payTryLookbackHours", "payCheckFailedWindowMinutes"]) expect(sp).toContain(`paymentTiming("${k}")`);
    expect(sp).not.toMatch(/timeLimit: 900|timeout: 30,|48 \* 3600_000/);
    const w = readFileSync("src/lib/phonepay-watch.ts", "utf8");
    expect(w).toContain('paymentTiming("payWatchStopMinutes")');
    expect(w).toContain('paymentTiming("payPreviousTrySlackSeconds")');
    const v = readFileSync("src/lib/stripe-pay-voice.ts", "utf8");
    for (const k of ["stripePayMaxTries", "stripePayCardWaitSeconds", "stripePayRetryWaitSeconds"]) expect(v).toContain(`paymentTiming("${k}")`);
    const r = readFileSync("src/app/api/sola/webhook/route.ts", "utf8");
    expect(r).toContain('paymentTiming("paySolaNoticeAlertMinutes"');
    expect(r).not.toContain("interval '1 hour'");
  });
});
