import { describe, expect, it, vi } from "vitest";

/* O-06 (deep check, Dec 2, 2026): a kept device is signed out after N unused days (keptDeviceIdleDays; blank = never). */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { SETTING_DEFAULTS, clearSettingsCache } from "@/lib/settings";
import { publishNow } from "@/lib/setting-publish";
import { configDef, validateConfig } from "@/lib/config-registry";
import { KEPT_MS, idleDaysOf, keptIdleCheck, lastUsedOf } from "@/lib/kept-idle";

const DAY = 86_400_000;
let n = 0;
const session = async (lastUse: Date, kept = true) => {
  const tokenHash = `h${++n}`;
  const createdAt = kept ? new Date(lastUse.getTime() - 5 * DAY) : lastUse; // a normal session lasts at most 24 hours
  const expiresAt = kept ? new Date(lastUse.getTime() + KEPT_MS) : new Date(lastUse.getTime() + 12 * 3_600_000);
  const [s] = await db.insert(schema.adminSessions).values({ userId: 1, tokenHash, createdAt, expiresAt }).returning();
  await db.insert(schema.signIns).values({ userId: 1, method: "sms_code", tokenHash, expiresAt, keptSignedIn: kept });
  return s;
};
const now = new Date("2026-12-03T12:00:00Z");

describe("kept device idle sign-out", () => {
  it("blank (default) = never: a kept device unused for 2 years stays signed in", async () => {
    expect(SETTING_DEFAULTS.keptDeviceIdleDays).toBe("");
    const s = await session(new Date(now.getTime() - 730 * DAY));
    expect(await keptIdleCheck(s, now)).toBe("ok");
  });
  it("the setting accepts 1 to 3650 days or blank", () => {
    const d = configDef("keptDeviceIdleDays")!;
    expect(validateConfig(d, "30").ok).toBe(true);
    expect(validateConfig(d, "").ok).toBe(true);
    expect(validateConfig(d, "0").ok).toBe(false);
    expect(validateConfig(d, "abc").ok).toBe(false);
    expect(idleDaysOf("2.5")).toBe(null);
  });
  it("set to 30: unused 31 days = signed out (the report says why); used 10 days ago = kept and moved forward", async () => {
    await publishNow("keptDeviceIdleDays", "30", null, "test");
    clearSettingsCache();
    const old = await session(new Date(now.getTime() - 31 * DAY));
    expect(await keptIdleCheck(old, now)).toBe("ended");
    const [row] = await db.select().from(schema.adminSessions).where(eq(schema.adminSessions.id, old.id));
    expect(row.expiresAt.getTime()).toBeLessThanOrEqual(now.getTime());
    const [log] = await db.select().from(schema.signIns).where(eq(schema.signIns.tokenHash, old.tokenHash));
    expect(log.endReason).toBe("idle");

    const recent = await session(new Date(now.getTime() - 10 * DAY));
    expect(await keptIdleCheck(recent, now)).toBe("ok");
    const [r2] = await db.select().from(schema.adminSessions).where(eq(schema.adminSessions.id, recent.id));
    expect(lastUsedOf(r2).getTime()).toBe(now.getTime());
  });
  it("a normal (not kept) session is never touched", async () => {
    const s = await session(new Date(now.getTime() - 3_600_000), false);
    expect(await keptIdleCheck(s, now)).toBe("ok");
    const [r] = await db.select().from(schema.adminSessions).where(eq(schema.adminSessions.id, s.id));
    expect(r.expiresAt.getTime()).toBe(s.expiresAt.getTime());
  });
});
