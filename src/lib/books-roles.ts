import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";

/**
 * Website-First p9 (Books plan B6, N8; Dec 3, 2026): a ready-made Bookkeeper role. "Bookkeeping: invoices, payments,
 * expenses, reconciliation and financial reports; no unnecessary operational permissions."
 * Books Options, "Bookkeeper Role": "" (today) not offered; "offered": Bookkeeping, Settings has an Owner button that
 * adds a role named "Bookkeeper" to Staff > Roles with only these ticks. The Owner can change its ticks there like any
 * role, and gives it to a person in Staff. Staff roles belong to Admin; this only adds one role, once.
 * What it does not get: charging cards or recording card payments, refunds (the Owner approves every refund),
 * prices, staff, roles, settings, orders, customers, the phone system.
 */
export const BOOKKEEPER_ROLE_NAME = "Bookkeeper";
export const BOOKKEEPER_PERMS = ["/admin/bookkeeping", "action:booksWrite", "action:booksExport"] as const;

export async function bookkeeperRoleOffered(): Promise<boolean> {
  return (await (await import("@/lib/books-options")).booksOptionNow("booksBookkeeperRole")) === "offered";
}

export class BookkeeperRoleError extends Error {}

/** Adds the role once (Owner only). Returns the role and whether it was added now. */
export async function addBookkeeperRole(s: { role: string; userId: number | null }) {
  if (s.role !== "owner") throw new BookkeeperRoleError("Only the Owner can add roles.");
  const [have] = await db.select().from(schema.staffRoles).where(eq(schema.staffRoles.name, BOOKKEEPER_ROLE_NAME)).limit(1);
  if (have) return { role: have, added: false };
  const [r] = await db.insert(schema.staffRoles).values({ name: BOOKKEEPER_ROLE_NAME, perms: [...BOOKKEEPER_PERMS] }).returning();
  await db.insert(schema.auditLog).values({ userId: s.userId, action: "role.created", entityType: "staff_role", entityId: String(r.id), after: { name: r.name, perms: r.perms, from: "Books, Bookkeeper Role" } });
  return { role: r, added: true };
}
