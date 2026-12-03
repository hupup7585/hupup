import { describe, expect, it, vi } from "vitest";

/* Books deep check B-19 (Dec 3, 2026): the activity log is append-only. DELETE is refused; a Books line is never
   changed; the "only once" claims live in action_claims, and double-press protection still works through it. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import { eq, sql } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { claimKey, releaseClaim } from "@/lib/action-claims";
import { makeOnce } from "@/lib/invoices";

describe("the activity log is append-only", () => {
  it("DELETE is refused; a Books line is never changed; other sections' pending rows still update", async () => {
    const start = (await db.select().from(schema.auditLog)).length;
    const [b] = await db.insert(schema.auditLog).values({ action: "books.export", entityType: "report", entityId: "ledger", after: {} }).returning();
    const [o] = await db.insert(schema.auditLog).values({ action: "text_alerts.signup", entityType: "signup", entityId: "1", after: { pending: true } }).returning();
    await expect(db.delete(schema.auditLog).where(eq(schema.auditLog.id, b.id))).rejects.toThrow();
    await expect(db.delete(schema.auditLog).where(eq(schema.auditLog.id, o.id))).rejects.toThrow();
    await expect(db.update(schema.auditLog).set({ after: { changed: true } }).where(eq(schema.auditLog.id, b.id))).rejects.toThrow();
    await db.update(schema.auditLog).set({ after: { pending: false } }).where(eq(schema.auditLog.id, o.id));
    expect((await db.select().from(schema.auditLog).where(eq(schema.auditLog.id, o.id)))[0].after).toEqual({ pending: false });
    expect((await db.select().from(schema.auditLog)).length).toBe(start + 2);
  });

  it("a claim holds for its seconds, can be let go, and expires", async () => {
    const t0 = new Date("2027-01-01T12:00:00Z");
    const a = await db.transaction((tx) => claimKey(tx, "k1", 15, t0));
    expect(a).toBeGreaterThan(0);
    expect(await db.transaction((tx) => claimKey(tx, "k1", 15, new Date(t0.getTime() + 5000)))).toBeNull();
    expect(await db.transaction((tx) => claimKey(tx, "k1", 15, new Date(t0.getTime() + 16_000)))).toBeGreaterThan(0);
    const b = await db.transaction((tx) => claimKey(tx, "k2", 15, t0));
    await releaseClaim(b!);
    expect(await db.transaction((tx) => claimKey(tx, "k2", 15, t0))).toBeGreaterThan(0);
  });

  it("a button pressed twice still makes one; a failed try lets the retry through; nothing goes in the activity log", async () => {
    const before = (await db.select().from(schema.auditLog)).length;
    let made = 0;
    expect(await makeOnce("invoice-from-order-1", 30, null, async () => ++made)).toBe(1);
    await expect(makeOnce("invoice-from-order-1", 30, null, async () => ++made)).rejects.toThrow("pressed twice");
    await expect(makeOnce("invoice-from-order-2", 30, null, async () => { throw new Error("refused"); })).rejects.toThrow("refused");
    expect(await makeOnce("invoice-from-order-2", 30, null, async () => ++made)).toBe(2);
    expect((await db.select().from(schema.auditLog)).length).toBe(before);
    expect(Number(((await db.execute(sql`SELECT count(*)::int AS n FROM action_claims WHERE key LIKE 'books.make:%'`)).rows[0] as { n: number }).n)).toBe(2);
  });
});
