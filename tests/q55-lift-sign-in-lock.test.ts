import { beforeAll, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";

/* Q55 (Abraham, Dec 1, 2026, 10:32 PM ET): a "Lift Sign-In Lock" button on the Staff page next to the person's name.
   Owner by default, grantable through roles and permissions; shown only while that person is locked; unlocks right away
   and records who lifted it and when. The number of wrong tries before the lock is the Owner's to change. */
const who = vi.hoisted(() => ({ userId: null as number | null, role: "owner" as string, name: "Owner" }));
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));
vi.mock("@/lib/auth", async (orig) => {
  const me = async () => ({ userId: who.userId, role: who.role, name: who.name, phone: "" });
  return { ...(await orig<typeof import("@/lib/auth")>()), requireOwner: me, requireAdmin: me, revokeSessions: async () => undefined };
});

import { db, schema } from "@/lib/db";
import { and, eq } from "drizzle-orm";
import { signInTryLimits } from "@/lib/auth";
import { saveSetting } from "@/lib/settings";
import { liftLockoutAction } from "@/app/admin/(app)/staff/actions";
import { setPersonOverrideAction } from "@/app/admin/(app)/staff/roles-actions";

let leah = 0;
let driver = 0;
beforeAll(async () => {
  [{ id: leah }] = await db.insert(schema.adminUsers).values({ name: "Leah Ll", phone: "+18455550401", role: "secretary" }).returning();
  [{ id: driver }] = await db.insert(schema.adminUsers).values({ name: "Driver Ll", phone: "+18455550402", role: "delivery", failedLogins: 9, lockedUntil: new Date(Date.now() + 3_600_000) }).returning();
});

describe("Q55: Lift Sign-In Lock", () => {
  it("is the Owner's by default and records who lifted it and when", async () => {
    Object.assign(who, { userId: null, role: "owner", name: "Owner" });
    expect((await liftLockoutAction(driver)).ok).toBe(true);
    const [d] = await db.select().from(schema.adminUsers).where(eq(schema.adminUsers.id, driver));
    expect(d.lockedUntil).toBeNull();
    expect(d.failedLogins).toBe(0);
    const [log] = await db.select().from(schema.auditLog).where(and(eq(schema.auditLog.action, "staff.lockout_lifted"), eq(schema.auditLog.entityId, String(driver))));
    expect(log.userId).toBeNull(); // the Owner
    expect(log.createdAt).toBeInstanceOf(Date);
  });
  it("is refused for staff without the permission, and works once the Owner grants it", async () => {
    Object.assign(who, { userId: leah, role: "secretary", name: "Leah" });
    expect((await liftLockoutAction(driver)).ok).toBe(false);
    Object.assign(who, { userId: null, role: "owner", name: "Owner" });
    await setPersonOverrideAction(leah, "action:liftLock", "allow");
    await setPersonOverrideAction(leah, "/admin/staff", "allow");
    Object.assign(who, { userId: leah, role: "secretary", name: "Leah" });
    expect((await liftLockoutAction(driver)).ok).toBe(true);
    const logs = await db.select().from(schema.auditLog).where(and(eq(schema.auditLog.action, "staff.lockout_lifted"), eq(schema.auditLog.entityId, String(driver))));
    expect(logs.some((l) => l.userId === leah)).toBe(true);
  });
  it("lets the Owner change the number of wrong tries (kept within safe limits)", async () => {
    expect(await signInTryLimits()).toEqual({ password: 5, code: 20 });
    await saveSetting("signInPassTries", "7", null);
    await saveSetting("signInCodeTriesPerDay", "30", null);
    expect(await signInTryLimits()).toEqual({ password: 7, code: 30 });
    await saveSetting("signInPassTries", "1", null);
    await saveSetting("signInCodeTriesPerDay", "5000", null);
    expect(await signInTryLimits()).toEqual({ password: 3, code: 100 });
    await saveSetting("signInPassTries", "5", null);
    await saveSetting("signInCodeTriesPerDay", "20", null);
  });
  it("shows the button next to the name only while locked, and who lifted it last", () => {
    const simple = readFileSync("src/app/admin/(app)/staff/SimpleStaff.tsx", "utf8");
    expect(simple).toMatch(/\{u\.locked && \(\s*<button[^>]*data-lift-lock/);
    expect(simple).toContain("Lift Sign-In Lock");
    const page = readFileSync("src/app/admin/(app)/staff/page.tsx", "utf8");
    expect(page).toContain("Sign-in lock last lifted by ");
    const auth = readFileSync("src/lib/auth.ts", "utf8");
    expect(auth).toContain("(await signInTryLimits()).code");
    expect(auth).toContain("(await signInTryLimits()).password");
  });
});
