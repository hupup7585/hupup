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

describe("Payments Admin labels are in Title Case (Admin found 'No Result from Sola', Dec 4, 2026)", () => {
  it("every form label on the Payments Admin pages passes titleCase()", async () => {
    const { titleCase } = await import("@/lib/title-case");
    const { readdirSync, existsSync } = await import("node:fs");
    const pages = [
      "src/app/admin/(app)/phone/phonepay/page.tsx",
      "src/app/admin/(app)/phone/card-blocks/page.tsx",
      "src/app/admin/(app)/payments/page.tsx",
      "src/app/admin/(app)/discounts/page.tsx",
      // the Offers page is left to Admin's own guard (tests/admin-audit-label-capitals.test.ts, AUDIT-22)
      "src/app/admin/(app)/owner-settings/stripe-backup/page.tsx",
      ...readdirSync("src/app/admin/(app)/payments", { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => `src/app/admin/(app)/payments/${d.name}/page.tsx`),
    ].filter((f) => existsSync(f));
    const bad = pages.flatMap((f) => [...readFileSync(f, "utf8").matchAll(/className="label">([^<{]+)</g)].map((m) => m[1].trim()).filter((t) => titleCase(t) !== t).map((t) => `${f}: ${t}`));
    expect(bad).toEqual([]);
    expect(readFileSync("src/app/admin/(app)/phone/phonepay/page.tsx", "utf8")).toContain("Minutes with No Result From Sola");
  });
});
