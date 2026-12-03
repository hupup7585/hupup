import { describe, expect, it, vi } from "vitest";

/* Books deep check B-16 (Dec 3, 2026): the "Sola fee rate not set" warning while both numbers are 0; the monthly
   Sola fees helper books one processor fee dated the month's last day, once a month (again only after a correction). */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("next/navigation", () => ({ redirect: (u: string) => { throw new Error(`REDIRECT ${decodeURIComponent(u)}`); } }));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));
vi.mock("@/lib/auth", async (orig) => ({ ...(await orig<typeof import("@/lib/auth")>()), currentStaff: async () => ({ userId: null, role: "owner" }), requireOwner: async () => ({ userId: null, role: "owner" }) }));

import * as B from "@/lib/books";
import { booksOption } from "@/lib/books-options";

const call = async (o: Record<string, string>) => {
  const { addSolaFeesAction } = await import("@/app/admin/(app)/bookkeeping/actions");
  const f = new FormData();
  for (const [k, v] of Object.entries(o)) f.set(k, v);
  try {
    await addSolaFeesAction(f);
    return "";
  } catch (e) {
    return String((e as Error).message);
  }
};

describe("Sola fees", () => {
  it("the warning shows only while both the percent and the per-payment amount are 0", () => {
    expect(B.solaRateMissing({ solaFeePercent: "0", solaFeeCents: "0" })).toBe(true);
    expect(B.solaRateMissing({ solaFeePercent: "", solaFeeCents: "" })).toBe(true);
    expect(B.solaRateMissing({ solaFeePercent: "2.9", solaFeeCents: "0" })).toBe(false);
    expect(B.solaRateMissing({ solaFeePercent: "0", solaFeeCents: "30" })).toBe(false);
  });

  it("month ends, leap years too", () => {
    expect(B.monthEnd("2027-02")).toBe("2027-02-28");
    expect(B.monthEnd("2028-02")).toBe("2028-02-29");
    expect(B.monthEnd("2027-12")).toBe("2027-12-31");
  });

  it("the monthly helper books once, dated the last day; again only after a correction", async () => {
    expect(await call({ month: "2027-03", amount: "84.37" })).toContain("Saved: Sola fees for 2027-03");
    const e = (await (await import("@/lib/books-reports")).entriesBetween("2027-03-01", "2027-03-31")).filter((x) => x.ref === "sola-fees:2027-03");
    expect(e).toHaveLength(1);
    expect(e[0]).toMatchObject({ kind: "processor_fee", amountCents: 8437, entryDate: "2027-03-31", category: "Sola fees", method: "sola" });
    expect(await call({ month: "2027-03", amount: "84.37" })).toContain("already in the books");
    expect(await call({ month: "2027-13", amount: "1" })).toContain("Choose the month");
    expect(await call({ month: "2027-04", amount: "0" })).toContain("Enter the total fees on the statement");
    await B.reverseEntry(e[0].id, "typo", null);
    expect(await call({ month: "2027-03", amount: "48.37" })).toContain("Saved: Sola fees for 2027-03");
  });

  it("the option starts at Estimate only (today)", () => {
    expect(booksOption({}, "booksSolaFees")).toBe("");
    expect(booksOption({ booksSolaFees: "monthly" }, "booksSolaFees")).toBe("monthly");
  });
});
