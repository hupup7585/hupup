import { describe, expect, it, vi } from "vitest";

/* O40 (Phase 1): one switch stops every text and email; sign-in codes still go. Off = today. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/twilio-client", () => ({ getTwilio: () => ({ messages: { create: async () => ({ sid: "SM1", status: "queued" }), list: async () => [] } }) }));
vi.stubGlobal("fetch", async () => new Response(JSON.stringify({ id: "e1" }), { status: 200 }));

import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { SETTING_DEFAULTS, clearSettingsCache, saveSetting } from "@/lib/settings";
import { configDef } from "@/lib/config-registry";
import { PAUSED_NOTE } from "@/lib/emergency-pause";
import { sendEmail, sendSms } from "@/lib/notify";

const set = async (v: boolean) => (await saveSetting("emergencyPauseSends" as never, v as never), clearSettingsCache());

describe("O40 emergency pause", () => {
  it("off by default, in All Settings", () => {
    expect(SETTING_DEFAULTS.emergencyPauseSends).toBe(false);
    expect(configDef("emergencyPauseSends")).toMatchObject({ mode: "edit", type: "bool" });
  });
  it("on: texts and emails stop and are logged; codes still go; off again: as today", async () => {
    process.env.RESEND_API_KEY = "re_test";
    await set(true);
    const t = await sendSms("+18455550981", "Owner alert", { kind: "system", event: "owner_alert" });
    expect(t).toMatchObject({ sent: false, error: PAUSED_NOTE });
    expect(await sendEmail("p@example.com", "Order", "Hi", [], { record: false })).toEqual({ sent: false, error: PAUSED_NOTE });
    expect((await sendEmail("p@example.com", "Code", "1", [], { record: false, kind: "code" })).sent).toBe(true);
    expect((await sendSms("+18455550981", "Your code is 222222", { kind: "system", event: "login_code" })).error).not.toBe(PAUSED_NOTE);
    expect(await db.select().from(schema.auditLog).where(eq(schema.auditLog.action, "sms.paused"))).toHaveLength(1);
    await set(false);
    expect((await sendEmail("p@example.com", "Order", "Hi", [], { record: false })).sent).toBe(true);
    expect((await sendSms("+18455550981", "Owner alert", { kind: "system", event: "owner_alert" })).error).not.toBe(PAUSED_NOTE);
    delete process.env.RESEND_API_KEY;
  });
  it("audit Dec 3, 2026: held texts and held emails wait during the pause, and their tries are not used up", async () => {
    await set(true);
    const now = new Date("2026-12-08T16:00:00Z"); // a Tuesday, 11 AM New York
    const [m] = await db.insert(schema.messages).values({ direction: "out", kind: "system", event: "owner_alert", toNumber: "+18455550982", contactPhone: "+18455550982", body: "Held alert", status: "held", sendAfter: new Date(now.getTime() - 60_000) }).returning();
    const [e] = await db.insert(schema.heldEmails).values({ toAddress: "held@example.com", subject: "Held", body: "Hi", attachments: [], opts: {}, holdKind: "order", sendAt: new Date(now.getTime() - 60_000) } as never).returning();
    const { processHeldPromotions } = await import("@/lib/sms");
    const { sendHeldEmails } = await import("@/lib/held-emails");
    expect(await processHeldPromotions(now)).toEqual({ sent: 0, canceled: 0, rescheduled: 0 });
    for (let i = 0; i < 6; i++) expect(await sendHeldEmails(now)).toMatchObject({ sent: 0, waiting: "Emergency pause" });
    expect((await db.select().from(schema.messages).where(eq(schema.messages.id, m.id)))[0].status).toBe("held");
    const he = (await db.select().from(schema.heldEmails).where(eq(schema.heldEmails.id, e.id)))[0];
    expect(he).toMatchObject({ tries: 0, sentAt: null });
    await set(false);
  });
});
