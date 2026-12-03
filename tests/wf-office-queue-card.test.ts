import { readFileSync } from "node:fs";
import { beforeAll, describe, expect, it, vi } from "vitest";

/* New plan WF-4.1-1 / 4.1-5 / 4.1-6 (Dec 3, 2026): the Office To-Do Dashboard card (off until ticked): staff holds still
 * on, voicemails not heard yet (never the Owner's personal box for others), open tasks per person, each by permission. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import { db, schema } from "@/lib/db";
import { officeQueue } from "@/lib/problem-cards";
import { OPT_IN_CARDS, dashboardCardsOptIn } from "@/lib/dashboard-cards";

const TODAY = "2027-07-10";
let secretary = 0;
beforeAll(async () => {
  const [owner] = await db.insert(schema.adminUsers).values({ name: "Owner Oq", phone: "+18455550801", role: "owner" }).returning();
  secretary = (await db.insert(schema.adminUsers).values({ name: "Office Oq", phone: "+18455550802", role: "secretary" }).returning())[0].id;
  const [c] = await db.insert(schema.customers).values({ name: "Hold Customer", phone: "+18455550803" }).returning();
  await db.insert(schema.orders).values({ status: "ON_HOLD", channel: "POS", customerId: c.id, eventDate: "2027-07-20", pickupDate: "2027-07-21", subtotalCents: 0, holdExpiresAt: new Date(Date.now() + 86_400_000) });
  await db.insert(schema.orders).values({ status: "ON_HOLD", channel: "POS", customerId: c.id, eventDate: "2027-07-22", pickupDate: "2027-07-23", subtotalCents: 0, holdExpiresAt: new Date(Date.now() - 60_000) }); // ended
  const [main] = await db.insert(schema.voicemailBoxes).values({ name: "Main Oq", isMain: true }).returning();
  const [mine] = await db.insert(schema.voicemailBoxes).values({ name: "Owner box Oq", ownerUserId: owner.id, boxNumber: "781" }).returning();
  const vm = (boxId: number, n: string, extra: Partial<typeof schema.voicemails.$inferInsert> = {}) => db.insert(schema.voicemails).values({ boxId, recordingSid: `RE-oq-${n}`, recordingUrl: "https://example.invalid/r", ...extra });
  await vm(main.id, "1");
  await vm(main.id, "2", { heardAt: new Date() });
  await vm(mine.id, "3");
  await db.insert(schema.tasks).values([
    { title: "Call back", assignedTo: secretary, status: "todo", dueDate: "2027-07-01" },
    { title: "Order stakes", assignedTo: secretary, status: "in_progress", dueDate: "2027-07-30" },
    { title: "Old one", assignedTo: secretary, status: "done", dueDate: "2027-07-01" },
    { title: "Nobody yet", status: "todo" },
  ]);
});

describe("WF-4.1 Office To-Do card", () => {
  it("is off until the Owner ticks it", () => {
    expect(OPT_IN_CARDS.officeQueue).toMatch(/Office to-do/);
    expect(dashboardCardsOptIn("").has("officeQueue")).toBe(false);
    expect(dashboardCardsOptIn("officeQueue").has("officeQueue")).toBe(true);
  });
  it("the Owner sees holds still on, every unheard voicemail and open tasks per person", async () => {
    const q = await officeQueue({ userId: null, role: "owner" }, TODAY);
    expect(q.holds).toHaveLength(1);
    expect(q.holds![0]).toMatchObject({ customer: "Hold Customer", eventDate: "2027-07-20" });
    expect(q.unheardVoicemails).toBe(2);
    expect(q.tasks).toEqual(expect.arrayContaining([{ name: "Office Oq", open: 2, overdue: 1 }, { name: "Not assigned", open: 1, overdue: 0 }]));
  });
  it("others never count the Owner's personal box; parts they may not open are left out", async () => {
    const q = await officeQueue({ userId: secretary, role: "secretary" }, TODAY);
    expect(q.unheardVoicemails).toBe(1); // the Main box only (Secretary preset has Voicemail)
    expect(q.holds).not.toBeNull();
    const driver = await officeQueue({ userId: null, role: "delivery" }, TODAY);
    expect(driver.holds).toBeNull();
    expect(driver.unheardVoicemails).toBeNull();
  });
  it("the Dashboard shows it only when ticked", () => {
    expect(readFileSync("src/app/admin/(app)/page.tsx", "utf8")).toContain('{onOpt("officeQueue") && <OfficeQueueCard staff={staff} today={today} />}');
  });
});
