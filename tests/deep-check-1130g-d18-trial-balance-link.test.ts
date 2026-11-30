import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";

/* Deep check Nov 30, 2026 17:58 D18: opening an account from the trial balance dropped its "as of" date, so the
   trial balance jumped back to today. The link keeps asOf. */
describe("D18 trial balance account links keep the as-of date", () => {
  it("the account link carries asOf", () => {
    const src = readFileSync("src/app/admin/(app)/bookkeeping/Ledger.tsx", "utf8");
    expect(src).toContain("&from=${from}&to=${to}&asOf=${asOf}`}>{l.name}</a>");
  });
});
