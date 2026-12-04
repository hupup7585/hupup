import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";

/*
 * Payments deep audit (Dec 4, 2026): the capitals style guide (docs/style-guide-capitals.md, rule 3: never ALL-CAPS)
 * covers every email, Admin screen and order note. Payments' Owner emails and notes said "could NOT be voided",
 * "NOT voided" and "WENT THROUGH", and the dispute proof sent to Stripe had ALL-CAPS headings. Only the capitals changed.
 */
const FILES = ["src/lib/sola-phonepay.ts", "src/lib/hangup-checks.ts", "src/lib/refunds.ts", "src/lib/stripe-ops.ts", "src/app/admin/(app)/orders/[id]/page.tsx"];
const code = (f: string) =>
  readFileSync(f, "utf8")
    .split("\n")
    .filter((l) => !/^\s*(\/\/|\*|\/\*)/.test(l))
    .join("\n");

describe("Payments: no ALL-CAPS words in emails, notes and the dispute proof", () => {
  it("no NOT voided, could NOT, WENT THROUGH", () => {
    for (const f of FILES) expect(code(f), f).not.toMatch(/could NOT|NOT voided|WENT THROUGH/);
  });
  it("the dispute proof headings are in Title Case", () => {
    const s = code("src/lib/stripe-ops.ts");
    for (const h of ['"ORDER"', '"PHONE RECORD"', '"PAYMENT"', '"TERMS"', "DELIVERY PHOTOS"]) expect(s).not.toContain(h);
    for (const h of ['"Order"', '"Phone Record"', '"Payment"', '"Terms"', '"Delivery Photos: ']) expect(s).toContain(h);
  });
});
