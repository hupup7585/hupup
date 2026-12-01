import { describe, expect, it, vi } from "vitest";

/* Deep check 0300 item 20: 3 wrong tries per 15 minutes allowed about 288 guesses a day. The third lockout within a
   day locks for 24 hours (staff access PIN and each box's password); a new PIN set by the Owner unlocks. */
const emails: string[] = [];
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/notify", async (orig) => ({ ...(await orig<typeof import("@/lib/notify")>()), sendEmail: async (_to: string, s: string, body: string) => (emails.push(`${s} | ${body}`), { sent: true }) }));

import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { lockVmAccess, logVmAccess, vmLockedUntil } from "@/lib/vm-access";
import { checkBoxPin, setBoxPin } from "@/lib/vm-boxes";

const T0 = new Date(Math.floor(Date.now() / 60_000) * 60_000); // now: the box lockouts are counted from the audit log's own times
const at = (min: number) => new Date(T0.getTime() + min * 60_000);

describe("staff voicemail access PIN", () => {
  it("lockouts 1 and 2: 15 minutes; the third within a day: 24 hours; a new PIN unlocks", async () => {
    process.env.ADMIN_EMAIL = "owner@example.com";
    // the log's own time is "now" in the database, so each lockout row is given its test time
    await lockVmAccess("CA1", "+18455550001", at(0));
    const rows = () => db.select().from(schema.vmAccessLog).where(eq(schema.vmAccessLog.result, "locked"));
    await db.update(schema.vmAccessLog).set({ createdAt: at(0) }).where(eq(schema.vmAccessLog.id, (await rows())[0].id));
    expect((await vmLockedUntil(at(1)))?.getTime()).toBe(at(15).getTime());
    expect(await vmLockedUntil(at(16))).toBeNull();
    await lockVmAccess("CA2", "+18455550001", at(20));
    await db.update(schema.vmAccessLog).set({ createdAt: at(20) }).where(eq(schema.vmAccessLog.id, (await rows())[1].id));
    expect((await vmLockedUntil(at(21)))?.getTime()).toBe(at(35).getTime());
    await lockVmAccess("CA3", "+18455550001", at(40));
    await db.update(schema.vmAccessLog).set({ createdAt: at(40) }).where(eq(schema.vmAccessLog.id, (await rows())[2].id));
    expect((await vmLockedUntil(at(41)))?.getTime()).toBe(at(40 + 24 * 60).getTime());
    expect((await vmLockedUntil(at(600)))?.getTime()).toBe(at(40 + 24 * 60).getTime()); // still locked hours later
    // the Owner sets a new PIN in Admin: unlocked
    await logVmAccess(null, null, "pin_changed");
    const [pc] = await db.select().from(schema.vmAccessLog).where(eq(schema.vmAccessLog.result, "pin_changed"));
    await db.update(schema.vmAccessLog).set({ createdAt: at(601) }).where(eq(schema.vmAccessLog.id, pc.id));
    expect(await vmLockedUntil(at(602))).toBeNull();
  });
});

describe("a voicemail box's password", () => {
  it("the third lockout of the box within a day locks it for 24 hours; setting its password unlocks", async () => {
    const [box] = await db.insert(schema.voicemailBoxes).values({ name: "Leah", boxNumber: "702" }).returning();
    await setBoxPin(box.id, "1234"); // Hotline A item 13: no default password; the Owner set one in Admin
    const lockOnce = async (min: number) => {
      for (const p of ["1", "2", "3"]) await checkBoxPin((await db.select().from(schema.voicemailBoxes).where(eq(schema.voicemailBoxes.id, box.id)))[0], p, at(min));
      return (await db.select().from(schema.voicemailBoxes).where(eq(schema.voicemailBoxes.id, box.id)))[0].lockedUntil!;
    };
    expect((await lockOnce(0)).getTime()).toBe(at(15).getTime());
    expect((await lockOnce(20)).getTime()).toBe(at(35).getTime());
    expect((await lockOnce(40)).getTime()).toBe(at(40 + 24 * 60).getTime());
    expect(emails.some((e) => /locked for 24 hours/.test(e))).toBe(true);
    await setBoxPin(box.id, "4321");
    const b = (await db.select().from(schema.voicemailBoxes).where(eq(schema.voicemailBoxes.id, box.id)))[0];
    expect(b.lockedUntil).toBeNull();
    expect(await checkBoxPin(b, "4321", at(50))).toBe("ok");
  });
});
