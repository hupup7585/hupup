"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireOwner } from "@/lib/auth";
import { msgQuery } from "@/lib/url-message";

const BACK = "/admin/owner-settings/staff-schedule";

/** Admin idea #5 (staffScheduleEditorOn, Off): save the grid as the same schedule text. Owner only; logged in Activity. */
export async function saveScheduleGridAction(f: FormData) {
  const owner = await requireOwner(BACK);
  const { getSettings, saveSetting } = await import("@/lib/settings");
  const st = (await getSettings()) as unknown as Record<string, unknown>;
  const sch = await import("@/lib/staff-schedules");
  if (!sch.scheduleEditorOn(st)) redirect(`${BACK}?${msgQuery("The grid editor is turned off in Settings.", "err")}`);
  const text = sch.formatSchedules(sch.schedulesFromForm(f, Number(f.get("count")) || 0));
  if (text.length > 4000) redirect(`${BACK}?${msgQuery("Too many lines. Remove some days off and save again.", "err")}`);
  const { pageSaveTag } = await import("@/lib/page-undo");
  const { db, schema } = await import("@/lib/db");
  await saveSetting("staffSchedules" as never, text as never, owner.userId, pageSaveTag("Staff Schedule page"));
  await db.insert(schema.auditLog).values({ userId: owner.userId, action: "settings.staff_schedule", entityType: "settings", entityId: "staffSchedules", before: { staffSchedules: st.staffSchedules }, after: { staffSchedules: text } });
  revalidatePath(BACK);
  redirect(`${BACK}?${msgQuery("Saved.", "ok")}`);
}
