import { describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";

/* Coverage A495 (tasks on a lead) and A496 (appointments on a lead): switch inquiryTasksOn, Off; Task Manager only. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import { db, schema } from "@/lib/db";
import { SETTING_DEFAULTS } from "@/lib/settings";
import { addInquiryTask, checkTaskInput, inquiryMark, inquiryTasksOn, tasksForInquiries } from "@/lib/inquiry-tasks";

describe("A495/A496 tasks and appointments on an inquiry", () => {
  it("Off by default", () => {
    expect((SETTING_DEFAULTS as Record<string, unknown>).inquiryTasksOn).toBe(false);
    expect(inquiryTasksOn({})).toBe(false);
    expect(inquiryTasksOn({ inquiryTasksOn: true })).toBe(true);
  });
  it("checks the form", () => {
    expect(checkTaskInput({ kind: "x", title: "a", date: "", time: "" }).ok).toBe(false);
    expect(checkTaskInput({ kind: "task", title: " ", date: "", time: "" })).toMatchObject({ ok: false });
    expect(checkTaskInput({ kind: "appointment", title: "Site visit", date: "2026-12-10", time: "" })).toMatchObject({ ok: false, error: /date and a time/ });
    expect(checkTaskInput({ kind: "task", title: "Call", date: "", time: "10:00" })).toMatchObject({ ok: false, error: /time needs a date/ });
    expect(checkTaskInput({ kind: "task", title: "Call", date: "2026-02-30", time: "" })).toMatchObject({ ok: false });
    expect(checkTaskInput({ kind: "appointment", title: "Visit", date: "2026-12-10", time: "14:30" })).toMatchObject({ ok: true, date: "2026-12-10", time: "14:30" });
  });
  it("adds to the Task Manager, assigned like the inquiry, listed under it, and logged in its history", async () => {
    const [u] = await db.insert(schema.adminUsers).values({ name: "Sec", phone: "+18455550100", role: "secretary", active: true } as never).returning();
    const [q] = await db.insert(schema.websiteInquiries).values({ kind: "contact", name: "A", phone: "+18455550101", assignedTo: u.id }).returning();
    const [q2] = await db.insert(schema.websiteInquiries).values({ kind: "contact", name: "B", phone: "+18455550102" }).returning();
    expect((await addInquiryTask(q.id, { kind: "task", title: "Call back", date: "", time: "" }, { userId: u.id, name: "Sec" })).ok).toBe(true);
    expect((await addInquiryTask(q.id, { kind: "appointment", title: "Site visit", date: "2026-12-10", time: "14:30" }, { userId: u.id, name: "Sec" })).ok).toBe(true);
    expect((await addInquiryTask(999999, { kind: "task", title: "x", date: "", time: "" }, { userId: null, name: "x" })).ok).toBe(false);
    const m = await tasksForInquiries([q.id, q2.id]);
    expect(m.has(q2.id)).toBe(false);
    const list = m.get(q.id)!;
    expect(list.map((t) => t.title).sort()).toEqual(["Appointment: Site visit", "Call back"]);
    expect(list.every((t) => t.assignedTo === u.id && t.notes!.startsWith(inquiryMark(q.id)) && t.orderId === null)).toBe(true);
    expect(list.find((t) => t.dueTime)?.dueDate).toBe("2026-12-10");
    // inquiry 1's mark never matches inquiry 10's tasks
    expect(inquiryMark(1).endsWith("]")).toBe(true);
    const [after] = await db.select().from(schema.websiteInquiries).where((await import("drizzle-orm")).eq(schema.websiteInquiries.id, q.id));
    expect(JSON.stringify(after.history)).toContain("added appointment: Appointment: Site visit");
  });
  it("the page shows the form only while on; the action checks the switch and staff", () => {
    const page = readFileSync("src/app/admin/(app)/inquiries/page.tsx", "utf8");
    expect(page).toContain("{tasksOn && (");
    const act = readFileSync("src/app/admin/(app)/inquiries/actions.ts", "utf8");
    expect(act).toMatch(/addInquiryTaskAction[\s\S]*requireStaff\(\["owner", "secretary"\]\)[\s\S]*inquiryTasksOn/);
  });
});
