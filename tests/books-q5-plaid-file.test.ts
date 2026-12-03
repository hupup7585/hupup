import { describe, expect, it, vi } from "vitest";

/* Q5 (built as far as it is free; Plaid costs money): a Plaid transactions file through Upload a Statement. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));
vi.mock("next/navigation", () => ({ redirect: (u: string) => { throw new Error(`REDIRECT ${decodeURIComponent(u)}`); } }));
const me = { userId: null as number | null, role: "owner", name: "Owner", phone: "" };
vi.mock("@/lib/auth", async (orig) => ({ ...(await orig<typeof import("@/lib/auth")>()), currentStaff: async () => me, requireOwner: async () => me, requireStaff: async () => me }));

import { readFileSync } from "node:fs";
import { db, schema } from "@/lib/db";
import { saveSetting } from "@/lib/settings";
import { looksLikePlaid, parsePlaidJson } from "@/lib/bank-plaid";

const plaid = JSON.stringify({
  transactions: [
    { date: "2026-11-05", amount: 42.5, name: "SHELL OIL 1234", merchant_name: "Shell", pending: false, transaction_id: "abcDEF1234567890xyz", iso_currency_code: "USD" },
    { date: "2026-11-06", amount: -250, name: "SOLA DEPOSIT", pending: false, transaction_id: "dep0000000001", iso_currency_code: "USD" },
    { date: "2026-11-07", amount: 10, name: "PENDING", pending: true, transaction_id: "p1" },
    { date: "2026-11-07", amount: 10, name: "EURO", pending: false, transaction_id: "e1", iso_currency_code: "EUR" },
  ],
});
const said = async (p: Promise<unknown>) => {
  try {
    await p;
    return "";
  } catch (e) {
    return String((e as Error).message);
  }
};
const upload = async () => {
  const A = await import("@/app/admin/(app)/bookkeeping/actions");
  const f = new FormData();
  f.set("file", new File([plaid], "plaid.json", { type: "application/json" }));
  f.set("account", "bank");
  return said(A.importStatementAction(f));
};

describe("Q5: Plaid transactions file", () => {
  it("reads posted USD lines; money out is negative; pending and other currencies skipped", () => {
    expect(looksLikePlaid("plaid.json", plaid)).toBe(true);
    expect(looksLikePlaid("bank.csv", "Date,Amount\n")).toBe(false);
    expect(parsePlaidJson(plaid)).toEqual([
      { lineDate: "2026-11-05", description: "Shell (id 4567890xyz)", amountCents: -4250 },
      { lineDate: "2026-11-06", description: "SOLA DEPOSIT (id 0000000001)", amountCents: 25000 },
    ]);
    expect(parsePlaidJson("not json")).toEqual([]);
  });
  it("off (today): refused; on: imported once, the same file again adds nothing; no network code", async () => {
    expect(await upload()).toMatch(/Plaid files are off/);
    await saveSetting("booksBankFeed", "plaidFile");
    await upload();
    expect(await db.select().from(schema.bookBankLines)).toHaveLength(2);
    await upload();
    expect(await db.select().from(schema.bookBankLines)).toHaveLength(2);
    expect(readFileSync("src/lib/bank-plaid.ts", "utf8")).not.toMatch(/\bfetch\(/);
  });
});
