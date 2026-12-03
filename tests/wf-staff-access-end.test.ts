import { beforeAll, describe, expect, it, vi } from "vitest";

/* New plan WF-13-6 (Website-First p.9: time-limited support access, Dec 3, 2026), migration 0139. The Owner sets a last
   day of access for a staff account; with the switch supportAccessOn on, after that day the person is signed out
   everywhere. Off (default) = as today. */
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
import { endExpiredAccess, endOfDayEastern, setAccessEnd } from "@/lib/staff-access";

let helper = 0;
const TOKEN = "helper-session-token";
const signIn = async () => {
  await db.insert(schema.adminSessions).values({ userId: helper, method: "password", tokenHash: hmac(TOKEN), expiresAt: new Date(Date.now() + 86_400_000) });
  h.cookies.set("hup_admin", TOKEN);
};
const sessions = async () => (await db.select().from(schema.adminSessions).where(eq(schema.adminSessions.userId, helper))).length;

beforeAll(async () => {
  process.env.AUTH_SECRET = "test-secret";
  helper = (await db.insert(schema.adminUsers).values({ name: "Helper", phone: "+18455550321", role: "secretary" }).returning())[0].id;
});

describe("time-limited staff access (WF-13-6, switch Off by default)", () => {
  it("the end of a day is 11:59:59 PM Eastern", () => {
    expect(endOfDayEastern("2027-01-15").toISOString()).toBe("2027-01-16T04:59:59.000Z");
    expect(endOfDayEastern("2027-07-15").toISOString()).toBe("2027-07-16T03:59:59.000Z");
  });
  it("Off: a past end day does nothing, as today", async () => {
    expect((SETTING_DEFAULTS as Record<string, unknown>).supportAccessOn).toBe(false);
    await signIn();
    expect((await setAccessEnd(helper, "2026-01-01", null)).ok).toBe(true);
    expect((await currentStaff())?.userId).toBe(helper);
    expect(await endExpiredAccess()).toBe(0);
  });
  it("On: after the last day the person is signed out at once; the Owner can't be given an end", async () => {
    await saveSetting("supportAccessOn" as never, true as never);
    try {
      expect(await currentStaff()).toBeNull();
      expect(await sessions()).toBe(0);
      // the daily job ends the sessions too, and logs it
      await signIn();
      expect(await endExpiredAccess()).toBe(1);
      expect(await sessions()).toBe(0);
      // a future end day: still signed in; removing the end day lets them in again
      expect((await setAccessEnd(helper, "2099-12-31", null)).ok).toBe(true);
      await signIn();
      expect((await currentStaff())?.userId).toBe(helper);
      expect((await setAccessEnd(helper, "", null)).message).toMatch(/no end day/);
      const owner = (await db.insert(schema.adminUsers).values({ name: "Boss", phone: "+18455550322", role: "owner" }).returning())[0].id;
      expect((await setAccessEnd(owner, "2027-01-01", null)).ok).toBe(false);
      const log = (await db.select().from(schema.auditLog).where(eq(schema.auditLog.entityId, String(helper)))).map((l) => l.action);
      expect(log).toEqual(expect.arrayContaining(["staff.access_end_set", "staff.access_ended", "staff.access_end_cleared"]));
    } finally {
      await saveSetting("supportAccessOn" as never, false as never);
    }
  });
});
