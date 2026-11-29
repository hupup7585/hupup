import { describe, expect, it, vi } from "vitest";

/* Deep check Sun Nov 29, 2026, 3:00 AM, T15: turning off "Keep this device signed in" for a role (e.g. a driver's phone
   was lost) left that role's kept sign-ins working for 50 years. Now each one ends 12 hours after it started (at once
   when that is past); other roles and normal sign-ins are unchanged. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { shortenKeptSessions } from "@/lib/auth";

describe("deep check Nov 29 T15", () => {
  it("drivers' kept sign-ins end; the Secretary's stay", async () => {
    const [driver] = await db.insert(schema.adminUsers).values({ name: "Driver T15", phone: "+18455550715", role: "delivery", active: true }).returning();
    const [sec] = await db.insert(schema.adminUsers).values({ name: "Office T15", phone: "+18455550716", role: "secretary", active: true }).returning();
    const far = new Date(Date.now() + 50 * 365 * 86_400_000);
    const twoDaysAgo = new Date(Date.now() - 2 * 86_400_000);
    await db.insert(schema.adminSessions).values({ userId: driver.id, method: "sms_code", tokenHash: "t15-driver-old", expiresAt: far, createdAt: twoDaysAgo });
    await db.insert(schema.adminSessions).values({ userId: driver.id, method: "sms_code", tokenHash: "t15-driver-new", expiresAt: far });
    await db.insert(schema.adminSessions).values({ userId: sec.id, method: "sms_code", tokenHash: "t15-sec", expiresAt: far });
    expect(await shortenKeptSessions("delivery")).toBe(2);
    const get = async (h: string) => (await db.select().from(schema.adminSessions).where(eq(schema.adminSessions.tokenHash, h)))[0].expiresAt.getTime();
    expect(await get("t15-driver-old")).toBeLessThanOrEqual(Date.now() + 1000); // started 2 days ago: over now
    expect(await get("t15-driver-new")).toBeLessThanOrEqual(Date.now() + 12 * 3600_000 + 1000);
    expect(await get("t15-sec")).toBe(far.getTime());
  });
  it("the switch: turning it off on the Staff page calls this for that role only", async () => {
    const { readFileSync } = await import("node:fs");
    const src = readFileSync("src/app/admin/(app)/staff/actions.ts", "utf8");
    expect(src).toMatch(/if \(before\[k\] && form\.get\(k\) !== "on"\) await shortenKeptSessions\(role\)/);
  });
});
