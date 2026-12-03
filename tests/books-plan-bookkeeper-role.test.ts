import { describe, expect, it, vi } from "vitest";

/*
 * Website-First p9 (Books plan B6, N8; Dec 3, 2026): the ready-made Bookkeeper role. Not offered to start; Owner only;
 * added once; Books, Books write and Books downloads, and nothing else.
 */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import { db, schema } from "@/lib/db";
import { saveSetting } from "@/lib/settings";
import { addBookkeeperRole, bookkeeperRoleOffered, BookkeeperRoleError } from "@/lib/books-roles";
import { canExportBooks, canUseBooks, canWriteBooks } from "@/lib/books";
import { can } from "@/lib/staff-perms";
import { approveRefundRequest, RefundRequestError } from "@/lib/refund-requests";

describe("Books plan B6: Bookkeeper role", () => {
  it("not offered to start", async () => {
    expect(await bookkeeperRoleOffered()).toBe(false);
    await saveSetting("booksBookkeeperRole", "offered");
    expect(await bookkeeperRoleOffered()).toBe(true);
  });

  it("only the Owner adds it, and only once", async () => {
    await expect(addBookkeeperRole({ role: "secretary", userId: null })).rejects.toBeInstanceOf(BookkeeperRoleError);
    const a = await addBookkeeperRole({ role: "owner", userId: null });
    expect(a.added).toBe(true);
    const b = await addBookkeeperRole({ role: "owner", userId: null });
    expect(b).toMatchObject({ added: false, role: { id: a.role.id } });
  });

  it("a person with it can use Books and download, and nothing else", async () => {
    const [role] = await db.select().from(schema.staffRoles).where((await import("drizzle-orm")).eq(schema.staffRoles.name, "Bookkeeper"));
    const [u] = await db.insert(schema.adminUsers).values({ email: "books@example.com", name: "Books", phone: "8455550199", role: "secretary", roleId: role.id } as never).returning();
    const s = { role: "secretary" as const, userId: u.id };
    expect(await canUseBooks(s)).toBe(true);
    expect(await canWriteBooks(s)).toBe(true);
    expect(await canExportBooks(s)).toBe(true);
    for (const k of ["refunds", "action:charge", "action:correctPayment", "action:prices", "action:manageStaff", "action:manageRoles", "/admin/owner-settings", "/admin/staff", "/admin/orders", "/admin/customers", "/admin/pos", "/admin/phone/settings"]) expect(await can(s, k)).toBe(false);
    await expect(approveRefundRequest(1, s)).rejects.toBeInstanceOf(RefundRequestError);
  });
});
