import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { maskAccountNumbers } from "@/lib/books";

/* Books Spec P3-4 (Dec 3, 2026): account numbers in statement lines are kept as the last four digits. */
describe("Books Spec P3-4: account numbers masked", () => {
  it("masks digits after an account word, keeps everything else", () => {
    expect(maskAccountNumbers("ONLINE TRANSFER TO CHK 123456789")).toBe("ONLINE TRANSFER TO CHK ...6789");
    expect(maskAccountNumbers("Transfer from Savings x9876543210 ref 55512345")).toBe("Transfer from Savings x...3210 ref 55512345");
    expect(maskAccountNumbers("ACCT#: 0001-2345-678")).toBe("ACCT#: ...5678");
    expect(maskAccountNumbers("card ending in 4321")).toBe("card ending in 4321");
    expect(maskAccountNumbers("CHECK 1042")).toBe("CHECK 1042");
    expect(maskAccountNumbers("ZELLE FROM COHEN 20261203 (ID 987654321)")).toBe("ZELLE FROM COHEN 20261203 (ID 987654321)");
    expect(maskAccountNumbers("Deposit 1,250.00")).toBe("Deposit 1,250.00");
  });

  it("masked when read in (and the duplicate check compares masked text) and when shown", () => {
    const a = readFileSync("src/app/admin/(app)/bookkeeping/actions.ts", "utf8");
    expect(a).toContain("description: maskAccountNumbers(l.description)");
    expect(a).toContain("${maskAccountNumbers(l.description)}|${l.amountCents}");
    const p = readFileSync("src/app/admin/(app)/bookkeeping/page.tsx", "utf8");
    expect(p.match(/maskAccountNumbers\(l\.description\)/g)?.length).toBeGreaterThanOrEqual(4);
  });
});
