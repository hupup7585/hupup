import { readFileSync } from "node:fs";
import bcrypt from "bcryptjs";
import { beforeAll, describe, expect, it, vi } from "vitest";

/* New plan EA-3 (approved Dec 3, 2026): the password (or PIN) again before refunds, role changes and downloads, when
   the sign-in or the last confirm is older than reauthMinutes. Behind reauthOn (Off = as today). */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { saveSetting, SETTING_DEFAULTS } from "@/lib/settings";
import { confirmIdentity, needsReauth, reauthMinutes, safeNext } from "@/lib/reauth";

let userId = 0;
let sessionId = 0;
const T0 = Date.parse("2026-12-03T20:00:00Z");

beforeAll(async () => {
  userId = (await db.insert(schema.adminUsers).values({ name: "Owner", phone: "+18455550100", role: "owner", passwordHash: await bcrypt.hash("right-pass", 4), pinHash: await bcrypt.hash("4321", 4) } as never).returning())[0].id;
  sessionId = (await db.insert(schema.adminSessions).values({ userId, method: "password", tokenHash: "t1", expiresAt: new Date(T0 + 86_400_000), createdAt: new Date(T0) } as never).returning())[0].id;
});

describe("EA-3 password again before sensitive actions", () => {
  it("Off by default: never asked", async () => {
    expect((SETTING_DEFAULTS as Record<string, unknown>).reauthOn).toBe(false);
    expect(reauthMinutes({})).toBe(10);
    expect(reauthMinutes({ reauthMinutes: 500 })).toBe(10);
    expect(await needsReauth({ userId, sessionId }, T0 + 3 * 3_600_000)).toBe(false);
  });
  it("On: fresh sign-in is enough; after the minutes it asks; a right password or PIN counts again", async () => {
    await saveSetting("reauthOn" as never, true as never, null);
    expect(await needsReauth({ userId, sessionId }, T0 + 5 * 60_000)).toBe(false);
    expect(await needsReauth({ userId, sessionId }, T0 + 11 * 60_000)).toBe(true);
    expect(await confirmIdentity({ userId, sessionId }, "right-pass", T0 + 12 * 60_000)).toBe("ok");
    expect(await needsReauth({ userId, sessionId }, T0 + 20 * 60_000)).toBe(false);
    expect(await needsReauth({ userId, sessionId }, T0 + 23 * 60_000)).toBe(true);
    expect(await confirmIdentity({ userId, sessionId }, "4321", T0 + 24 * 60_000)).toBe("ok");
    expect(await needsReauth({ userId, sessionId }, T0 + 30 * 60_000)).toBe(false);
    expect(await needsReauth(null, T0)).toBe(false);
  });
  it("5 wrong tries in 15 minutes sign that device out", async () => {
    const t = T0 + 60 * 60_000;
    for (let i = 0; i < 4; i++) expect(await confirmIdentity({ userId, sessionId }, "nope", t + i * 1000)).toBe("wrong");
    expect(await confirmIdentity({ userId, sessionId }, "nope", t + 5000)).toBe("signed_out");
    expect(await db.select().from(schema.adminSessions).where(eq(schema.adminSessions.id, sessionId))).toHaveLength(0);
    expect((await db.select().from(schema.auditLog).where(eq(schema.auditLog.action, "auth.reauth_failed"))).length).toBe(5);
  });
  it("goes back only to an Admin page", () => {
    expect(safeNext("/admin/orders/5")).toBe("/admin/orders/5");
    expect(safeNext("/api/admin/orders.csv?x=1")).toBe("/api/admin/orders.csv?x=1");
    expect(safeNext("https://evil.example")).toBe("/admin");
    expect(safeNext("//evil.example/admin")).toBe("/admin");
    expect(safeNext("/adminx")).toBe("/admin");
  });
  it("refunds, role changes and downloads ask for it", () => {
    for (const f of ["src/app/admin/(app)/orders/[id]/stripe-actions.ts", "src/app/admin/(app)/orders/[id]/cancel-refund-actions.ts", "src/app/admin/(app)/staff/roles-actions.ts"]) expect(readFileSync(f, "utf8"), f).toMatch(/reauthRefusal\(/);
    for (const f of ["src/app/api/admin/orders.csv/route.ts", "src/app/api/admin/export/[report]/route.ts", "src/app/api/admin/backup/route.ts", "src/app/api/admin/activity/export/route.ts"]) expect(readFileSync(f, "utf8"), f).toMatch(/reauthRedirect\(/);
    expect((readFileSync("src/app/admin/(app)/orders/[id]/stripe-actions.ts", "utf8").match(/reauthRefusal\(/g) ?? []).length).toBe(2);
  });
});
