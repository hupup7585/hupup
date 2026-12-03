import { eq, sql } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { BooksError, assertNoCardNumber, bookAudit } from "@/lib/books";

/**
 * Books Spec (Abraham, Dec 3, 2026) P4-16 to P4-18: consumable supplies (cleaning supplies, stakes, tickets, cups),
 * kept apart from rental equipment. Books Options, "Supplies Stock": "" (today) not shown; "on": Equipment shows the
 * supplies with on hand, reserved, available, damaged and the reorder point, a low-stock flag (and an Overview
 * reminder), and each movement. Moves are kept for good. On hand never goes below zero unless the Owner overrides
 * with a reason (P4-18). Nothing is bought or ordered by itself.
 *  - received (+), used (-), damaged (-, counted apart), reserved and released (for a booking; they change available,
 *    not on hand), counted (a stock count: sets on hand to the number counted, with a reason).
 */
export async function suppliesOn(): Promise<boolean> {
  return (await (await import("@/lib/books-options")).booksOptionNow("booksSupplies")) === "on";
}

export const MOVE_KINDS = ["received", "used", "damaged", "reserved", "released", "counted"] as const;
export type MoveKind = (typeof MOVE_KINDS)[number];

export async function addSupply(name: string, unit: string, reorderAt: number, userId: number | null) {
  const n = name.trim();
  if (!n) throw new BooksError("Enter the supply's name.");
  assertNoCardNumber(n, unit); // Books audit (Dec 3, 2026): never a card number
  if (!Number.isInteger(reorderAt) || reorderAt < 0 || reorderAt > 1_000_000) throw new BooksError("Enter the reorder point as a whole number (0 for none).");
  const [dup] = await db.select({ id: schema.bookSupplies.id }).from(schema.bookSupplies).where(sql`lower(${schema.bookSupplies.name}) = lower(${n})`);
  if (dup) throw new BooksError(`${n} is already on the list.`);
  const [s] = await db.insert(schema.bookSupplies).values({ name: n.slice(0, 120), unit: unit.trim().slice(0, 30) || "each", reorderAt, createdBy: userId }).returning();
  await bookAudit(userId, "supply_added", "book_supply", s.id, { name: s.name, unit: s.unit, reorderAt });
  return s;
}

export type SupplyStock = { id: number; name: string; unit: string; reorderAt: number; onHand: number; reserved: number; available: number; damaged: number; low: boolean };

export async function stockFor(supplyId: number, exec: Pick<typeof db, "select"> = db) {
  const moves = await exec.select().from(schema.bookSupplyMoves).where(eq(schema.bookSupplyMoves.supplyId, supplyId)).orderBy(schema.bookSupplyMoves.id);
  let onHand = 0, reserved = 0, damaged = 0;
  for (const m of moves) {
    if (m.kind === "received") onHand += m.qty;
    else if (m.kind === "used") onHand -= m.qty;
    else if (m.kind === "damaged") { onHand -= m.qty; damaged += m.qty; }
    else if (m.kind === "reserved") reserved += m.qty;
    else if (m.kind === "released") reserved -= m.qty;
    else if (m.kind === "counted") onHand = m.qty;
  }
  return { onHand, reserved: Math.max(0, reserved), damaged, available: onHand - Math.max(0, reserved) };
}

export async function supplyStock(): Promise<SupplyStock[]> {
  const out: SupplyStock[] = [];
  for (const s of await db.select().from(schema.bookSupplies).where(eq(schema.bookSupplies.active, true)).orderBy(schema.bookSupplies.name)) {
    const st = await stockFor(s.id);
    out.push({ id: s.id, name: s.name, unit: s.unit, reorderAt: s.reorderAt, ...st, low: s.reorderAt > 0 && st.available <= s.reorderAt });
  }
  return out;
}

export async function moveSupply(input: { supplyId: number; kind: string; qty: number; reason?: string | null; orderId?: number | null; override?: boolean }, staff: { role: string; userId: number | null }) {
  if (!(MOVE_KINDS as readonly string[]).includes(input.kind)) throw new BooksError("Choose what happened.");
  if (!Number.isInteger(input.qty) || input.qty < (input.kind === "counted" ? 0 : 1) || input.qty > 1_000_000) throw new BooksError("Enter the quantity as a whole number.");
  const reason = input.reason?.trim() ?? "";
  assertNoCardNumber(reason); // Books audit (Dec 3, 2026): never a card number in the reason
  if ((input.kind === "counted" || input.kind === "damaged") && !reason) throw new BooksError("Write the reason.");
  return db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${"supply:" + input.supplyId}))`);
    const [s] = await tx.select().from(schema.bookSupplies).where(eq(schema.bookSupplies.id, input.supplyId));
    if (!s || !s.active) throw new BooksError("Supply not found.");
    const st = await stockFor(s.id, tx);
    const takesOut = input.kind === "used" || input.kind === "damaged";
    const after = takesOut ? st.onHand - input.qty : st.onHand;
    if (input.kind === "released" && input.qty > st.reserved) throw new BooksError(`Only ${st.reserved} ${s.unit} are reserved.`);
    let override = false;
    if (takesOut && after < 0) {
      if (!input.override) throw new BooksError(`That would leave ${after} ${s.unit} on hand. Only the Owner can go below zero, with a reason.`);
      if (staff.role !== "owner") throw new BooksError("Only the Owner can take stock below zero.");
      if (!reason) throw new BooksError("Write why the stock goes below zero.");
      override = true;
    }
    const [m] = await tx.insert(schema.bookSupplyMoves).values({ supplyId: s.id, kind: input.kind, qty: input.qty, reason: reason.slice(0, 300) || null, orderId: input.orderId ?? null, override, createdBy: staff.userId }).returning();
    await tx.insert(schema.auditLog).values({ userId: staff.userId, action: "books.supply_moved", entityType: "book_supply", entityId: String(s.id), after: { kind: input.kind, qty: input.qty, reason: reason || null, override } });
    return m;
  });
}

/** Overview reminders: supplies at or below their reorder point (nothing is ordered by itself). */
export async function lowStockReminders(today: string) {
  if (!(await suppliesOn())) return [];
  return (await supplyStock()).filter((s) => s.low).map((s) => ({ due: today, label: `Low stock: ${s.name} (${s.available} ${s.unit} available, reorder at ${s.reorderAt}); order it yourself`, overdue: false }));
}
