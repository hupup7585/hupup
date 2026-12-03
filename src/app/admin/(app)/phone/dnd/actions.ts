"use server";

import { revalidatePath } from "next/cache";
import { currentStaff } from "@/lib/auth";
import { getSettings, saveSetting } from "@/lib/settings";
import { toE164 } from "@/lib/phone";
import { dndPhones } from "@/lib/ivr/routing";

/** New plan (RS #9): a staff member turns Do Not Disturb on or off for their own phone (Admin "staffDndWho" = "staff"). */
export async function setMyDnd(on: boolean) {
  const me = await currentStaff();
  if (!me) throw new Error("Please sign in.");
  const st = (await getSettings()) as Record<string, unknown>;
  if (me.role !== "owner" && st.staffDndWho !== "staff") throw new Error("Only the Owner can change Do Not Disturb.");
  const phone = toE164(me.phone);
  if (!phone) throw new Error("Your account has no phone number.");
  const list = dndPhones(st);
  if (on) list.add(phone);
  else list.delete(phone);
  await saveSetting("staffDndPhones" as never, [...list].join("\n") as never, me.userId ?? null, "Do Not Disturb page");
  revalidatePath("/admin/phone/dnd");
}
