"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { requireStaff } from "@/lib/auth";
import { getSettings } from "@/lib/settings";
import { isDbId } from "@/lib/db-id";
import { msgQuery } from "@/lib/url-message";
import { orderPath } from "@/lib/order-path";

/** New plan (Abraham's list, Dec 3, 2026): the order page's Notes Thread, Files, Checklist, Lost and Coordinator boxes. */
type Lib = typeof import("@/lib/order-extras");
async function start(fd: FormData, sw: (lib: Lib, st: Record<string, unknown>) => boolean, anchor: string) {
  const me = await requireStaff(["owner", "secretary"]);
  const id = Number(fd.get("orderId"));
  if (!isDbId(id)) redirect("/admin/orders");
  const lib = await import("@/lib/order-extras");
  const st = (await getSettings()) as unknown as Record<string, unknown>;
  const back = (m: string) => redirect(`${orderPath(id)}?${msgQuery(m)}${anchor}`);
  if (!sw(lib, st)) back("This is turned off in Settings.");
  return { id, me, lib, back };
}
async function run(id: number, ok: string, lib: Lib, back: (m: string) => never, fn: () => Promise<unknown>) {
  let message = ok;
  try {
    await fn();
  } catch (e) {
    if (!(e instanceof lib.ExtrasError)) throw e;
    message = `Not saved: ${e.message}`;
  }
  revalidatePath(orderPath(id));
  back(message);
}

export async function addThreadNoteAction(fd: FormData) {
  const { id, me, lib, back } = await start(fd, (l, s) => l.orderThreadOn(s), "#notes-thread");
  // record: addThreadNote writes the auditLog row "order.thread_note"
  await run(id, "Note added.", lib, back, () => lib.addThreadNote(id, fd.get("body"), { userId: me.userId ?? null }));
}

export async function addChecklistAction(fd: FormData) {
  const { id, me, lib, back } = await start(fd, (l, s) => l.orderChecklistOn(s), "#order-checklist");
  // record: addCheck writes the auditLog row "order.checklist"
  await run(id, "To-do added.", lib, back, () => lib.addCheck(id, fd.get("text"), fd.get("color"), { userId: me.userId ?? null }));
}

export async function toggleChecklistAction(fd: FormData) {
  const { id, me, lib, back } = await start(fd, (l, s) => l.orderChecklistOn(s), "#order-checklist");
  // record: toggleCheck writes the auditLog row "order.checklist"
  await run(id, "To-do updated.", lib, back, () => lib.toggleCheck(id, Number(fd.get("index")), { userId: me.userId ?? null }));
}

export async function setLostAction(fd: FormData) {
  const { id, me, lib, back } = await start(fd, (l, s) => l.orderLostOn(s), "#order-lost");
  const lost = fd.get("lost") === "1";
  // record: setLost writes the auditLog row "order.lost" or "order.lost_undone"
  await run(id, lost ? "Marked lost." : "No longer marked lost.", lib, back, () => lib.setLost(id, lost, fd.get("reason"), { userId: me.userId ?? null }));
}

export async function setCoordinatorAction(fd: FormData) {
  const { id, me, lib, back } = await start(fd, (l, s) => l.orderCoordinatorOn(s), "#order-coordinator");
  const raw = String(fd.get("coordinatorId") ?? "");
  const cid = raw ? Number(raw) : null;
  if (cid !== null && !isDbId(cid)) back("Choose a staff member from the list.");
  // record: setCoordinator writes the auditLog row "order.coordinator"
  await run(id, "Coordinator saved.", lib, back, () => lib.setCoordinator(id, cid, fd.get("project"), { userId: me.userId ?? null }));
}

export async function addOrderFileAction(fd: FormData) {
  const { id, me, lib, back } = await start(fd, (l, s) => l.recordFilesOn(s), "#order-files");
  const f = fd.get("file");
  if (!(f instanceof File)) back("Choose a file first.");
  const file = f as File;
  // record: addRecordFile writes the auditLog row "order.file_added"
  await run(id, "File added.", lib, back, async () => lib.addRecordFile({ type: "order", id }, { name: file.name, type: file.type, data: new Uint8Array(await file.arrayBuffer()) }, { userId: me.userId ?? null }));
}

export async function attachTextFileAction(fd: FormData) {
  const { id, me, lib, back } = await start(fd, (l, s) => l.recordFilesOn(s), "#order-files");
  const fid = Number(fd.get("messageFileId"));
  if (!isDbId(fid)) back("That file was not found.");
  // record: attachTextFile writes the auditLog row "order.file_added"
  await run(id, "File added to the order.", lib, back, () => lib.attachTextFile(id, fid, { userId: me.userId ?? null }));
}

export async function removeOrderFileAction(fd: FormData) {
  const { id, me, lib, back } = await start(fd, (l, s) => l.recordFilesOn(s), "#order-files");
  const fid = Number(fd.get("fileId"));
  if (!isDbId(fid)) back("That file was not found.");
  // record: removeRecordFile writes the auditLog row "order.file_removed"
  await run(id, "File removed from the list (kept in the history).", lib, back, () => lib.removeRecordFile(fid, { userId: me.userId ?? null }));
}
