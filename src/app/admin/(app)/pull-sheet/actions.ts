"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { requireStaff } from "@/lib/auth";
import { getSettings } from "@/lib/settings";
import { isDbId } from "@/lib/db-id";
import { msgQuery } from "@/lib/url-message";

/** New plan pull sheet (Dec 3, 2026): set a line's stage, close or open a stop (pullSheetOn, Off). Staff notes only. */
async function start(fd: FormData) {
  const me = await requireStaff(["owner", "secretary"]);
  const P = await import("@/lib/pull-sheet");
  const st = (await getSettings()) as unknown as Record<string, unknown>;
  const day = String(fd.get("day") ?? "");
  const back = String(fd.get("back") ?? "").replace(/[^\w=&.:-]/g, "").slice(0, 300);
  const go = (m: string): never => redirect(`/admin/pull-sheet?${back ? `${back}&` : ""}${msgQuery(m, "pm")}`);
  if (!P.pullSheetOn(st)) go("The pull sheet is turned off in Settings.");
  const orderId = Number(fd.get("orderId"));
  if (!isDbId(orderId)) go("Not found.");
  return { me, P, st, day, orderId, go };
}

export async function setStageAction(fd: FormData) {
  const { me, P, st, day, orderId, go } = await start(fd);
  try {
    // record: setStage writes the auditLog row "pull.stage"
    await P.setStage(day, orderId, String(fd.get("stop") ?? ""), String(fd.get("key") ?? ""), String(fd.get("stage") ?? ""), Number(fd.get("qty") ?? 0), st, { userId: me.userId ?? null });
  } catch (e) {
    if (!(e instanceof P.PullError)) throw e;
    go(`Not saved: ${e.message}`);
  }
  revalidatePath("/admin/pull-sheet");
  go("Saved.");
}

export async function setClosedAction(fd: FormData) {
  const { me, P, day, orderId, go } = await start(fd);
  const close = fd.get("close") === "1";
  try {
    // record: setClosed writes the auditLog row "pull.close"
    await P.setClosed(day, orderId, String(fd.get("stop") ?? ""), close, { userId: me.userId ?? null });
  } catch (e) {
    if (!(e instanceof P.PullError)) throw e;
    go(`Not saved: ${e.message}`);
  }
  revalidatePath("/admin/pull-sheet");
  go(close ? "Stop closed." : "Stop opened again.");
}
