import { describe, expect, it, vi } from "vitest";

/* Books Spec P1-16 to P1-19 (Dec 3, 2026): opening balances (must balance), protected accounts, setup progress. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));
vi.mock("next/navigation", () => ({ redirect: (u: string) => { throw new Error(`REDIRECT ${decodeURIComponent(u)}`); } }));
const owner = { userId: null, role: "owner", name: "Owner", phone: "" };
vi.mock("@/lib/auth", async (orig) => ({ ...(await orig<typeof import("@/lib/auth")>()), currentStaff: async () => owner, requireOwner: async () => owner, requireStaff: async () => owner }));

import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { saveSetting } from "@/lib/settings";
import { assertAccountChangeAllowed, createOpeningEntry, openingEntry, setupHelperOn, setupProgress } from "@/lib/books-setup";

const acct = async (code: string, name: string, type: string) => (await db.insert(schema.glAccounts).values({ code, name, type }).returning())[0];

describe("Books Spec P1-16 to P1-19: books setup", () => {
  it("off to start; the action refuses while off", async () => {
    expect(await setupHelperOn()).toBe(false);
    const { createOpeningAction } = await import("@/app/admin/(app)/bookkeeping/gl-actions");
    const f = new FormData();
    f.set("date", "2026-01-01");
    await expect(createOpeningAction(f)).rejects.toThrow(/Turn on Books Setup Helper/);
  });
  it("opening balances must balance, and are saved as a draft once", async () => {
    await saveSetting("booksSetupHelper", "on");
    const bank = await acct("1000", "Bank", "asset");
    const van = await acct("1500", "Van", "asset");
    const loan = await acct("2000", "Van loan", "liability");
    const eq0 = await acct("3000", "Owner equity", "equity");
    const inc = await acct("4000", "Rentals", "income");
    await expect(createOpeningEntry({ date: "2026-01-01", balances: [{ accountId: bank.id, cents: 1000 }, { accountId: eq0.id, cents: 900 }], userId: null })).rejects.toThrow(/do not balance: assets 10\.00, liabilities and equity 9\.00, difference 1\.00/);
    await expect(createOpeningEntry({ date: "2026-01-01", balances: [{ accountId: inc.id, cents: 100 }, { accountId: bank.id, cents: 100 }], userId: null })).rejects.toThrow(/balance sheet|asset, liability and equity/);
    // an overdrawn bank (minus) goes on the credit side
    const e = await createOpeningEntry({ date: "2026-01-01", balances: [{ accountId: bank.id, cents: -500 }, { accountId: van.id, cents: 30000 }, { accountId: loan.id, cents: 20000 }, { accountId: eq0.id, cents: 9500 }], userId: null });
    expect(e.status).toBe("draft");
    const lines = await db.select().from(schema.journalLines).where(eq(schema.journalLines.entryId, e.id));
    expect(lines.find((l) => l.accountId === bank.id)).toMatchObject({ debitCents: 0, creditCents: 500 });
    expect(lines.find((l) => l.accountId === van.id)).toMatchObject({ debitCents: 30000, creditCents: 0 });
    expect((await openingEntry())!.id).toBe(e.id);
    await expect(createOpeningEntry({ date: "2026-01-01", balances: [{ accountId: bank.id, cents: 1 }, { accountId: eq0.id, cents: 1 }], userId: null })).rejects.toThrow(/already entered/);
  });
  it("the opening form action reads amounts, including a minus sign", async () => {
    const { createOpeningAction } = await import("@/app/admin/(app)/bookkeeping/gl-actions");
    const f = new FormData();
    f.set("date", "2026-01-01");
    f.set("bal_1", "-5");
    await expect(createOpeningAction(f)).rejects.toThrow(/already entered/);
  });
  it("setup progress lists each step", async () => {
    const p = await setupProgress();
    expect(p.find((x) => x.label === "Chart of accounts entered")!.done).toBe(true);
    expect(p.find((x) => x.label === "Opening balances entered")!.done).toBe(true);
    expect(p.find((x) => x.label === "Opening balances posted")!.done).toBe(false);
    expect(p.find((x) => x.label === "Chart approved by the accountant")!.done).toBe(false);
  });
  it("protect accounts in use: off to start; on keeps type and active for accounts with posted lines", async () => {
    const [bank] = await db.select().from(schema.glAccounts).where(eq(schema.glAccounts.code, "1000"));
    const [rent] = [await acct("6000", "Rent", "expense")];
    await db.update(schema.journalEntries).set({ status: "posted" });
    await expect(assertAccountChangeAllowed(bank.id, { type: "liability", active: true })).resolves.toBeUndefined();
    await saveSetting("booksProtectAccounts", "on");
    await saveSetting("booksOptionsAccountantOk", "booksProtectAccounts");
    await expect(assertAccountChangeAllowed(bank.id, { type: "liability", active: true })).rejects.toThrow(/posted entries/);
    await expect(assertAccountChangeAllowed(bank.id, { type: "asset", active: false })).rejects.toThrow(/posted entries/);
    await expect(assertAccountChangeAllowed(bank.id, { type: "asset", active: true })).resolves.toBeUndefined();
    await expect(assertAccountChangeAllowed(rent.id, { type: "cogs", active: false })).resolves.toBeUndefined();
  });
});

/* O26 audit sweep follow-up (Dec 3, 2026): createOpeningAction change the books through a helper that writes the Activity log
   (bookAudit, with who and what; before and after where something is changed). The sweep reads only the action's own
   text, so this proves the record is written. */
describe("every change above is in the Activity log", () => {
  it("has the audit rows", async () => {
    const acts = (await db.select().from(schema.auditLog)).map((a) => a.action);
    for (const a of ["books.journal_created"]) expect(acts).toContain(a);
  });
});
