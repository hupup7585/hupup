import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";

/*
 * Admin deep audit (Dec 4, 2026): the audit sweep now follows helpers in the same file (the staff page's log() helper)
 * and knows the Admin library helpers that write a record themselves. Each helper it trusts is proved here by the
 * record line inside it. Removing or adding an inbox label now leaves a record too, and removing one keeps which emails
 * had it.
 */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { createLabel, removeLabel } from "@/lib/inbox-folders";
import { ADMIN_NOT_A_CHANGE, auditSweep } from "../scripts/audit-sweep";

function body(file: string, fn: string): string {
  const s = readFileSync(file, "utf8");
  const at = s.indexOf(`export async function ${fn}(`);
  expect(at, `${fn} in ${file}`).toBeGreaterThanOrEqual(0);
  const next = s.indexOf("\nexport ", at + 10);
  return s.slice(at, next < 0 ? s.length : next);
}

const PROOF: [string, string, RegExp][] = [
  ["src/lib/config-versions.ts", "resetToOriginal", /schema\.auditLog\).values\(\{ userId, action: "config\.reset_drafted"/],
  ["src/lib/staff-access.ts", "setAccessEnd", /schema\.auditLog\)\.values\(\{ userId: byUserId, action: clear \? "staff\.access_end_cleared"/],
  ["src/lib/two-step.ts", "resetTwoStep", /action: "staff\.two_step_reset"/],
  ["src/lib/known-devices.ts", "removeDevice", /action: "auth\.device_removed"/],
  ["src/lib/sms-auto-replies.ts", "setAutoReplyOn", /action: on \? "auto_reply\.on_approved" : "auto_reply\.off"/],
  ["src/lib/units.ts", "setUnitStatus", /action: "unit\.status"/],
  ["src/lib/unit-care.ts", "recordCare", /action: `unit\.care_\$\{kind\}`/],
  ["src/lib/api-keys.ts", "setPagePassword", /logKeys\(who, "page_password_set"\)/],
  ["src/lib/api-keys.ts", "checkCode", /logKeys\(who, "unlocked"\)/],
  ["src/lib/setting-publish.ts", "publishNow", /publishDraft\(key, d\.id, userId/],
  ["src/lib/hand-price.ts", "setHandPrice", /schema\.auditLog\)\.values\(/],
  ["src/lib/inbox-folders.ts", "createLabel", /action: "inbox\.label_created"/],
  ["src/lib/inbox-folders.ts", "removeLabel", /action: "inbox\.label_removed"/],
];

describe("Admin deep audit: every Admin change leaves a record", () => {
  it.each(PROOF)("%s %s writes its own record", (file, fn, line) => {
    expect(body(file, fn)).toMatch(line);
  });
  it("the shared publish step and the keys log write their records", () => {
    expect(body("src/lib/config-versions.ts", "publishDraft")).toMatch(/action: def\.wording \? "config\.words_approved_published" : "config\.published"/);
    expect(body("src/lib/api-keys.ts", "logKeys")).toContain("schema.apiKeysLog");
  });
  it("the sweep follows a helper in the same file: no staff page action is listed", () => {
    const gaps = auditSweep().filter((x) => x.changes && !x.recorded).map((x) => `${x.file.replace(/\\/g, "/")} ${x.action}`);
    expect(gaps.filter((g) => /admin\/\(app\)\/(staff|inbox|units|keys|config|owner-settings\/(field-actions|words|auto-replies)|settings\/look-actions|message-triggers)\//.test(g) || /hand-price-actions/.test(g))).toEqual([]);
  });
  it("marking an email read or unread is the one Admin action listed as everyday reading: it only sets the read time", () => {
    expect([...ADMIN_NOT_A_CHANGE]).toEqual(["inbox/actions.ts setReadAction"]);
    const b = body("src/lib/inbox.ts", "setRead");
    expect(b).toMatch(/\.set\(\{ readAt: /);
    expect(b).not.toMatch(/\.insert\(|\.delete\(|saveSetting/);
  });
  it("adding and removing a label are recorded; removing keeps which emails had it", async () => {
    await createLabel("Party Quotes", "", 7);
    await createLabel("Party Quotes", "", 7); // already there: no second record
    const [em] = await db.insert(schema.inboxEmails).values({ messageId: "m-label-1", fromAddress: "a@example.com", subject: "Hi", labels: ["Party Quotes"] } as never).returning({ id: schema.inboxEmails.id });
    await removeLabel("Party Quotes", 7);
    await removeLabel("Party Quotes", 7); // gone already: nothing more
    const made = await db.select().from(schema.auditLog).where(eq(schema.auditLog.action, "inbox.label_created"));
    const gone = await db.select().from(schema.auditLog).where(eq(schema.auditLog.action, "inbox.label_removed"));
    expect(made).toHaveLength(1);
    expect(gone).toHaveLength(1);
    expect(gone[0].userId).toBe(7);
    expect(gone[0].before).toMatchObject({ name: "Party Quotes", emailIds: [em.id] });
    const [after] = await db.select({ labels: schema.inboxEmails.labels }).from(schema.inboxEmails).where(eq(schema.inboxEmails.id, em.id));
    expect(after.labels).toEqual([]);
  });
});
