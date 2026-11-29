import { beforeAll, describe, expect, it, vi } from "vitest";

/* Abraham, Nov 29, 2026, 12:14 and 12:15 AM: remembered devices, "Keep this device signed in", the sign-in report.
 * - Wrong tries from an unknown device lock the account as before.
 * - The Owner's remembered device still signs in (right password or code) during that lockout; a removed one doesn't.
 * - Keep signed in: until signed out or removed (role switch in Admin); not ticked: 12 hours.
 * - The report: who, when, device and browser, about where (Vercel's free location headers, "unknown" if none), kept.
 * - The first sign-in from a device alerts the Owner (held over Shabbes / Yom Tov). No password or code is logged. */
const h = vi.hoisted(() => ({
  jars: new Map<string, Map<string, string>>(),
  jar: "unknown",
  headers: {} as Record<string, string>,
  emails: [] as { subject: string; text: string }[],
  sms: [] as string[],
}));
const jar = () => {
  if (!h.jars.has(h.jar)) h.jars.set(h.jar, new Map());
  return h.jars.get(h.jar)!;
};
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("next/headers", () => ({
  headers: async () => new Headers({ "x-forwarded-for": "1.2.3.4", ...h.headers }),
  cookies: async () => ({ set: (k: string, v: string) => jar().set(k, v), get: (k: string) => (jar().has(k) ? { value: jar().get(k) } : undefined), delete: (k: string) => jar().delete(k) }),
}));
vi.mock("next/navigation", () => ({ redirect: (u: string) => { throw new Error(`REDIRECT ${u}`); } }));
vi.mock("@/lib/notify", () => ({
  sendEmail: async (_to: string, subject: string, text: string) => (h.emails.push({ subject, text }), { sent: true }),
  sendSms: async (_to: string, body: string) => (h.sms.push(body), { sent: true }),
}));

import { and, eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { hashPassword, passwordLogin, sendLoginCode, verifyLoginCode, logout } from "@/lib/auth";
import { deviceLabel, newDeviceAlert, removeDevice, requestLocation, signInReport, signOutSignIn, rememberedDevices } from "@/lib/known-devices";
import { saveSetting } from "@/lib/settings";

const OWNER = "(845) 777-7585";
const PW = "correct horse battery";
const IPHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1";
const WINDOWS = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36";
const on = (name: string, ua: string, place: Record<string, string> = {}) => {
  h.jar = name;
  h.headers = { "user-agent": ua, ...place };
};
const lastCode = () => h.sms.at(-1)!.match(/(\d{6})/)![1];
let ownerId = 0;

beforeAll(async () => {
  process.env.ADMIN_PHONE = "+18457777585";
  process.env.ADMIN_EMAIL = "owner@example.com";
  process.env.AUTH_SECRET = "test-secret-that-is-long-enough-123";
  process.env.PUBLIC_BASE_URL = "https://hupup.example";
  ownerId = (await db.insert(schema.adminUsers).values({ name: "Owner", phone: "+18457777585", role: "owner", active: true, passwordHash: await hashPassword(PW) }).returning())[0].id;
  await db.insert(schema.adminUsers).values({ name: "Sara", phone: "+18457770101", role: "secretary", active: true, passwordHash: await hashPassword(PW) });
});

describe("Nov 29: remembered devices and the lockout", () => {
  it("the Owner signs in on a phone (remembered), then wrong tries from an unknown device lock the account", async () => {
    on("owner-phone", IPHONE, { "x-vercel-ip-city": "Monroe", "x-vercel-ip-country-region": "NY", "x-vercel-ip-country": "US" });
    expect((await passwordLogin(OWNER, PW, true)).ok).toBe(true);
    expect(jar().get("hup_device")).toBeTruthy();
    await logout(); // signed out: the device stays remembered
    expect(jar().get("hup_admin")).toBeUndefined();
    expect(jar().get("hup_device")).toBeTruthy();

    on("attacker", WINDOWS);
    for (let i = 0; i < 6; i++) await passwordLogin(OWNER, "wrong guess " + i, false);
    expect((await passwordLogin(OWNER, PW, false)).ok).toBe(false); // the unknown device is locked, even with the right password
    const [u] = await db.select().from(schema.adminUsers).where(eq(schema.adminUsers.id, ownerId));
    expect(u.lockedUntil!.getTime()).toBeGreaterThan(Date.now());
  });

  it("the Owner's remembered phone still signs in with the right password during that lockout (logged)", async () => {
    on("owner-phone", IPHONE);
    expect((await passwordLogin(OWNER, PW, true)).ok).toBe(true);
    const log = (await db.select().from(schema.auditLog)).map((r) => r.action);
    expect(log).toContain("login.remembered_device_during_lockout");
    expect(log).toContain("login.locked");
    await logout();
  });

  it("codes: the attacker uses up the code requests, the remembered phone still gets and uses its own code", async () => {
    on("attacker", WINDOWS);
    for (let i = 0; i < 6; i++) await sendLoginCode(OWNER);
    expect((await sendLoginCode(OWNER)).ok).toBe(false); // the shared limit is used up
    for (let i = 0; i < 6; i++) await verifyLoginCode(OWNER, "000000", false); // and wrong guesses
    on("owner-phone", IPHONE);
    expect((await sendLoginCode(OWNER)).ok).toBe(true);
    expect((await verifyLoginCode(OWNER, lastCode(), true)).ok).toBe(true);
    await logout();
    expect((await db.select().from(schema.auditLog)).map((r) => r.action)).toContain("login.code_limit");
  });

  it("a removed device no longer gets past the lockout, and its sign-ins end", async () => {
    on("owner-phone", IPHONE);
    expect((await passwordLogin(OWNER, PW, true)).ok).toBe(true); // signed in on it now
    const [dev] = (await rememberedDevices()).filter((d) => d.userId === ownerId && d.device === "iPhone, Safari");
    expect(await removeDevice(dev.id, ownerId)).toBe(true);
    const open = await db.select().from(schema.signIns).where(and(eq(schema.signIns.deviceId, dev.id)));
    expect(open.every((s) => s.signedOutAt)).toBe(true);
    // the account is still locked by the attacker: the removed phone is an unknown device again
    await db.update(schema.adminUsers).set({ lockedUntil: new Date(Date.now() + 15 * 60_000) }).where(eq(schema.adminUsers.id, ownerId));
    expect((await passwordLogin(OWNER, PW, true)).ok).toBe(false);
    await db.update(schema.adminUsers).set({ lockedUntil: null, failedLogins: 0 }).where(eq(schema.adminUsers.id, ownerId));
  });

  it("a wrong password on the remembered device counts on that device only (5, then it locks too)", async () => {
    on("owner-laptop", WINDOWS);
    expect((await passwordLogin(OWNER, PW, false)).ok).toBe(true); // remembered now
    await logout();
    for (let i = 0; i < 5; i++) await passwordLogin(OWNER, "typo " + i, false);
    expect((await passwordLogin(OWNER, PW, false)).ok).toBe(false); // this device's own 5 tries are used up
    const [u] = await db.select().from(schema.adminUsers).where(eq(schema.adminUsers.id, ownerId));
    expect(u.lockedUntil).toBeNull(); // the account itself was not locked by them
  });
});

describe("Nov 29: Keep this device signed in", () => {
  it("ticked: kept until signed out or removed (no end of its own); not ticked: 12 hours; the role switch off: 12 hours", async () => {
    on("sara-pc", WINDOWS);
    expect((await passwordLogin("(845) 777-0101", PW, true)).ok).toBe(true);
    let [s] = (await db.select().from(schema.signIns)).slice(-1);
    expect(s.keptSignedIn).toBe(true);
    expect(s.expiresAt.getTime() - Date.now()).toBeGreaterThan(10 * 365 * 86_400_000);
    expect(jar().get("hup_keep")).toBe("1");
    await logout();
    expect(jar().get("hup_keep")).toBeUndefined();

    expect((await passwordLogin("(845) 777-0101", PW, false)).ok).toBe(true);
    [s] = (await db.select().from(schema.signIns)).slice(-1);
    expect(s.keptSignedIn).toBe(false);
    expect(s.expiresAt.getTime() - Date.now()).toBeLessThanOrEqual(12 * 3_600_000 + 5_000);
    await logout();

    await saveSetting("keepSignedInOffice", false);
    expect((await passwordLogin("(845) 777-0101", PW, true)).ok).toBe(true);
    [s] = (await db.select().from(schema.signIns)).slice(-1);
    expect(s.keptSignedIn).toBe(false);
    await saveSetting("keepSignedInOffice", true);
  });

  it("the Owner signs a session out from the report: its session ends", async () => {
    const [s] = (await db.select().from(schema.signIns)).slice(-1);
    expect(await signOutSignIn(s.id, ownerId)).toBe(true);
    expect(await db.select().from(schema.adminSessions).where(eq(schema.adminSessions.tokenHash, s.tokenHash))).toHaveLength(0);
    const [after] = await db.select().from(schema.signIns).where(eq(schema.signIns.id, s.id));
    expect(after.signedOutAt).toBeTruthy();
  });
});

describe("Nov 29: the sign-in report and the new-device alert", () => {
  it("rows: who, device and browser, about where; missing location = unknown; kept yes/no", async () => {
    const rows = await signInReport();
    const phone = rows.find((r) => r.deviceName === "iPhone, Safari" && r.place === "Monroe, NY");
    expect(phone).toBeTruthy();
    expect(rows.find((r) => r.deviceName === "Windows PC, Chrome")?.place).toBe("unknown");
    expect(rows.some((r) => r.kept) && rows.some((r) => !r.kept)).toBe(true);
    expect(deviceLabel(null)).toBe("Unknown device");
    expect(requestLocation(new Headers())).toBeNull();
    expect(requestLocation(new Headers({ "x-vercel-ip-city": "Kiryas%20Joel", "x-vercel-ip-country-region": "NY", "x-vercel-ip-country": "US" }))).toBe("Kiryas Joel, NY");
  });

  it("the first sign-in from a device alerted the Owner once; never with a password or code in it", async () => {
    const alerts = h.emails.filter((e) => e.subject.startsWith("Hup Up Attractions: a new device signed in to Admin"));
    expect(alerts.length).toBe(3); // owner phone, owner laptop, Sara's PC
    for (const a of [...alerts.map((x) => x.text), ...h.sms.filter((t) => t.includes("new device"))]) {
      expect(a).not.toContain(PW);
      expect(a).not.toMatch(/\b\d{6}\b/);
    }
    const audit = JSON.stringify(await db.select().from(schema.auditLog));
    expect(audit).not.toContain(PW);
  });

  it("on Shabbes the alert waits (held), and the switch off sends none", async () => {
    const [s] = (await db.select().from(schema.signIns)).slice(-1);
    expect(await newDeviceAlert(s.id, new Date("2026-12-05T17:00:00Z"))).toBe("held"); // Shabbes noon
    const [after] = await db.select().from(schema.signIns).where(eq(schema.signIns.id, s.id));
    expect(after.alertPending).toBe(true);
    await saveSetting("newDeviceAlertOn", false);
    expect(await newDeviceAlert(s.id)).toBe("off");
    await saveSetting("newDeviceAlertOn", true);
  });
});
