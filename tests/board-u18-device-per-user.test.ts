import { beforeAll, describe, expect, it, vi } from "vitest";

/* U18 (05:58 deep check): the Owner's remembered device was lost when another staff member signed in on the same
 * browser (the device cookie was replaced). Now each staff member has their own mark on the one browser cookie.
 * Harness from nov29-devices-signin.test.ts (Abraham, Nov 29, 2026, 12:14 and 12:15 AM):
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
import { removeDevice, rememberedDevices } from "@/lib/known-devices";
import { hmac } from "@/lib/auth";

const OWNER = "(845) 777-7585";
const PW = "correct horse battery";
const IPHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1";
const SARA = "(845) 777-0101";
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

const lock = () => db.update(schema.adminUsers).set({ lockedUntil: new Date(Date.now() + 15 * 60_000), failedLogins: 9 }).where(eq(schema.adminUsers.id, ownerId));
const unlock = () => db.update(schema.adminUsers).set({ lockedUntil: null, failedLogins: 0 }).where(eq(schema.adminUsers.id, ownerId));
const mine = async (userId: number) => (await rememberedDevices()).filter((d) => d.userId === userId);

describe("U18: each staff member's remembered device is kept on a shared browser", () => {
  it("the Secretary signs in after the Owner on the same browser: the cookie stays, the Owner's device is still remembered", async () => {
    on("office-pc", WINDOWS);
    expect((await passwordLogin(OWNER, PW, true)).ok).toBe(true);
    const cookie = jar().get("hup_device");
    expect(cookie).toBeTruthy();
    await logout();
    expect((await passwordLogin(SARA, PW, true)).ok).toBe(true);
    expect(jar().get("hup_device")).toBe(cookie); // never replaced
    await logout();
    const [sara] = await db.select().from(schema.adminUsers).where(eq(schema.adminUsers.phone, "+18457770101"));
    expect(await mine(sara.id)).toHaveLength(1);
    expect(await mine(ownerId)).toHaveLength(1);
    // the account is locked by wrong tries from elsewhere: the Owner's remembered office PC still signs in
    await lock();
    expect((await passwordLogin(OWNER, PW, true)).ok).toBe(true);
    await logout();
    await unlock();
    expect(await mine(ownerId)).toHaveLength(1); // the same mark, no new one
  });

  it("the Secretary signing in again on that browser changes nothing for the Owner", async () => {
    on("office-pc", WINDOWS);
    expect((await passwordLogin(SARA, PW, true)).ok).toBe(true);
    await logout();
    await lock();
    expect((await passwordLogin(OWNER, PW, true)).ok).toBe(true);
    await logout();
    await unlock();
  });

  it("a mark made before this fix (plain hash) still counts for its own staff member only", async () => {
    on("old-browser", WINDOWS);
    jar().set("hup_device", "old-style-token-made-before-u18-xx");
    await db.insert(schema.knownDevices).values({ userId: ownerId, tokenHash: hmac("old-style-token-made-before-u18-xx"), device: "Windows PC, Chrome", location: null });
    await lock();
    expect((await passwordLogin(OWNER, PW, true)).ok).toBe(true);
    await logout();
    await unlock();
    // the Secretary on that browser gets her own mark; the Owner's old one stays
    expect((await passwordLogin(SARA, PW, true)).ok).toBe(true);
    await logout();
    expect(jar().get("hup_device")).toBe("old-style-token-made-before-u18-xx");
    await lock();
    expect((await passwordLogin(OWNER, PW, true)).ok).toBe(true);
    await logout();
    await unlock();
  });

  it("the Owner removes the office PC: it no longer gets past a lockout, the Secretary's mark there stays; signing in again remembers it anew", async () => {
    on("office-pc", WINDOWS);
    // this browser's mark for the Owner (the Owner also has the old-browser one, same label)
    const [dev] = (await mine(ownerId)).filter((d) => d.tokenHash === hmac(`${jar().get("hup_device")}:user:${ownerId}`));
    expect(dev).toBeTruthy();
    expect(await removeDevice(dev.id, ownerId)).toBe(true);
    await lock();
    expect((await passwordLogin(OWNER, PW, true)).ok).toBe(false);
    await unlock();
    const [sara] = await db.select().from(schema.adminUsers).where(eq(schema.adminUsers.phone, "+18457770101"));
    expect((await mine(sara.id)).some((d) => !d.removedAt)).toBe(true);
    expect((await passwordLogin(OWNER, PW, true)).ok).toBe(true);
    await logout();
    await lock();
    expect((await passwordLogin(OWNER, PW, true)).ok).toBe(true);
    await logout();
    await unlock();
  });
});
