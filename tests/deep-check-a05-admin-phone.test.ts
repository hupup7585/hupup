import { describe, expect, it, vi } from "vitest";

/* Deep check A-05 (Abraham, Dec 2, 2026, 8:40 PM ET): the Owner's phone saved in Vercel (ADMIN_PHONE) signed in as Owner
   even after the Owner account had another phone, and made a second Owner account. Now it only starts the very first
   Owner account; once one exists it is refused like any unknown number, and the refusal is in the Activity log. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("next/headers", () => ({ headers: async () => new Headers({ "x-forwarded-for": "1.2.3.4", "user-agent": "UA" }), cookies: async () => ({ get: () => undefined, set: () => undefined, delete: () => undefined }) }));

import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { staffForPhone } from "@/lib/auth";

describe("A-05: ADMIN_PHONE never makes a second Owner", () => {
  it("before any Owner account exists, ADMIN_PHONE is the Owner (first sign-in)", async () => {
    process.env.ADMIN_PHONE = "+18455550501";
    expect(await staffForPhone("+18455550501")).toMatchObject({ userId: null, role: "owner" });
  });
  it("once an Owner account has another phone, the old ADMIN_PHONE gets the generic answer and is logged", async () => {
    await db.insert(schema.adminUsers).values({ name: "Owner A05", phone: "+18455550502", role: "owner", active: true });
    expect(await staffForPhone("+18455550501")).toBeNull();
    const rows = await db.select().from(schema.auditLog).where(eq(schema.auditLog.action, "login.admin_phone_refused"));
    expect(rows.length).toBe(1);
    expect(await db.select().from(schema.adminUsers).where(eq(schema.adminUsers.phone, "+18455550501"))).toHaveLength(0);
  });
  it("the Owner account's own phone still signs in as the Owner", async () => {
    expect(await staffForPhone("+18455550502")).toMatchObject({ role: "owner" });
  });
});
