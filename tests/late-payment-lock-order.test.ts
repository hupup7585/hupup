import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

/* Main's CR-11 audit (Dec 3, 2026): a payment link option (chooseLinkOption) and Edit Order (editOrderItemsInTx) lock
   the same rows. Both now lock the order row first and the stock second, so a customer's tap and a staff edit of the
   same order never stop each other with a Postgres deadlock (the in-memory test database has no deadlocks, so the lock
   order itself is checked). */
const between = (src: string, start: string, end: string) => {
  const a = src.indexOf(start);
  expect(a, start).toBeGreaterThan(-1);
  const b = src.indexOf(end, a + start.length);
  return src.slice(a, b > a ? b : undefined);
};

describe("one lock order for the order row and the stock", () => {
  it("Edit Order: the order, then the stock", () => {
    const fn = between(readFileSync("src/lib/orders.ts", "utf8"), "async function editOrderItemsInTx", "\n}\n");
    const order = fn.indexOf("FOR UPDATE");
    const stock = fn.indexOf("lockStock(tx");
    expect(order).toBeGreaterThan(-1);
    expect(stock).toBeGreaterThan(order);
  });
  it("a payment link option: the order, then the stock (as Edit Order)", () => {
    const fn = between(readFileSync("src/lib/late-payment.ts", "utf8"), "export async function chooseLinkOption", "\n}\n");
    const order = fn.indexOf('eq(schema.orders.id, primaryId)).limit(1).for("update")');
    const stock = fn.indexOf("lockStock(tx, [productId])");
    expect(order).toBeGreaterThan(-1);
    expect(stock).toBeGreaterThan(order);
  });
  it.each([
    ["holdAgain (Check Availability Again)", "export async function holdAgain", 'orderBy(asc(schema.orders.id)).for("update")', "lockStock(tx, pids)"],
    ["claimIfStillFree (a late payment)", "export async function claimIfStillFree", 'eq(schema.orders.id, orderId)).for("update")', "lockStock(tx, pids)"],
    ["confirmAttentionOrder (staff confirm)", "export async function confirmAttentionOrder", 'eq(schema.orders.id, orderId)).limit(1).for("update")', "lockStock(tx, items"],
  ])("%s: the order, then the stock", (_name, start, orderLock, stockLock) => {
    const fn = between(readFileSync("src/lib/late-payment.ts", "utf8"), start, "\n}\n");
    const order = fn.indexOf(orderLock);
    const stock = fn.indexOf(stockLock);
    expect(order).toBeGreaterThan(-1);
    expect(stock).toBeGreaterThan(order);
  });
});
