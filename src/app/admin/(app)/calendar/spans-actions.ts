"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireOwner } from "@/lib/auth";
import { saveSetting } from "@/lib/settings";
import { CALENDAR_SPANS } from "@/lib/calendar-spans";

/** Calendar, "Week lengths" box (Owner only): a ticked length is offered on the Calendar; an unticked one is not. */
export async function saveCalendarSpansAction(form: FormData) {
  const owner = await requireOwner("/admin/calendar");
  const on = new Set(form.getAll("span").map(String));
  const off = CALENDAR_SPANS.map(([d]) => String(d)).filter((d) => !on.has(d));
  if (off.length === CALENDAR_SPANS.length) redirect("/admin/calendar?spansErr=1");
  await saveSetting("calendarSpansOff", off.join("\n"), owner.userId ?? null, "Calendar, week lengths");
  revalidatePath("/admin/calendar");
  redirect("/admin/calendar?spansSaved=1");
}
