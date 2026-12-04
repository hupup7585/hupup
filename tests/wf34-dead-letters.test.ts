import { describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";

/* WF-34 / CR-B18 / CR-B143: the "Gave Up" list with Try Again; deadLetterListOn, Off by default. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import { db, schema } from "@/lib/db";
import { SETTING_DEFAULTS } from "@/lib/settings";
import { deadLetters, retryHeldEmail } from "@/lib/dead-letters";
import { HELD_MAX_TRIES } from "@/lib/held-emails";

describe("dead-letter list", () => {
  it("Off by default; the section and the action check the switch", () => {
    expect(SETTING_DEFAULTS.deadLetterListOn).toBe(false);
    expect(readFileSync("src/app/admin/(app)/status/page.tsx", "utf8")).toContain("deadLetterListOn === true");
    expect(readFileSync("src/app/admin/(app)/status/email-actions.ts", "utf8")).toContain("deadLetterListOn !== true");
  });

  it("lists held emails that used every try and failed texts; Try Again starts the tries over once", async () => {
    const now = new Date();
    const [gave] = await db.insert(schema.heldEmails).values({ toAddress: "a@example.com", subject: "Receipt", body: "x", holdKind: "shabbos", sendAt: now, tries: HELD_MAX_TRIES, error: "Resend 500" }).returning();
    await db.insert(schema.heldEmails).values({ toAddress: "b@example.com", subject: "Still trying", body: "x", holdKind: "shabbos", sendAt: now, tries: 2 });
    await db.insert(schema.heldEmails).values({ toAddress: "c@example.com", subject: "Sent", body: "x", holdKind: "shabbos", sendAt: now, tries: HELD_MAX_TRIES, sentAt: now });
    await db.insert(schema.messages).values({ direction: "out", toNumber: "+18455550100", contactPhone: "+18455550100", fromNumber: "+18454157585", body: "hi", kind: "transactional", status: "failed", errorMessage: "carrier" } as never);
    const d = await deadLetters(now);
    expect(d.emails.map((e) => e.subject)).toEqual(["Receipt"]);
    expect(d.texts).toEqual([expect.objectContaining({ to: "...0100", error: "carrier" })]);
    expect(await retryHeldEmail(gave.id, { userId: 1 })).toBe(true);
    expect(await retryHeldEmail(gave.id, { userId: 1 })).toBe(false);
    expect((await deadLetters(now)).emails).toEqual([]);
    const log = await db.select().from(schema.auditLog);
    expect(log.map((l) => l.action)).toContain("dead_letter.retry");
  });
});
