import { asc, eq, like, or } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { isValidISO } from "@/lib/dates";

/**
 * Coverage A495 (tasks on a lead) and A496 (appointments on a lead), Complete Rental System Appendix A. Built behind a
 * switch by Abraham's rule (Dec 3, 2026, 1:39 PM): "inquiryTasksOn", Off = today's Website Inquiries page.
 * On: each inquiry has a small form to add a follow-up task or an appointment (a call back or a site visit at a date
 * and time). It is saved in the existing Task Manager (no new table), assigned to whoever the inquiry is assigned to,
 * with the inquiry number in the task's notes (nothing else from the inquiry is copied), and listed under the inquiry.
 * Staff only; the customer is never told and nothing is booked, held or charged. Admin words only.
 */
export const TASK_KINDS = { task: "Task", appointment: "Appointment" } as const;
export type TaskKind = keyof typeof TASK_KINDS;
export const inquiryMark = (id: number) => `[Website inquiry ${id}]`;
const on = (v: unknown) => v === true || v === "true" || v === "on";
export const inquiryTasksOn = (s: Record<string, unknown>) => on(s.inquiryTasksOn);

export type TaskInput = { kind: string; title: string; date: string; time: string };
export function checkTaskInput(i: TaskInput): { ok: true; kind: TaskKind; title: string; date: string | null; time: string | null } | { ok: false; error: string } {
  const kind = i.kind === "appointment" ? "appointment" : i.kind === "task" ? "task" : null;
  if (!kind) return { ok: false, error: "Pick a task or an appointment." };
  const title = String(i.title ?? "").replace(/\s+/g, " ").trim();
  if (!title || title.length > 200) return { ok: false, error: "Write what to do, up to 200 characters." };
  const date = String(i.date ?? "").trim();
  const time = String(i.time ?? "").trim();
  if (date && !isValidISO(date)) return { ok: false, error: "That date is not valid." };
  if (time && !/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) return { ok: false, error: "That time is not valid." };
  if (kind === "appointment" && (!date || !time)) return { ok: false, error: "An appointment needs a date and a time." };
  if (time && !date) return { ok: false, error: "A time needs a date." };
  return { ok: true, kind, title, date: date || null, time: time || null };
}

/** Adds the task (never touches orders, availability or the customer record). */
export async function addInquiryTask(inquiryId: number, input: TaskInput, by: { userId: number | null; name: string }): Promise<{ ok: boolean; message: string }> {
  const c = checkTaskInput(input);
  if (!c.ok) return { ok: false, message: c.error };
  const [q] = await db.select().from(schema.websiteInquiries).where(eq(schema.websiteInquiries.id, inquiryId)).limit(1);
  if (!q) return { ok: false, message: "That inquiry was not found." };
  const title = c.kind === "appointment" ? `Appointment: ${c.title}` : c.title;
  await db.insert(schema.tasks).values({
    title: title.slice(0, 220),
    notes: `${inquiryMark(inquiryId)} Open it in Website Inquiries.`,
    dueDate: c.date,
    dueTime: c.time,
    assignedTo: q.assignedTo,
    createdBy: by.userId,
  });
  const history = [...((q.history as unknown[]) ?? []), { at: new Date().toISOString(), by: by.name, what: `added ${TASK_KINDS[c.kind].toLowerCase()}: ${title}` }];
  await db.update(schema.websiteInquiries).set({ history, updatedAt: new Date() }).where(eq(schema.websiteInquiries.id, inquiryId));
  return { ok: true, message: `${TASK_KINDS[c.kind]} added. It is in Tasks too.` };
}

/** The tasks of these inquiries (by the mark at the start of their notes), soonest first; one query (audit Dec 3). */
export async function tasksForInquiries(ids: number[]): Promise<Map<number, (typeof schema.tasks.$inferSelect)[]>> {
  const out = new Map<number, (typeof schema.tasks.$inferSelect)[]>();
  const want = [...new Set(ids.filter((i) => Number.isInteger(i) && i > 0))];
  if (!want.length) return out;
  const rows = await db
    .select()
    .from(schema.tasks)
    .where(or(...want.map((id) => like(schema.tasks.notes, `${inquiryMark(id)}%`))))
    .orderBy(asc(schema.tasks.dueDate), asc(schema.tasks.id));
  for (const r of rows) {
    const m = /^\[Website inquiry (\d+)\]/.exec(r.notes ?? "");
    const id = m ? Number(m[1]) : NaN;
    if (want.includes(id)) out.set(id, [...(out.get(id) ?? []), r]);
  }
  return out;
}
