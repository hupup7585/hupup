import { and, asc, desc, eq, inArray, isNull, or } from "drizzle-orm";
import { randomUUID } from "node:crypto";
import { db, schema } from "@/lib/db";

/**
 * New plan, Abraham's list of Dec 3, 2026, 2:52 PM ET (Admin): order extras, each behind its own Admin switch (all Off =
 * the order page exactly as today). Staff only; nothing here reaches a customer and nothing changes a price or a payment.
 * - A317 / A522 a staff notes thread on the order (orderThreadOn)
 * - A318 files on the order; A319 a file that came with a text, added to the order; A477 files on the customer that
 *   show again on their later orders (recordFilesOn; Cloudflare R2 inside the free 10 GB, the same stop as photos)
 * - A324 color-coded checklist on the order (orderChecklistOn)
 * - A331 mark an order lost with a reason (orderLostOn; the order's status is not changed)
 * - A314 a project coordinator and project name across many orders (orderCoordinatorOn)
 */
type St = Record<string, unknown> | null | undefined;
const on = (st: St, k: string) => st?.[k] === true;
export const orderThreadOn = (st: St) => on(st, "orderThreadOn");
export const recordFilesOn = (st: St) => on(st, "recordFilesOn");
export const orderChecklistOn = (st: St) => on(st, "orderChecklistOn");
export const orderLostOn = (st: St) => on(st, "orderLostOn");
export const orderCoordinatorOn = (st: St) => on(st, "orderCoordinatorOn");
export const anyExtrasOn = (st: St) => [orderThreadOn, recordFilesOn, orderChecklistOn, orderLostOn, orderCoordinatorOn].some((f) => f(st));

export class ExtrasError extends Error {}
type Who = { userId: number | null };
const audit = (who: Who, action: string, orderId: number, before: unknown, after: unknown) =>
  db.insert(schema.auditLog).values({ userId: who.userId, action, entityType: "order", entityId: String(orderId), before: before as never, after: after as never });

/* ------------------------------------------------------------------ notes thread (A317 / A522) */
export const NOTE_MAX = 1000;
export async function addThreadNote(orderId: number, body: unknown, who: Who): Promise<void> {
  const text = String(body ?? "").trim();
  if (!text) throw new ExtrasError("Type a note first.");
  if (text.length > NOTE_MAX) throw new ExtrasError(`A note can be up to ${NOTE_MAX} letters.`);
  await db.insert(schema.orderNotesThread).values({ orderId, userId: who.userId, body: text });
  await audit(who, "order.thread_note", orderId, null, { body: text });
}
export async function threadFor(orderId: number) {
  return db
    .select({ id: schema.orderNotesThread.id, body: schema.orderNotesThread.body, at: schema.orderNotesThread.createdAt, name: schema.adminUsers.name })
    .from(schema.orderNotesThread)
    .leftJoin(schema.adminUsers, eq(schema.adminUsers.id, schema.orderNotesThread.userId))
    .where(eq(schema.orderNotesThread.orderId, orderId))
    .orderBy(asc(schema.orderNotesThread.createdAt), asc(schema.orderNotesThread.id));
}

/* ------------------------------------------------------------------ extras row */
export type Extras = typeof schema.orderExtras.$inferSelect;
export async function extrasOf(orderId: number): Promise<Extras> {
  const [e] = await db.select().from(schema.orderExtras).where(eq(schema.orderExtras.orderId, orderId)).limit(1);
  return e ?? { orderId, coordinatorId: null, project: null, lostAt: null, lostReason: null, checklist: [], archivedAt: null, archivedBy: null, offInvoiceLines: [], hideGroup: {}, updatedAt: new Date(0) };
}
async function saveExtras(orderId: number, patch: Partial<Extras>): Promise<void> {
  const cur = await extrasOf(orderId);
  const row = { ...cur, ...patch, orderId, updatedAt: new Date() };
  await db.insert(schema.orderExtras).values(row).onConflictDoUpdate({ target: schema.orderExtras.orderId, set: row });
}

/* ------------------------------------------------------------------ checklist (A324) */
export const CHECK_COLORS = { red: "Red", yellow: "Yellow", green: "Green", blue: "Blue", gray: "Gray" } as const;
export type CheckColor = keyof typeof CHECK_COLORS;
const colorOf = (v: unknown): CheckColor => (typeof v === "string" && Object.hasOwn(CHECK_COLORS, v) ? (v as CheckColor) : "gray");
export async function addCheck(orderId: number, text: unknown, color: unknown, who: Who) {
  const t = String(text ?? "").trim().slice(0, 120);
  if (!t) throw new ExtrasError("Type the to-do first.");
  const cur = await extrasOf(orderId);
  if (cur.checklist.length >= 30) throw new ExtrasError("Up to 30 to-dos on one order.");
  const next = [...cur.checklist, { text: t, color: colorOf(color), done: false }];
  await saveExtras(orderId, { checklist: next });
  await audit(who, "order.checklist", orderId, cur.checklist, next);
}
export async function toggleCheck(orderId: number, index: number, who: Who) {
  const cur = await extrasOf(orderId);
  if (!Number.isInteger(index) || index < 0 || index >= cur.checklist.length) throw new ExtrasError("That to-do is not on this order.");
  const next = cur.checklist.map((c, i) => (i === index ? { ...c, done: !c.done } : c));
  await saveExtras(orderId, { checklist: next });
  await audit(who, "order.checklist", orderId, cur.checklist, next);
}

/* ------------------------------------------------------------------ lost (A331) */
export async function setLost(orderId: number, lost: boolean, reason: unknown, who: Who) {
  const cur = await extrasOf(orderId);
  const why = String(reason ?? "").trim().slice(0, 300);
  if (lost && !why) throw new ExtrasError("Please give a reason (for example: booked elsewhere, price, date taken).");
  const next = lost ? { lostAt: cur.lostAt ?? new Date(), lostReason: why } : { lostAt: null, lostReason: null };
  await saveExtras(orderId, next);
  await audit(who, lost ? "order.lost" : "order.lost_undone", orderId, { lost: !!cur.lostAt, reason: cur.lostReason }, { lost, reason: lost ? why : null });
}

/* ------------------------------------------------------------------ coordinator (A314) */
export async function setCoordinator(orderId: number, coordinatorId: number | null, project: unknown, who: Who) {
  const cur = await extrasOf(orderId);
  if (coordinatorId !== null) {
    const [u] = await db.select({ id: schema.adminUsers.id }).from(schema.adminUsers).where(and(eq(schema.adminUsers.id, coordinatorId), eq(schema.adminUsers.active, true))).limit(1);
    if (!u) throw new ExtrasError("Choose a staff member from the list.");
  }
  const p = String(project ?? "").trim().slice(0, 80) || null;
  if (cur.coordinatorId === coordinatorId && cur.project === p) return false;
  await saveExtras(orderId, { coordinatorId, project: p });
  await audit(who, "order.coordinator", orderId, { coordinatorId: cur.coordinatorId, project: cur.project }, { coordinatorId, project: p });
  return true;
}
/** Orders in one project (A314), for the order page and the Orders list filter. */
export async function ordersInProject(project: string): Promise<number[]> {
  return (await db.select({ id: schema.orderExtras.orderId }).from(schema.orderExtras).where(eq(schema.orderExtras.project, project))).map((r) => r.id);
}
export async function extrasFor(ids: number[]): Promise<Map<number, Extras>> {
  if (!ids.length) return new Map();
  return new Map((await db.select().from(schema.orderExtras).where(inArray(schema.orderExtras.orderId, ids))).map((e) => [e.orderId, e]));
}

/* ------------------------------------------------------------------ files (A318 / A319 / A477) */
export const FILE_MAX_BYTES = 8 * 1024 * 1024;
const ALLOWED = new Set(["application/pdf", "image/jpeg", "image/png", "image/webp", "image/gif", "text/plain", "application/vnd.openxmlformats-officedocument.wordprocessingml.document", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"]);
export type Put = (key: string, data: Uint8Array, type: string) => Promise<unknown>;

export async function addRecordFile(
  entity: { type: "order" | "customer"; id: number },
  file: { name: string; type: string; data: Uint8Array },
  who: Who,
  opts: { reuse?: boolean; put?: Put; used?: () => Promise<number> } = {},
): Promise<number> {
  if (!file.data.length) throw new ExtrasError("Choose a file first.");
  if (file.data.length > FILE_MAX_BYTES) throw new ExtrasError("A file can be up to 8 MB.");
  if (!ALLOWED.has(file.type)) throw new ExtrasError("Only printable files, pictures, text, Word or Excel files.");
  const r2 = await import("@/lib/r2");
  const used = await (opts.used ?? r2.r2Used)();
  if (used + file.data.length > r2.R2_STOP_BYTES) throw new ExtrasError("File storage is almost at the free limit, so new files are paused. Nothing is ever charged.");
  const key = `record-files/${entity.type}/${entity.id}/${randomUUID()}`;
  await (opts.put ?? r2.r2Put)(key, file.data, file.type);
  const name = String(file.name || "file").replace(/[\r\n"\\/]/g, "_").slice(0, 120);
  const [row] = await db.insert(schema.recordFiles).values({ entityType: entity.type, entityId: entity.id, r2Key: key, name, contentType: file.type, sizeBytes: file.data.length, reuse: entity.type === "customer" && opts.reuse === true, source: "upload", uploadedBy: who.userId }).returning({ id: schema.recordFiles.id });
  await db.insert(schema.auditLog).values({ userId: who.userId, action: `${entity.type}.file_added`, entityType: entity.type, entityId: String(entity.id), after: { fileId: row.id, name, size: file.data.length } });
  return row.id;
}

/** A319: a file that came with a text (already in R2) is added to the order; nothing is copied or stored twice. */
export async function attachTextFile(orderId: number, messageFileId: number, who: Who): Promise<number> {
  const [f] = await db.select().from(schema.messageFiles).where(eq(schema.messageFiles.id, messageFileId)).limit(1);
  if (!f) throw new ExtrasError("That file was not found.");
  const [dup] = await db.select({ id: schema.recordFiles.id }).from(schema.recordFiles).where(and(eq(schema.recordFiles.entityType, "order"), eq(schema.recordFiles.entityId, orderId), eq(schema.recordFiles.r2Key, f.storageKey), isNull(schema.recordFiles.removedAt))).limit(1);
  if (dup) return dup.id;
  const [row] = await db.insert(schema.recordFiles).values({ entityType: "order", entityId: orderId, r2Key: f.storageKey, name: f.fileName ?? "file from a text", contentType: f.contentType, sizeBytes: 0, source: "text", uploadedBy: who.userId }).returning({ id: schema.recordFiles.id });
  await audit(who, "order.file_added", orderId, null, { fileId: row.id, fromText: messageFileId });
  return row.id;
}

/** Removed from the list (kept in storage and in the history); never deleted. */
export async function removeRecordFile(fileId: number, who: Who): Promise<void> {
  const [f] = await db.select().from(schema.recordFiles).where(eq(schema.recordFiles.id, fileId)).limit(1);
  if (!f || f.removedAt) throw new ExtrasError("That file was not found.");
  await db.update(schema.recordFiles).set({ removedAt: new Date(), removedBy: who.userId }).where(eq(schema.recordFiles.id, fileId));
  await db.insert(schema.auditLog).values({ userId: who.userId, action: `${f.entityType}.file_removed`, entityType: f.entityType, entityId: String(f.entityId), before: { fileId, name: f.name } });
}

/** The order's own files, then the customer's files marked to show again on every order (A477). */
export async function filesForOrder(orderId: number, customerId: number | null) {
  const own = and(eq(schema.recordFiles.entityType, "order"), eq(schema.recordFiles.entityId, orderId));
  const cust = customerId ? and(eq(schema.recordFiles.entityType, "customer"), eq(schema.recordFiles.entityId, customerId), eq(schema.recordFiles.reuse, true)) : undefined;
  return db.select().from(schema.recordFiles).where(and(isNull(schema.recordFiles.removedAt), cust ? or(own, cust) : own)).orderBy(desc(schema.recordFiles.createdAt));
}
export async function filesForCustomer(customerId: number) {
  return db.select().from(schema.recordFiles).where(and(eq(schema.recordFiles.entityType, "customer"), eq(schema.recordFiles.entityId, customerId), isNull(schema.recordFiles.removedAt))).orderBy(desc(schema.recordFiles.createdAt));
}
/** A319: files that came with this customer's texts and are not yet on the order. */
export async function textFilesFor(orderId: number, customerId: number | null) {
  if (!customerId) return [];
  const have = new Set((await filesForOrder(orderId, null)).map((f) => f.r2Key));
  const rows = await db.select().from(schema.messageFiles).where(or(eq(schema.messageFiles.orderId, orderId), eq(schema.messageFiles.customerId, customerId))).orderBy(desc(schema.messageFiles.id)).limit(20);
  return rows.filter((r) => !have.has(r.storageKey));
}
