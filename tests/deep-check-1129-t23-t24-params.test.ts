import { describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";

/* Deep check Sun Nov 29, 2026, 3:00 AM.
   T23 /paid?invoice=a&invoice=b and /unsubscribe?e=a&e=b gave a server error (a value given twice is a list); now the
       first value is read.
   T24 the Bookkeeping page with an impossible date (?from=2026-13-45), a huge account number or year in the link gave a
       database error page; now only real dates, account ids and 4-digit years are read (else the defaults). */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

describe("deep check Nov 29 T23", () => {
  it("/paid with the invoice given twice renders (no crash)", async () => {
    const Paid = (await import("@/app/paid/page")).default;
    const r = await Paid({ searchParams: Promise.resolve({ invoice: ["HU-1001", "x"] as unknown as string }) });
    expect(r).toBeTruthy();
  });
  it("/unsubscribe with e given twice renders (no crash)", async () => {
    process.env.AUTH_SECRET ||= "test-secret-for-unsubscribe-0123456789";
    const Page = (await import("@/app/unsubscribe/page")).default;
    const r = await Page({ searchParams: Promise.resolve({ e: ["a@example.com", "b@example.com"] as unknown as string, s: "x" }) });
    expect(r).toBeTruthy();
  });
});

describe("deep check Nov 29 T24", () => {
  it("the Bookkeeping page reads only real dates, account ids and years from the link", () => {
    const src = readFileSync("src/app/admin/(app)/bookkeeping/page.tsx", "utf8");
    // one version kept on merge (main session): live's isValidISO (a real calendar date) and yearOf (2000-2100)
    expect(src).toContain('isValidISO(sp.from ?? "")');
    expect(src).toContain("Number(v) >= 2000 && Number(v) <= 2100");
    expect(src).toContain("isDbId(Number(sp.account))");
    expect(src).not.toMatch(/accountId=\{Number\(sp\.account\) \|\| undefined\}/);
    expect(src).not.toMatch(/year=\{Number\(sp\.year\) \|\|/);
  });
});
