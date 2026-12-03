import { beforeAll, describe, expect, it, vi } from "vitest";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";

/* New plan Main, WF-18 + WF-25 (checklist item 7): dated availability blocks with reason and audit. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));

import { and, eq, inArray } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { saveSetting } from "@/lib/settings";
import { checkBookable, getUsage } from "@/lib/availability";
import { createOrderWithItems, reserveItem } from "@/lib/orders";
import { addBlock, blockedQty, endBlock, listBlocks } from "@/lib/availability-blocks";

const OWNER = { userId: 7 };
let cat = 0;
let bounce = 0;
const next = (d: string) => {
  const t = new Date(`${d}T00:00:00Z`);
  t.setUTCDate(t.getUTCDate() + 1);
  return t.toISOString().slice(0, 10);
};
/** Units free on one day (a one-day rental of that day). */
const freeOn = (pid: number, qty: number, d: string) => checkBookable(pid, qty, d, db, next(d));
const book = (pid: number, d: string) => reserveItem({ orderId: null, productId: pid, qty: 1, eventDate: d, pickupDate: next(d), channel: "POS", status: "CONFIRMED" });
const setOn = (on: boolean) => saveSetting("availabilityBlocksOn", on, null, "test");
const cancelAll = async (pids: number[]) => {
  const ids = (await db.select({ id: schema.orderItems.orderId }).from(schema.orderItems).where(inArray(schema.orderItems.productId, pids))).map((r) => r.id);
  if (ids.length) await db.update(schema.orders).set({ status: "CANCELLED" }).where(inArray(schema.orders.id, ids));
};

beforeAll(async () => {
  cat = (await db.insert(schema.categories).values({ name: "Jumping Balloons", ivrDigit: 1, sortOrder: 1, active: true }).returning())[0].id;
  bounce = (await db.insert(schema.products).values({ categoryId: cat, name: "Castle Bouncer", priceCents: 12000, quantity: 2, active: true }).returning())[0].id;
});

describe("switch Off (today): a block row changes nothing", () => {
  it("availability and booking are exactly as with no row", async () => {
    const days = ["2027-12-09", "2027-12-10", "2027-12-11", "2027-12-12", "2027-12-13"];
    const before = await Promise.all(days.map((d) => freeOn(bounce, 2, d)));
    const usageBefore = await getUsage("2027-12-09", "2027-12-13", [bounce]);
    const b = await addBlock({ productId: bounce, qty: 2, startDate: "2027-12-10", endDate: "2027-12-12", reason: "torn seam" }, OWNER);
    expect(await Promise.all(days.map((d) => freeOn(bounce, 2, d)))).toEqual(before);
    expect(before).toEqual([2, 2, 2, 2, 2]);
    expect(await getUsage("2027-12-09", "2027-12-13", [bounce])).toEqual(usageBefore);
    // both units can still be booked, as today
    const r = await createOrderWithItems({ items: [{ productId: bounce, qty: 2 }], eventDate: "2027-12-11", pickupDate: "2027-12-12", channel: "POS", status: "CONFIRMED" });
    expect(r.ok).toBe(true);
    await cancelAll([bounce]);
    await endBlock(b.id, OWNER, "test row");
  });
});

describe("switch On", () => {
  it("block 1 of 2 units Dec 10-12, 2027 (torn seam): those days show 1, Dec 9 and 13 show 2", async () => {
    await setOn(true);
    const b = await addBlock({ productId: bounce, qty: 1, startDate: "2027-12-10", endDate: "2027-12-12", reason: "torn seam" }, OWNER);
    expect(await freeOn(bounce, 2, "2027-12-09")).toBe(2);
    expect(await freeOn(bounce, 2, "2027-12-10")).toBe(1);
    expect(await freeOn(bounce, 2, "2027-12-11")).toBe(1);
    expect(await freeOn(bounce, 2, "2027-12-12")).toBe(1);
    expect(await freeOn(bounce, 2, "2027-12-13")).toBe(2);
    expect(await blockedQty(bounce, "2027-12-11")).toBe(1);
    expect(await blockedQty(bounce, "2027-12-13")).toBe(0);
    expect((await getUsage("2027-12-11", "2027-12-11", [bounce])).get(bounce)?.get("2027-12-11")?.blocked).toBe(1);

    // one booking on Dec 11 fits; a second is refused (the locked booking step counts the block)
    const first = await book(bounce, "2027-12-11");
    expect(first.ok).toBe(true);
    const second = await book(bounce, "2027-12-11");
    expect(second.ok).toBe(false);
    if (!second.ok) expect(second.reason).toBe("unavailable");
    const both = await createOrderWithItems({ items: [{ productId: bounce, qty: 1 }], eventDate: "2027-12-11", pickupDate: "2027-12-12", channel: "POS", status: "CONFIRMED" });
    expect(both.ok).toBe(false);
    // Dec 13 still takes two
    expect((await book(bounce, "2027-12-13")).ok).toBe(true);
    expect((await book(bounce, "2027-12-13")).ok).toBe(true);

    // a block can't take a unit a booking already has
    await expect(addBlock({ productId: bounce, qty: 1, startDate: "2027-12-11", endDate: "2027-12-11", reason: "stain" }, OWNER)).rejects.toThrow(
      /Only 0 of Castle Bouncer are free on Saturday, December 11/,
    );

    // ending the block frees the unit again, and the log has the add and the end with who and why
    await endBlock(b.id, { userId: 9 }, "seam fixed");
    expect(await freeOn(bounce, 2, "2027-12-11")).toBe(1); // only the booking now
    expect(await blockedQty(bounce, "2027-12-11")).toBe(0);
    expect((await book(bounce, "2027-12-11")).ok).toBe(true);
    const log = await db.select().from(schema.auditLog).where(and(eq(schema.auditLog.entityType, "availability_block"), eq(schema.auditLog.entityId, String(b.id))));
    const added = log.find((l) => l.action === "availability_block.added");
    const ended = log.find((l) => l.action === "availability_block.ended");
    expect(added).toMatchObject({ userId: 7, after: { qty: 1, startDate: "2027-12-10", endDate: "2027-12-12", reason: "torn seam" } });
    expect(added?.createdAt).toBeInstanceOf(Date);
    expect(ended).toMatchObject({ userId: 9, after: { ended: true, reason: "seam fixed" } });
    // kept, marked ended
    const [row] = await db.select().from(schema.availabilityBlocks).where(eq(schema.availabilityBlocks.id, b.id));
    expect(row.endedAt).toBeInstanceOf(Date);
    expect(row).toMatchObject({ endedBy: 9, endedReason: "seam fixed" });
    await expect(endBlock(b.id, OWNER)).rejects.toThrow("That block has already ended.");
    const listed = await listBlocks(bounce, "2027-12-11", "2027-12-11");
    expect(listed.find((x) => x.id === b.id)?.active).toBe(false);
    await cancelAll([bounce]);
  });

  it("an item in a stock group: a block on one item takes the unit from the whole group", async () => {
    const [a, c] = await db
      .insert(schema.products)
      .values([
        { categoryId: cat, name: "Slide Wet", priceCents: 20000, quantity: 1, active: true, stockGroup: "slide" },
        { categoryId: cat, name: "Slide Dry", priceCents: 18000, quantity: 1, active: true, stockGroup: "slide" },
      ])
      .returning();
    expect(await freeOn(c.id, 1, "2027-12-20")).toBe(1);
    await addBlock({ productId: a.id, qty: 1, startDate: "2027-12-20", endDate: "2027-12-20", reason: "pump broken" }, OWNER);
    expect(await freeOn(a.id, 1, "2027-12-20")).toBe(0);
    expect(await freeOn(c.id, 1, "2027-12-20")).toBe(0);
    expect((await book(c.id, "2027-12-20")).ok).toBe(false);
    expect(await freeOn(c.id, 1, "2027-12-21")).toBe(1);
    // and a group booking already on the day stops a block on the other item
    expect((await book(c.id, "2027-12-22")).ok).toBe(true);
    await expect(addBlock({ productId: a.id, qty: 1, startDate: "2027-12-22", endDate: "2027-12-22", reason: "pump broken" }, OWNER)).rejects.toThrow(/Only 0 of Slide Wet/);
  });

  it("Off again: open blocks stop counting at once and are kept", async () => {
    const b = await addBlock({ productId: bounce, qty: 2, startDate: "2027-12-27", endDate: "2027-12-28", reason: "cleaning" }, OWNER);
    expect(await freeOn(bounce, 2, "2027-12-27")).toBe(0);
    await setOn(false);
    expect(await freeOn(bounce, 2, "2027-12-27")).toBe(2);
    expect((await listBlocks(bounce)).find((x) => x.id === b.id)?.active).toBe(true);
  });
});

describe("plain-English refusals", () => {
  const ok = { productId: 0, qty: 1, startDate: "2027-12-10", endDate: "2027-12-12", reason: "torn seam" };
  it.each([
    [{ endDate: "2027-12-09" }, "The end date can't be before the start date."],
    [{ qty: 3 }, "Castle Bouncer has 2 in total, so you can block 2 or fewer."],
    [{ reason: "   " }, "Please give a reason for the block (for example, torn seam)."],
    [{ qty: 0 }, "Please block at least 1 unit (a whole number)."],
    [{ startDate: "" }, "Please enter a start date."],
    [{ productId: 999999 }, "That item wasn't found."],
  ])("%o", async (change, message) => {
    await expect(addBlock({ ...ok, productId: bounce, ...change }, OWNER)).rejects.toThrow(message);
  });
});

describe("nothing is ever deleted", () => {
  const files = (dir: string): string[] =>
    readdirSync(dir).flatMap((f) => {
      const p = join(dir, f);
      return statSync(p).isDirectory() ? files(p) : /\.(ts|tsx|sql|mjs)$/.test(f) ? [p] : [];
    });
  it("no code deletes block rows", () => {
    for (const f of [...files("src"), ...files("drizzle"), ...files("scripts")]) {
      const t = readFileSync(f, "utf8");
      expect(t, f).not.toMatch(/delete\s*\(\s*(schema\.)?availabilityBlocks\b/);
      expect(t, f).not.toMatch(/DELETE\s+FROM\s+"?availability_blocks/i);
      expect(t, f).not.toMatch(/(DROP|TRUNCATE)\s+(TABLE\s+)?(IF\s+EXISTS\s+)?"?availability_blocks/i);
    }
  });
  it("the Admin actions are Owner only (through the permissions) and only add or end", () => {
    const a = readFileSync("src/app/admin/(app)/availability-blocks/actions.ts", "utf8");
    expect(a.match(/await requireOwner\(PAGE\)/g)?.length).toBe(3);
    expect(a).toContain('const PAGE = "/admin/availability-blocks";');
    expect(a).not.toMatch(/\.delete\(|\bDELETE\b/);
  });
});
