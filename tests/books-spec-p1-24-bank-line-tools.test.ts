import { describe, expect, it, vi } from "vitest";

/* Books Spec P1-22, P1-24, P1-26 (Dec 3, 2026): Split, Transfer, Flag for Owner; off to start; every decision audited. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));
vi.mock("next/navigation", () => ({ redirect: (u: string) => { throw new Error(`REDIRECT ${decodeURIComponent(u)}`); } }));
const owner = { userId: null, role: "owner", name: "Owner", phone: "" };
vi.mock("@/lib/auth", async (orig) => ({ ...(await orig<typeof import("@/lib/auth")>()), currentStaff: async () => owner, requireOwner: async () => owner, requireStaff: async () => owner }));

import { eq, like } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { saveSetting } from "@/lib/settings";
import { auditAutoMatched, flagLine, lineToolsOn, splitLine, transferLine, transferPairs } from "@/lib/bank-line-tools";

const line = async (account: string, lineDate: string, amountCents: number, description = "LINE") =>
  (await db.insert(schema.bookBankLines).values({ account, lineDate, amountCents, description }).returning())[0];
const get = async (id: number) => (await db.select().from(schema.bookBankLines).where(eq(schema.bookBankLines.id, id)))[0];
const audits = async (a: string) => db.select().from(schema.auditLog).where(like(schema.auditLog.action, `books.${a}`));

describe("Books Spec P1-24: bank line tools", () => {
  it("off to start: the actions refuse", async () => {
    expect(await lineToolsOn()).toBe(false);
    const { flagLineAction } = await import("@/app/admin/(app)/bookkeeping/actions");
    const f = new FormData();
    f.set("id", "1");
    f.set("question", "What is this?");
    await expect(flagLineAction(f)).rejects.toThrow(/Turn on Bank Line Tools/);
  });
  it("flag: the line stays waiting with the question, and shows in money exceptions", async () => {
    await saveSetting("booksBankLineTools", "on");
    const l = await line("bank", "2026-11-02", -1234, "UNKNOWN SHOP");
    await expect(flagLine(l.id, "  ", null)).rejects.toThrow(/question/);
    await flagLine(l.id, "What is this?", null);
    expect(await get(l.id)).toMatchObject({ status: "unmatched", matchNote: "Flagged for the Owner: What is this?" });
    expect(await audits("line_flagged")).toHaveLength(1);
    const { moneyExceptions } = await import("@/lib/money-exceptions");
    expect((await moneyExceptions("2026-11-10")).filter((x) => x.kind === "flagged").map((x) => x.label)).toEqual(["Flagged for the Owner: What is this?: UNKNOWN SHOP"]);
  });
  it("transfer: pairs are suggested; both lines settle together, no income or expense added", async () => {
    const out = await line("bank", "2026-11-05", -50000, "CARD PAYMENT");
    const inn = await line("card", "2026-11-06", 50000, "PAYMENT THANK YOU");
    await line("card", "2026-11-30", 50000, "TOO LATE");
    const pairs = await transferPairs(5);
    expect(pairs.get(out.id)).toBe(inn.id);
    expect(pairs.get(inn.id)).toBe(out.id);
    const entriesBefore = (await db.select().from(schema.bookEntries)).length;
    await expect(transferLine(out.id, (await line("bank", "2026-11-05", 50000)).id, null)).rejects.toThrow(/other account/);
    await transferLine(out.id, inn.id, null);
    expect((await get(out.id)).status).toBe("ignored");
    expect((await get(inn.id)).status).toBe("ignored");
    expect((await db.select().from(schema.bookEntries)).length).toBe(entriesBefore);
    await expect(transferLine(out.id, null, null)).rejects.toThrow(/already/);
    expect(await audits("line_transfer")).toHaveLength(1);
  });
  it("split: the parts must add up; each part is an entry", async () => {
    const l = await line("card", "2026-11-08", -10000, "HARDWARE STORE");
    await expect(splitLine(l.id, [{ category: "Supplies", cents: 6000 }], null)).rejects.toThrow(/at least two/);
    await expect(splitLine(l.id, [{ category: "Supplies", cents: 6000 }, { category: "Repairs", cents: 3000 }], null)).rejects.toThrow(/add up to 90\.00; the line is 100\.00/);
    const ids = await splitLine(l.id, [{ category: "Supplies", cents: 6000 }, { category: "Repairs", cents: 4000 }], null);
    expect(ids).toHaveLength(2);
    const e = await db.select().from(schema.bookEntries).where(eq(schema.bookEntries.id, ids[0]));
    expect(e[0]).toMatchObject({ kind: "expense", category: "Supplies", amountCents: 6000, method: "card", entryDate: "2026-11-08" });
    expect(await get(l.id)).toMatchObject({ status: "matched", matchedEntryIds: ids });
    await expect(splitLine(l.id, [{ category: "Supplies", cents: 6000 }, { category: "Repairs", cents: 4000 }], null)).rejects.toThrow(/already/);
    expect(await audits("line_split")).toHaveLength(1);
  });
  it("P1-26: automatic matches are logged line by line", async () => {
    const l = await line("bank", "2026-11-20", 777, "X");
    await db.update(schema.bookBankLines).set({ status: "matched", matchedEntryIds: [1], matchNote: "auto" }).where(eq(schema.bookBankLines.id, l.id));
    await auditAutoMatched([l.id], null);
    const a = await audits("line_auto_matched");
    expect(a).toHaveLength(1);
    expect(a[0].entityId).toBe(String(l.id));
  });
});
