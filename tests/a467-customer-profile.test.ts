import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";

/* Abraham's list (Dec 3, 2026, 2:52 PM ET), Admin: A467 last contact, A468 tags, A469 own fields, A474 referred by,
   A475 ID note, A478 block (Owner override), A483 checklist. Each behind its own switch, all Off. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import { db, schema } from "@/lib/db";
import { SETTING_DEFAULTS } from "@/lib/settings";
import * as P from "@/lib/customer-profile";

const ALL_ON = { customerTagsOn: true, customerFieldsOn: true, customerFieldList: "School\nGate code", customerReferralOn: true, customerBlockOn: true, customerIdNoteOn: true, customerChecklistOn: true, customerChecklistItems: "Signed form received\nPrefers email", customerLastContactOn: true };
const owner = { userId: 1, role: "owner" };
const sec = { userId: 2, role: "secretary" };
const mk = async (phone: string) => (await db.insert(schema.customers).values({ name: "Test", phone }).returning())[0].id;

describe("customer profile (A467-A483)", () => {
  it("every switch is Off by default and nothing shows", () => {
    const d = SETTING_DEFAULTS as Record<string, unknown>;
    for (const k of ["customerTagsOn", "customerFieldsOn", "customerReferralOn", "customerBlockOn", "customerIdNoteOn", "customerChecklistOn", "customerLastContactOn"]) expect(d[k], k).toBe(false);
    expect(P.anyProfileOn(d)).toBe(false);
  });
  it("Off: saving changes nothing; a blocked customer is not refused", async () => {
    const id = await mk("+18455550301");
    expect(await P.saveProfile(id, { tags: "a", block: "1", blockedReason: "x" }, {}, owner)).toBe(false);
    expect(await P.blockedBookingRefusal("+18455550301", "secretary", {})).toBeNull();
  });
  it("tags, own fields, referred by, ID note and checklist save, are logged, and filter", async () => {
    const id = await mk("+18455550302");
    expect(await P.saveProfile(id, { tags: "School, repeat, School", "field:School": "Bais Yaakov", referredBy: "Mrs. Cohen", idOnFile: "License seen Dec 3", checklist: "Signed form received" }, ALL_ON, sec)).toBe(true);
    const p = await P.profileOf(id);
    expect(p.tags).toEqual(["School", "repeat"]);
    expect(p.custom).toEqual({ School: "Bais Yaakov" });
    expect([p.referredBy, p.idOnFile]).toEqual(["Mrs. Cohen", "License seen Dec 3"]);
    expect(p.checklist).toEqual({ "Signed form received": true });
    expect(await P.customersMatching({ tag: "repeat" })).toContain(id);
    expect(await P.customersMatching({ tick: "Signed form received" })).toContain(id);
    expect(await P.customersMatching({ tick: "Prefers email" })).not.toContain(id);
    const log = await db.select().from(schema.auditLog);
    expect(log.some((r) => r.action === "customer.profile" && r.entityId === String(id))).toBe(true);
    expect(await P.saveProfile(id, { tags: "School, repeat" }, ALL_ON, sec)).toBe(false); // no change, no row
  });
  it("block: Owner only, needs a reason; staff refused at New Booking, the Owner may book", async () => {
    const id = await mk("+18455550303");
    await expect(P.saveProfile(id, { block: "1", blockedReason: "Unpaid damage" }, ALL_ON, sec)).rejects.toThrow(/Only the Owner/);
    await expect(P.saveProfile(id, { block: "1", blockedReason: " " }, ALL_ON, owner)).rejects.toThrow(/reason/);
    await P.saveProfile(id, { block: "1", blockedReason: "Unpaid damage" }, ALL_ON, owner);
    expect(await P.blockedBookingRefusal("+18455550303", "secretary", ALL_ON)).toMatch(/blocked: Unpaid damage/);
    expect(await P.blockedBookingRefusal("+18455550303", "owner", ALL_ON)).toBeNull();
    await P.saveProfile(id, { block: "0" }, ALL_ON, owner);
    expect(await P.blockedBookingRefusal("+18455550303", "secretary", ALL_ON)).toBeNull();
  });
  it("last contact (our text out) and last customer action (their text, call or booking)", async () => {
    const id = await mk("+18455550304");
    await db.insert(schema.messages).values([
      { direction: "out", contactPhone: "+18455550304", body: "x", createdAt: new Date("2026-11-01T12:00:00Z") },
      { direction: "in", contactPhone: "+18455550304", body: "y", createdAt: new Date("2026-11-05T12:00:00Z") },
    ] as never);
    const r = await P.lastContact(id);
    expect(r.lastContact?.toISOString()).toBe("2026-11-01T12:00:00.000Z");
    expect(r.lastAction?.toISOString()).toBe("2026-11-05T12:00:00.000Z");
  });
  it("the pages use it only behind the switches", () => {
    expect(readFileSync("src/app/admin/(app)/pos/actions.ts", "utf8")).toMatch(/blockedBookingRefusal\(phone, session\.role/);
    const list = readFileSync("src/app/admin/(app)/customers/page.tsx", "utf8");
    expect(list).toMatch(/const tagF = tagOn && tag/);
    expect(readFileSync("src/app/admin/(app)/customers/[id]/ProfileBox.tsx", "utf8")).toMatch(/if \(!P\.anyProfileOn\(st\) && !last && !files\) return null/);
  });
});
