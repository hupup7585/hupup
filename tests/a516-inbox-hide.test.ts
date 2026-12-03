/**
 * A516 (msg-other, Dec 3, 2026): the Owner hides one client email from other staff (switch inboxHideOn, Off).
 */
import { beforeAll, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";

vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import { db, schema } from "@/lib/db";
import { saveSetting, SETTING_DEFAULTS } from "@/lib/settings";
import * as hide from "@/lib/inbox-hide";
import * as folders from "@/lib/inbox-folders";
import { inboxUnreadCount } from "@/lib/inbox";

let a = 0;
let b = 0;
beforeAll(async () => {
  [{ id: a }] = await db.insert(schema.inboxEmails).values({ fromAddress: "client@example.com", subject: "Private question", textBody: "hi" }).returning();
  [{ id: b }] = await db.insert(schema.inboxEmails).values({ fromAddress: "other@example.com", subject: "Party", textBody: "hello" }).returning();
});

describe("A516 hide an email from staff", () => {
  it("is Off by default and has a setting, a label and an explanation", () => {
    expect(SETTING_DEFAULTS.inboxHideOn).toBe(false);
    expect(readFileSync("src/lib/config-registry.ts", "utf8")).toContain("inboxHideOn:");
    expect(readFileSync("src/lib/config-explanations.ts", "utf8")).toContain("inboxHideOn:");
    expect(readFileSync("drizzle/0181_inbox_hidden.sql", "utf8")).toMatch(/ADD COLUMN IF NOT EXISTS "hidden_at"/);
  });

  it("Off: staff see every email, even one with a hidden mark", async () => {
    await hide.setHidden(a, true, { userId: 1, name: "Owner" });
    expect(await hide.hidesFor("secretary")).toBe(false);
    expect(await hide.blockedFor("secretary", a)).toBe(false);
    const r = await folders.listEmails({ folder: "inbox", hideHidden: await hide.hidesFor("secretary") });
    expect(r.rows.map((x) => x.id)).toContain(a);
  });

  it("On: hidden from staff in the lists, the count, the thread and by link; the Owner still sees it", async () => {
    await saveSetting("inboxHideOn", true);
    expect(await hide.hidesFor("secretary")).toBe(true);
    expect(await hide.hidesFor("owner")).toBe(false);
    expect(await hide.blockedFor("secretary", a)).toBe(true);
    expect(await hide.blockedFor("secretary", b)).toBe(false);
    expect(await hide.blockedFor("owner", a)).toBe(false);
    const staff = await folders.listThreads({ folder: "inbox", hideHidden: true });
    expect(staff.rows.map((x) => x.id)).toEqual([b]);
    const owner = await folders.listThreads({ folder: "inbox", hideHidden: false });
    expect(owner.rows.map((x) => x.id).sort()).toEqual([a, b].sort());
    expect(await inboxUnreadCount(true)).toBe(1);
    expect(await inboxUnreadCount(false)).toBe(2);
    expect(await folders.threadEmails({ subject: "Private question", fromAddress: "client@example.com" }, true)).toEqual([]);
  });

  it("On: the customer page timeline leaves the hidden email out for staff, not for the Owner (audit Dec 3)", async () => {
    const { moreTimeline } = await import("@/lib/customer-timeline");
    const [cu] = await db.insert(schema.customers).values({ name: "Client", phone: "+18455550101", email: "client@example.com" }).returning();
    const o = { statusName: (s: string) => s, orderPath: (id: number) => `/admin/orders/${id}`, orderNumber: (id: number) => String(id), showMoney: false };
    const mails = (t: { kind: string; text: string }[]) => t.filter((x) => x.text.includes("Private question"));
    expect(mails(await moreTimeline(cu, { ...o, hideHidden: true }))).toEqual([]);
    expect(mails(await moreTimeline(cu, { ...o, hideHidden: false })).length).toBe(1);
    expect(readFileSync("src/app/admin/(app)/customers/[id]/page.tsx", "utf8")).toContain("hidesFor(staff.role)");
  });

  it("Show to Staff removes the mark; both are in the Activity log", async () => {
    await hide.setHidden(a, false, { userId: 1, name: "Owner" });
    expect(await hide.blockedFor("secretary", a)).toBe(false);
    const log = await db.select().from(schema.auditLog);
    expect(log.map((l) => l.action)).toEqual(expect.arrayContaining(["inbox.hidden", "inbox.shown"]));
    expect(await hide.setHidden(999999, true, { userId: 1, name: "Owner" })).toBe(false);
  });

  it("the open page, replies and the toolbar check the mark; only the Owner gets the button", () => {
    const page = readFileSync("src/app/admin/(app)/inbox/[id]/page.tsx", "utf8");
    expect(page).toContain("blockedFor(me.role, id)");
    expect(page).toContain('me.role === "owner"');
    expect(page).toContain("Hide From Staff");
    const actions = readFileSync("src/app/admin/(app)/inbox/actions.ts", "utf8");
    expect(actions).toContain("blockedFor(s.role, emailId)");
    expect(actions).toContain("blockedFor(me.role, n)");
    expect(actions).toMatch(/s\.role === "owner" && isDbId\(id\) && \(await hide\.inboxHideOn\(\)\)/);
  });
});
