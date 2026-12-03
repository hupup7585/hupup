import { describe, expect, it, vi } from "vitest";

/* O3 last active (checklist 608), O5 sign out everywhere (Website-First p9 §13; Complete Rental System p15; checklist
 * 611), O6 new-device email to the staff member (checklist 606). All off or manual by default. */
const h = vi.hoisted(() => ({ emails: [] as string[] }));
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/notify", () => ({ sendEmail: async (to: string) => (h.emails.push(to), { sent: true }), sendSms: async () => ({ sent: true }) }));

import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { signOutEverywhere, newDeviceAlert } from "@/lib/known-devices";
import { touchLastActive } from "@/lib/last-active";
import { SETTING_DEFAULTS, clearSettingsCache, saveSetting } from "@/lib/settings";
import { configDef } from "@/lib/config-registry";

const far = new Date(Date.now() + 86_400_000);
const set = async (k: string, v: unknown) => (await saveSetting(k as never, v as never), clearSettingsCache());

async function signIn(userId: number | null, tag: string) {
  const [s] = await db.insert(schema.adminSessions).values({ userId, method: "sms_code", tokenHash: `o5-${tag}`, expiresAt: far }).returning();
  const [i] = await db.insert(schema.signIns).values({ userId, method: "sms_code", tokenHash: `o5-${tag}`, expiresAt: far }).returning();
  return { session: s, signIn: i };
}

describe("O5 sign out everywhere", () => {
  it("one person: every sign-in of theirs ends, others stay; logged", async () => {
    const [a] = await db.insert(schema.adminUsers).values({ name: "Driver O5", phone: "+18455550951", role: "delivery", active: true }).returning();
    const [b] = await db.insert(schema.adminUsers).values({ name: "Office O5", phone: "+18455550952", role: "secretary", active: true }).returning();
    await signIn(a.id, "a1");
    await signIn(a.id, "a2");
    await signIn(b.id, "b1");
    expect(await signOutEverywhere({ userId: a.id }, null)).toBe(2);
    const left = await db.select().from(schema.adminSessions);
    expect(left.map((x) => x.tokenHash).sort()).toEqual(["o5-b1"]);
    const ins = await db.select().from(schema.signIns).where(eq(schema.signIns.userId, a.id));
    expect(ins.every((x) => x.signedOutAt && x.endReason === "revoked")).toBe(true);
    const log = await db.select().from(schema.auditLog).where(eq(schema.auditLog.action, "auth.signed_out_everywhere"));
    expect(log.at(-1)?.after).toEqual({ signedOut: 2 });
  });
  it("everyone: all sign-ins end except the Owner's own current one", async () => {
    const owner = await signIn(null, "owner");
    await signIn(null, "owner-phone");
    expect(await signOutEverywhere("everyone", null, owner.session.id)).toBeGreaterThanOrEqual(2);
    expect((await db.select().from(schema.adminSessions)).map((x) => x.tokenHash)).toEqual(["o5-owner"]);
  });
});

describe("O3 last used Admin", () => {
  it("off by default: nothing kept; on: kept, at most one write per 5 minutes", async () => {
    expect(SETTING_DEFAULTS.staffLastActiveOn).toBe(false);
    expect(configDef("staffLastActiveOn")).toMatchObject({ mode: "edit", type: "bool" });
    const [u] = await db.insert(schema.adminUsers).values({ name: "Office O3", phone: "+18455550931", role: "secretary", active: true }).returning();
    const t0 = new Date("2026-12-03T15:00:00Z");
    expect(await touchLastActive(u.id, null, t0)).toBe(false);
    await set("staffLastActiveOn", true);
    expect(await touchLastActive(u.id, null, t0)).toBe(true);
    expect(await touchLastActive(u.id, null, new Date(t0.getTime() + 60_000))).toBe(false); // the database itself refuses within 5 minutes
    expect(await touchLastActive(u.id, t0, new Date(t0.getTime() + 6 * 60_000))).toBe(true);
    const [row] = await db.select().from(schema.adminUsers).where(eq(schema.adminUsers.id, u.id));
    expect(row.lastActiveAt?.toISOString()).toBe(new Date(t0.getTime() + 6 * 60_000).toISOString());
  });
});

describe("O6 new-device email to the staff member", () => {
  it("off by default; on: the staff member gets it even when the Owner's own alert is off", async () => {
    expect(SETTING_DEFAULTS.newDeviceEmailToStaff).toBe(false);
    const [u] = await db.insert(schema.adminUsers).values({ name: "Office O6", phone: "+18455550961", role: "secretary", active: true, email: "office-o6@example.com" }).returning();
    const { signIn: s1 } = await signIn(u.id, "o6-1");
    await set("newDeviceAlertOn", false);
    const weekday = new Date("2026-12-02T15:00:00Z"); // a Wednesday afternoon (not Shabbos)
    expect(await newDeviceAlert(s1.id, weekday)).toBe("off");
    expect(h.emails).toEqual([]);
    await set("newDeviceEmailToStaff", true);
    expect(await newDeviceAlert(s1.id, weekday)).toBe("sent");
    expect(h.emails).toEqual(["office-o6@example.com"]);
  });
});
