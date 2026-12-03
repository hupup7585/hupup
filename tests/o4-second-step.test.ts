import { describe, expect, it, vi, beforeAll } from "vitest";

/* O4 two-step sign-in (Complete Rental System p15; checklist 602-603). Off by default; never a lockout. */
const h = vi.hoisted(() => ({ jar: new Map<string, string>() }));
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/notify", () => ({ sendEmail: async () => ({ sent: true }), sendSms: async () => ({ sent: true }) }));
vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (k: string) => (h.jar.has(k) ? { value: h.jar.get(k)! } : undefined),
    set: (k: string, v: string) => void h.jar.set(k, v),
    delete: (k: string) => void h.jar.delete(k),
  }),
  headers: async () => new Headers(),
}));

import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { currentStaff, hashPassword, passwordLogin, hmac } from "@/lib/auth";
import { SETTING_DEFAULTS, clearSettingsCache, saveSetting } from "@/lib/settings";
import { configDef } from "@/lib/config-registry";
import { beginSetup, clearSecondStep, confirmSetup, pendingSession, stepWantedFor, verifySecondStep, SECOND_STEP_TRIES } from "@/lib/second-step";
import { totpAt } from "@/lib/totp";

const set = async (k: string, v: unknown) => (await saveSetting(k as never, v as never), clearSettingsCache());
const PW = "o4-password-long-enough";
let userId = 0;
const phone = "+18455550941";

beforeAll(async () => {
  process.env.AUTH_SECRET = "o4-test-secret-o4-test-secret-o4-test";
  const [u] = await db.insert(schema.adminUsers).values({ name: "Office O4", phone, role: "secretary", active: true, passwordHash: await hashPassword(PW) }).returning();
  userId = u.id;
});

async function signInFirstStep() {
  h.jar.clear();
  const r = await passwordLogin(phone, PW, false);
  expect(r.ok).toBe(true);
}

describe("O4 two-step sign-in", () => {
  it("off by default, shown in All Settings with every choice", () => {
    expect(SETTING_DEFAULTS.signInSecondStep).toBe("off");
    expect(configDef("signInSecondStep")).toMatchObject({ mode: "edit", type: "choice", choices: ["off", "owner", "owner_admin", "everyone"] });
  });

  it("who is asked, per choice; SECOND_STEP_OFF=1 turns it off for everyone", () => {
    expect(stepWantedFor("owner", "off")).toBe(false);
    expect(stepWantedFor("owner", "owner")).toBe(true);
    expect(stepWantedFor("secretary", "owner")).toBe(false);
    expect(stepWantedFor("secretary", "owner_admin")).toBe(true);
    expect(stepWantedFor("delivery", "owner_admin")).toBe(false);
    expect(stepWantedFor("delivery", "everyone")).toBe(true);
    expect(stepWantedFor("owner", "everyone", { SECOND_STEP_OFF: "1" })).toBe(false);
  });

  it("setting off: an app set up changes nothing, sign-in works as today", async () => {
    const { secret } = await beginSetup(userId, "Office O4");
    const r = await confirmSetup(userId, totpAt(secret, new Date()));
    expect(r.ok).toBe(true);
    expect(r.recoveryCodes).toHaveLength(10);
    await signInFirstStep();
    expect((await currentStaff())?.userId).toBe(userId);
    await clearSecondStep(userId, null);
  });

  it("required but not set up: signs in as today (no lockout)", async () => {
    await set("signInSecondStep", "owner_admin");
    await signInFirstStep();
    expect((await currentStaff())?.userId).toBe(userId);
    expect(await pendingSession(hmac)).toBeNull();
  });

  it("required and set up: not signed in until the app code; then signed in", async () => {
    const { secret } = await beginSetup(userId, "Office O4");
    const wrongFirst = await confirmSetup(userId, "000000");
    expect(wrongFirst.ok).toBe(totpAt(secret, new Date()) === "000000");
    expect((await confirmSetup(userId, totpAt(secret, new Date()))).ok).toBe(true);
    await signInFirstStep();
    expect(await currentStaff()).toBeNull();
    const s = await pendingSession(hmac);
    expect(s?.userId).toBe(userId);
    const bad = await verifySecondStep(s!.id, userId, totpAt(secret, new Date(Date.now() + 10 * 60_000)));
    expect(bad.ok).toBe(false);
    expect(await currentStaff()).toBeNull();
    expect((await verifySecondStep(s!.id, userId, totpAt(secret, new Date()))).ok).toBe(true);
    expect((await currentStaff())?.userId).toBe(userId);
  });

  it("a recovery code works once", async () => {
    await clearSecondStep(userId, null);
    const { secret } = await beginSetup(userId, "Office O4");
    const { recoveryCodes } = await confirmSetup(userId, totpAt(secret, new Date()));
    await signInFirstStep();
    const s = (await pendingSession(hmac))!;
    expect((await verifySecondStep(s.id, userId, recoveryCodes![0].toUpperCase())).usedRecovery).toBe(true);
    await signInFirstStep();
    const s2 = (await pendingSession(hmac))!;
    expect((await verifySecondStep(s2.id, userId, recoveryCodes![0])).ok).toBe(false);
    const [u] = await db.select().from(schema.adminUsers).where(eq(schema.adminUsers.id, userId));
    expect(u.recoveryHashes).toHaveLength(9);
  });

  it("5 wrong codes end that sign-in", async () => {
    await signInFirstStep();
    const s = (await pendingSession(hmac))!;
    for (let i = 0; i < SECOND_STEP_TRIES; i++) expect((await verifySecondStep(s.id, userId, "abcd-efgh")).ok).toBe(false);
    expect(await db.select().from(schema.adminSessions).where(eq(schema.adminSessions.id, s.id))).toHaveLength(0);
    expect(await pendingSession(hmac)).toBeNull();
    const log = await db.select().from(schema.auditLog).where(eq(schema.auditLog.action, "login.second_step_failed"));
    expect(log.length).toBeGreaterThanOrEqual(5);
  });

  it("the secret is never kept in plain text", async () => {
    const [u] = await db.select().from(schema.adminUsers).where(eq(schema.adminUsers.id, userId));
    expect(u.totpSecretEnc).toMatch(/^v1\./);
  });

  it("the Owner clearing a lost phone: signs in as today again", async () => {
    await clearSecondStep(userId, null);
    await signInFirstStep();
    expect((await currentStaff())?.userId).toBe(userId);
    await set("signInSecondStep", "off");
  });
});
