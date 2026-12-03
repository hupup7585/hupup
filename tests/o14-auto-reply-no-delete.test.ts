import { describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";

/* O-14 (deep check, Dec 2, 2026; Other's part of Books B-19): a failed email auto-reply no longer deletes its activity
   log row; a "failed" row is added next to it, and the reply can go out again on the next email. */
const h = vi.hoisted(() => ({ fail: true, sent: [] as string[] }));
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/notify", async (orig) => ({
  ...(await orig<typeof import("@/lib/notify")>()),
  sendEmail: async (to: string) => (to === "owner@example.com" ? { sent: true } : h.fail ? { sent: false, error: "down" } : (h.sent.push(to), { sent: true })),
  sendSms: async () => ({ sent: true }),
}));

import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { saveAutoReply, setAutoReplyOn, type AutoReplyInput } from "@/lib/sms-auto-replies";
import { handleEmailAutoReply } from "@/lib/email-auto-replies";

process.env.ADMIN_EMAIL = "owner@example.com";
const base: AutoReplyInput = { keywords: "", reply: "", enabled: true, isCatalog: false, repeatAmount: 1, repeatUnit: "days", afterReplyId: null, afterAmount: 1, afterUnit: "hours" };
const NOON = new Date("2026-12-02T17:00:00Z");

describe("email auto-reply: the activity log is never deleted from", () => {
  it("a failed send is recorded, not deleted, and the next email is answered", async () => {
    const r = await saveAutoReply(null, { ...base, channel: "email", keywords: "PRICES", reply: "Our prices are on the website." }, null, "Owner");
    await setAutoReplyOn(r.id!, true, null, "Owner");
    expect((await handleEmailAutoReply({ from: "sara@example.org", subject: "prices", now: NOON })).reason).toBe("send_failed");
    const rows = await db.select().from(schema.auditLog).where(eq(schema.auditLog.entityType, "email_auto_reply"));
    expect(rows.map((x) => x.action).sort()).toEqual(["email_auto_reply.failed", "email_auto_reply.sent"]);
    h.fail = false;
    expect((await handleEmailAutoReply({ from: "sara@example.org", subject: "prices", now: new Date(NOON.getTime() + 60_000) })).replied).toBe(true);
    expect(h.sent).toEqual(["sara@example.org"]);
    // and a real send still counts: a repeat inside the day is not answered again
    expect((await handleEmailAutoReply({ from: "sara@example.org", subject: "prices", now: new Date(NOON.getTime() + 120_000) })).reason).toBe("repeat");
  });
  it("no delete from audit_log in the auto-reply code", () => {
    expect(readFileSync("src/lib/email-auto-replies.ts", "utf8")).not.toMatch(/delete\(schema\.auditLog\)/);
  });
});
