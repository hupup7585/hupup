import { beforeAll, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";

/* Hark for Abraham (Dec 1, 2026): Delivery logins sign in by text code only, so a driver locked out after 20 wrong
   codes (D9, 24 hours) had no other way in. The Owner can now lift the lock in Staff ("Lift Sign-In Lock"); the lift
   is logged, the wrong tries before it no longer count, and the D9 lockout still works for new guessing. */
const sms = vi.hoisted(() => ({ last: "" }));
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("next/headers", () => ({ headers: async () => new Headers({ "x-forwarded-for": "6.6.6.6", "user-agent": "UA" }), cookies: async () => ({ set: () => undefined, get: () => undefined, delete: () => undefined }) }));
vi.mock("next/navigation", () => ({ redirect: (u: string) => { throw new Error(`REDIRECT ${u}`); } }));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));
vi.mock("@/lib/notify", () => ({ sendEmail: async () => ({ sent: true }), sendSms: async (_to: string, body: string) => ((sms.last = body), { sent: true }) }));
vi.mock("@/lib/auth", async (orig) => ({ ...(await orig<typeof import("@/lib/auth")>()), requireOwner: async () => ({ userId: null, role: "owner", name: "Owner" }) }));

import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { codeLockedUntil, sendLoginCode, verifyLoginCode } from "@/lib/auth";
import { liftLockoutAction } from "@/app/admin/(app)/staff/actions";

const DRIVER = "(845) 777-0199";
const E164 = "+18457770199";
const LINE = "Too many tries. Please try again in 24 hours.";
let driverId = 0;
beforeAll(async () => {
  process.env.AUTH_SECRET = "test-secret-that-is-long-enough-123";
  driverId = (await db.insert(schema.adminUsers).values({ name: "Driver Test", phone: E164, role: "delivery", active: true }).returning())[0].id;
});

/** 20 wrong code tries by text: the D9 lockout. */
async function lockOut() {
  let wrong = 0;
  while (wrong < 20) {
    await db.execute((await import("drizzle-orm")).sql`UPDATE login_codes SET created_at = created_at - interval '11 minutes'`); // the 5-per-10-minutes send limit
    const s = await sendLoginCode(DRIVER);
    if (!s.ok) break;
    for (let t = 0; t < 5 && wrong < 20; t++) {
      const v = await verifyLoginCode(DRIVER, "000000", false, "sms");
      if (v.error === LINE) return;
      wrong++;
    }
    await db.execute((await import("drizzle-orm")).sql`UPDATE login_codes SET created_at = created_at - interval '11 minutes'`);
  }
}

describe("the Owner lifts a driver's sign-in lock", () => {
  it("a locked-out driver can sign in by text again right after the Owner lifts the lock", async () => {
    await lockOut();
    expect((await sendLoginCode(DRIVER)).message).toBe(LINE);
    expect(await codeLockedUntil(E164)).not.toBeNull();

    expect(await liftLockoutAction(driverId)).toEqual({ ok: true, message: "Sign-in lock lifted. They can request a new code now." });
    expect(await codeLockedUntil(E164)).toBeNull();

    // a new code is sent and works
    expect((await sendLoginCode(DRIVER)).ok).toBe(true);
    const code = sms.last.match(/\d{6}/)![0];
    // the tries before the lift no longer count: one wrong try does not lock again
    expect((await verifyLoginCode(DRIVER, code === "000000" ? "111111" : "000000", false, "sms")).error).toBe("Incorrect code. Try again.");
    expect(await verifyLoginCode(DRIVER, code, false, "sms")).toEqual({ ok: true, role: "delivery" });
  }, 60_000);

  it("the lift is in the audit log; the D9 lockout still works for new guessing", async () => {
    const lifted = await db.select().from(schema.auditLog).where(eq(schema.auditLog.action, "staff.lockout_lifted"));
    expect(lifted.map((l) => l.entityId)).toEqual([String(driverId)]);
    // a day later (the test moves old rows back instead of the clock forward): new guessing locks again
    await db.execute((await import("drizzle-orm")).sql`UPDATE audit_log SET created_at = created_at - interval '25 hours' WHERE action IN ('login.code_day_lockout', 'login.code_lockout_lifted')`);
    await db.execute((await import("drizzle-orm")).sql`UPDATE login_codes SET created_at = created_at - interval '25 hours'`);
    await lockOut();
    expect((await sendLoginCode(DRIVER)).message).toBe(LINE);
  }, 60_000);

  it("Staff shows Locked and the Lift Sign-In Lock button (Owner page) for a code lock too", () => {
    const page = readFileSync("src/app/admin/(app)/staff/page.tsx", "utf8");
    expect(page).toContain("codeLockedUntil(u.phone)");
    expect(page).toContain("locked={lockedNow(u)}");
    expect(readFileSync("src/app/admin/(app)/staff/StaffForms.tsx", "utf8")).toContain("Lift Sign-In Lock");
    // the simple Staff page (?new=1) too (deep audit, Dec 1, 2026)
    expect(readFileSync("src/app/admin/(app)/staff/SimpleStaff.tsx", "utf8")).toContain("liftLockoutAction(u.id)");
    expect(page).toContain("locked: lockedNow(u)");
  });
});

describe("Lift Sign-In Lock also clears a password lock", () => {
  it("a Secretary locked after wrong passwords can try her password again once the Owner lifts the lock", async () => {
    const [sec] = await db.insert(schema.adminUsers).values({ name: "Pw Locked", phone: "+18457770197", role: "secretary", active: true, failedLogins: 5, lockedUntil: new Date(Date.now() + 15 * 60_000) }).returning();
    expect(await liftLockoutAction(sec.id)).toMatchObject({ ok: true });
    const [after] = await db.select().from(schema.adminUsers).where(eq(schema.adminUsers.id, sec.id));
    expect([after.failedLogins, after.lockedUntil]).toEqual([0, null]);
  });
});
