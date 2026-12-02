import { sql } from "drizzle-orm";

/**
 * Item 45 (new plan, Abraham, Dec 2, 2026): the order number. An order's number is 1000 + its id (src/lib/order-number.ts),
 * so the next number is set by moving the orders counter. It can only go up: a number never goes back or repeats, so
 * payments, payment links and records stay matched to the right order (locked, rule R7). The prefix is kept here; it
 * shows nowhere until Claude connects it and Abraham approves how customers see it (ORDER_PREFIX_CONNECTED).
 */
export const ORDER_PREFIX_CONNECTED = false;
export const ORDER_NUMBER_OFFSET = 1000;
export const MAX_ORDER_NUMBER = 99_999_999;
type Exec = { execute: (q: ReturnType<typeof sql>) => Promise<{ rows: unknown[] }> };

/** The number the next new order gets, and the lowest number it may be set to (one past the highest used). */
export async function nextOrderNumber(exec: Exec): Promise<{ next: number; lowest: number }> {
  const seq = (await exec.execute(sql`SELECT last_value, is_called FROM orders_id_seq`)).rows[0] as { last_value: string | number; is_called: boolean };
  const maxId = Number(((await exec.execute(sql`SELECT COALESCE(MAX(id), 0) AS m FROM orders`)).rows[0] as { m: string | number }).m);
  const nextId = Number(seq.last_value) + (seq.is_called ? 1 : 0);
  return { next: ORDER_NUMBER_OFFSET + Math.max(nextId, maxId + 1), lowest: ORDER_NUMBER_OFFSET + maxId + 1 };
}

/** A jump bigger than this must be confirmed: the number never goes back, so a typo could not be undone. */
export const BIG_JUMP = 1000;

/** Moves the counter so the next new order gets `number`. Refused when lower than the next number today, and a jump of
 *  more than BIG_JUMP needs `confirmed`. */
export async function setNextOrderNumber(exec: Exec, number: number, confirmed = false): Promise<{ ok: boolean; message: string; before?: number; needsConfirm?: boolean }> {
  if (!Number.isInteger(number) || number > MAX_ORDER_NUMBER) return { ok: false, message: `The next order number is a whole number up to ${MAX_ORDER_NUMBER}.` };
  const { next } = await nextOrderNumber(exec);
  if (number < next) return { ok: false, message: `The next order number can only go up (it is ${next} now), so a number is never used twice.` };
  if (number === next) return { ok: true, message: "No changes.", before: next };
  if (number - next > BIG_JUMP && !confirmed) return { ok: false, needsConfirm: true, message: `That skips ${(number - next).toLocaleString("en-US")} numbers (from ${next} to ${number}) and can never be undone. Press Save again to confirm.` };
  await exec.execute(sql`SELECT setval('orders_id_seq', ${number - ORDER_NUMBER_OFFSET - 1}, true)`);
  return { ok: true, message: `The next new order will be number ${number}.`, before: next };
}

export const cleanPrefix = (v: unknown) => String(v ?? "").trim().toUpperCase().replace(/[^A-Z0-9-]/g, "").slice(0, 6);
