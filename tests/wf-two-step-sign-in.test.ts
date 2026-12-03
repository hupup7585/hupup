import { beforeAll, describe, expect, it, vi } from "vitest";

/* New plan WF-13-8 / WF-14-3 (Website-First p.9: MFA for the Owner and anyone with financial or system access, Dec 3,
   2026), migration 0139. Two-step sign-in with a free authenticator app, behind the switch mfaRequiredOn (default Off). */
const h = vi.hoisted(() => ({ cookies: new Map<string, string>() }));
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("next/headers", () => ({
  headers: async () => new Headers({ "user-agent": "UA" }),
  cookies: async () => ({ set: (k: string, v: string) => h.cookies.set(k, v), get: (k: string) => (h.cookies.has(k) ? { value: h.cookies.get(k) } : undefined), delete: (k: string) => h.cookies.delete(k) }),
}));

import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { saveSetting, SETTING_DEFAULTS } from "@/lib/settings";
import { currentStaff, hmac } from "@/lib/auth";
import { base32Encode, completeTwoStep, confirmSetup, resetTwoStep, startSetup, stateForNewSession, totpAt, TWO_STEP_TRIES, verifyTotp } from "@/lib/two-step";
import { ACTIONS } from "@/lib/permissions";

let owner = 0;
let helper = 0;
let n = 0;
const session = async (userId: number, twoStepState: string | null) => {
  const token = `t-${++n}`;
  const [s] = await db.insert(schema.adminSessions).values({ userId, method: "password", tokenHash: hmac(token), expiresAt: new Date(Date.now() + 86_400_000), twoStepState }).returning();
  h.cookies.set("hup_admin", token);
  return s.id;
};

beforeAll(async () => {
  process.env.AUTH_SECRET = "test-secret-for-two-step-sign-in";
  owner = (await db.insert(schema.adminUsers).values({ name: "Owner", phone: "+18455550401", role: "owner" }).returning())[0].id;
  helper = (await db.insert(schema.adminUsers).values({ name: "Helper", phone: "+18455550402", role: "secretary" }).returning())[0].id;
});

describe("two-step sign-in codes (RFC 6238)", () => {
  it("matches the RFC test key at 59 seconds and 1111111109 seconds", () => {
    const key = base32Encode(Buffer.from("12345678901234567890"));
    expect(totpAt(key, 59_000)).toBe("287082");
    expect(totpAt(key, 1_111_111_109_000)).toBe("081804");
    expect(verifyTotp(key, "287082", 59_000 + 30_000)).toBe(true); // 30 seconds of clock drift is fine
    expect(verifyTotp(key, "287082", 59_000 + 120_000)).toBe(false);
    expect(verifyTotp(key, "abc", 59_000)).toBe(false);
  });
});

describe("two-step sign-in (switch Off by default)", () => {
  it("Off: nobody gets a second step, as today", async () => {
    expect((SETTING_DEFAULTS as Record<string, unknown>).mfaRequiredOn).toBe(false);
    expect(ACTIONS.find((a) => a.key === "action:twoStepRequired")?.label).toBe("Must Use Two-Step Sign-in");
    expect(await stateForNewSession({ userId: owner, role: "owner" })).toBeNull();
  });
  it("On: the Owner sets it up first; until then Admin is closed; recovery codes show once and work once", async () => {
    await saveSetting("mfaRequiredOn" as never, true as never);
    try {
      expect(await stateForNewSession({ userId: owner, role: "owner" })).toBe("setup");
      expect(await stateForNewSession({ userId: helper, role: "secretary" })).toBeNull(); // no tick
      const sid = await session(owner, "setup");
      expect(await currentStaff()).toBeNull();
      const setup = await startSetup(sid);
      expect(setup.ok).toBe(true);
      expect(setup.url).toMatch(/^otpauth:\/\/totp\/Hup%20Up%20Attractions/);
      expect((await startSetup(sid)).secret).toBe(setup.secret); // same key while the page is reopened
      expect((await confirmSetup(sid, "000000")).ok).toBe(false);
      const done = await confirmSetup(sid, totpAt(setup.secret!));
      expect(done.ok).toBe(true);
      expect(done.recoveryCodes).toHaveLength(10);
      expect((await currentStaff())?.userId).toBe(owner);
      const [u] = await db.select().from(schema.adminUsers).where(eq(schema.adminUsers.id, owner));
      expect(u.totpSecret).not.toContain(setup.secret!); // kept sealed
      expect(JSON.stringify(u.totpRecoveryHashes)).not.toContain(done.recoveryCodes![0]); // only hashes

      // next sign-in: the app's code
      expect(await stateForNewSession({ userId: owner, role: "owner" })).toBe("verify");
      const s2 = await session(owner, "verify");
      expect(await currentStaff()).toBeNull();
      expect((await completeTwoStep(s2, "111111")).ok).toBe(false);
      expect((await completeTwoStep(s2, totpAt(setup.secret!))).ok).toBe(true);
      expect((await currentStaff())?.userId).toBe(owner);

      // a recovery code works once
      const s3 = await session(owner, "verify");
      const r = await completeTwoStep(s3, done.recoveryCodes![0]);
      expect(r.ok).toBe(true);
      expect(r.message).toMatch(/9 left/);
      const s4 = await session(owner, "verify");
      expect((await completeTwoStep(s4, done.recoveryCodes![0])).ok).toBe(false);

      // five wrong codes end that sign-in
      const s5 = await session(owner, "verify");
      let last = { ok: true, message: "" };
      for (let i = 0; i < TWO_STEP_TRIES; i++) last = await completeTwoStep(s5, "000000");
      expect(last.message).toMatch(/Too many wrong codes/);
      expect((await db.select().from(schema.adminSessions).where(eq(schema.adminSessions.id, s5))).length).toBe(0);

      // the emergency way back in: TWO_STEP_OFF=1 in Vercel asks for no code, even on a sign-in already waiting for one
      const s6 = await session(owner, "verify");
      expect(await currentStaff()).toBeNull();
      process.env.TWO_STEP_OFF = "1";
      try {
        expect(await stateForNewSession({ userId: owner, role: "owner" })).toBeNull();
        expect((await currentStaff())?.sessionId).toBe(s6);
      } finally {
        delete process.env.TWO_STEP_OFF;
      }
      expect(await currentStaff()).toBeNull();

      // a reset makes them set it up again
      expect(await resetTwoStep(owner, null)).toBe(true);
      expect(await stateForNewSession({ userId: owner, role: "owner" })).toBe("setup");
      const log = (await db.select().from(schema.auditLog).where(eq(schema.auditLog.entityId, String(owner)))).map((l) => l.action);
      expect(log).toEqual(expect.arrayContaining(["login.two_step_set_up", "login.two_step_ok", "login.two_step_recovery_code", "login.two_step_locked", "staff.two_step_reset"]));
    } finally {
      await saveSetting("mfaRequiredOn" as never, false as never);
    }
  });
});
