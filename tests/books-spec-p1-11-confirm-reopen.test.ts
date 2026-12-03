import { describe, expect, it, vi } from "vitest";

/* Books Spec P1-11 (Dec 3, 2026): reopening a month or a reconciliation; off to start; "typed" asks for the month or date. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));
vi.mock("next/navigation", () => ({ redirect: (u: string) => { throw new Error(`REDIRECT ${u}`); } }));
const owner = { userId: null, role: "owner", name: "Owner", phone: "" };
vi.mock("@/lib/auth", async (orig) => ({ ...(await orig<typeof import("@/lib/auth")>()), currentStaff: async () => owner, requireOwner: async () => owner, requireStaff: async () => owner }));

import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { saveSetting } from "@/lib/settings";
import { checkTyped, confirmAgainOn, reopenedNotice } from "@/lib/books-confirm";

const form = (o: Record<string, string>) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(o)) f.set(k, v);
  return f;
};
const lock = async (m: string) => (await db.select().from(schema.bookLocks).where(eq(schema.bookLocks.month, m)))[0];
const snap = { lines: [], uncleared: [] };

describe("Books Spec P1-11: confirm again before reopening", () => {
  it("off to start: a reason is enough, as today", async () => {
    expect(await confirmAgainOn()).toBe(false);
    await db.insert(schema.bookLocks).values({ month: "2026-09" });
    const { reopenMonthAction } = await import("@/app/admin/(app)/bookkeeping/gl-actions");
    await reopenMonthAction(form({ month: "2026-09", reason: "fix" })).catch(() => undefined);
    expect((await lock("2026-09")).status).toBe("reopened");
    expect((await reopenedNotice()).map((x) => x.what)).toEqual(["Month 2026-09"]); // the page shows it only with the option on
  });
  it("checkTyped ignores case and spaces, refuses anything else", () => {
    expect(() => checkTyped("2026-10", " 2026-10 ")).not.toThrow();
    expect(() => checkTyped("2026-10", "2026-11")).toThrow(/type 2026-10 exactly/);
    expect(() => checkTyped("2026-10", "")).toThrow();
  });
  it("typed: a month reopens only when its month is typed; the Owner's notice lists it", async () => {
    await saveSetting("booksConfirmAgain", "typed");
    expect(await confirmAgainOn()).toBe(true);
    await db.insert(schema.bookLocks).values({ month: "2026-10" });
    const { reopenMonthAction } = await import("@/app/admin/(app)/bookkeeping/gl-actions");
    await reopenMonthAction(form({ month: "2026-10", reason: "fix" })).catch(() => undefined);
    expect((await lock("2026-10")).status).toBe("locked");
    await reopenMonthAction(form({ month: "2026-10", reason: "fix", typed: "2026-1" })).catch(() => undefined);
    expect((await lock("2026-10")).status).toBe("locked");
    await reopenMonthAction(form({ month: "2026-10", reason: "fix", typed: "2026-10" })).catch(() => undefined);
    expect((await lock("2026-10")).status).toBe("reopened");
    const n = await reopenedNotice();
    expect(n.map((x) => x.what)).toEqual(expect.arrayContaining(["Month 2026-10", "Month 2026-09"]));
    // locking again takes it off the notice
    await reopenMonthAction(form({ month: "2026-10", relock: "1" })).catch(() => undefined);
    expect((await reopenedNotice()).map((x) => x.what)).not.toContain("Month 2026-10");
  });
  it("typed: a reconciliation reopens only when its statement date is typed", async () => {
    const [r] = await db.insert(schema.bookReconciliations).values({ account: "bank", periodFrom: "2026-10-01", statementDate: "2026-10-31", beginningCents: 0, endingCents: 0, linesCents: 0, differenceCents: 0, snapshot: snap } as never).returning();
    const { reopenReconciliationAction } = await import("@/app/admin/(app)/bookkeeping/actions");
    await reopenReconciliationAction(form({ id: String(r.id), reason: "wrong line" })).catch(() => undefined);
    const st = async () => (await db.select().from(schema.bookReconciliations).where(eq(schema.bookReconciliations.id, r.id)))[0].status;
    expect(await st()).toBe("completed");
    await reopenReconciliationAction(form({ id: String(r.id), reason: "wrong line", typed: "2026-10-31" })).catch(() => undefined);
    expect(await st()).toBe("reopened");
    expect((await reopenedNotice()).map((x) => x.what)).toContain("Statement 2026-10-31");
  });
  it("the page shows the typed box and the notice only with the option on, for the Owner", async () => {
    const { readFileSync } = await import("node:fs");
    const page = readFileSync("src/app/admin/(app)/bookkeeping/page.tsx", "utf8");
    expect(page).toMatch(/confirmTyped && <input name="typed"[^>]*l\.month/);
    expect(page).toMatch(/confirmTyped && <input name="typed"[^>]*r\.statementDate/);
    expect(page).toMatch(/staff\.role === "owner" && <ReopenedNotice \/>/);
  });
});
