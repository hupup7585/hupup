"use server";

import { isDbId } from "@/lib/db-id";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireOwner } from "@/lib/auth";
import { msgQuery } from "@/lib/url-message";

const BACK = "/admin/owner-settings/text-replies";
const unit = (v: FormDataEntryValue | null) => (["minutes", "hours", "days"].includes(String(v)) ? (String(v) as "minutes" | "hours" | "days") : "days");
const int = (v: FormDataEntryValue | null) => (String(v ?? "").trim() === "" ? null : Math.floor(Number(v)));

/** Add or save one text auto-reply (Owner only; logged who and when). */
export async function saveAutoReplyAction(fd: FormData) {
  const owner = await requireOwner("/admin/owner-settings/text-replies");
  const id = Number(fd.get("id")) || null;
  if (id !== null && !isDbId(id)) redirect(`${BACK}?${msgQuery("Not found.", "err")}`); // deep audit (Dec 1, 2026): a crafted id never reaches the database (Z24)
  const { saveAutoReply } = await import("@/lib/sms-auto-replies");
  // an attached file: kept with the texts' files (sent by MMS, or as a link when MMS cannot carry it)
  let fileId: number | null | undefined;
  const file = fd.get("file");
  if (fd.get("removeFile") === "on") fileId = null;
  if (file instanceof File && file.size) {
    if (file.size > 15 * 1024 * 1024) redirect(`${BACK}?${msgQuery("That file is too big (15 MB at most).", "err")}`);
    const { saveMessageFile } = await import("@/lib/message-files");
    const f = await saveMessageFile({ data: new Uint8Array(await file.arrayBuffer()), contentType: file.type || "application/octet-stream", fileName: file.name, direction: "out", contactPhone: "auto-reply", userId: owner.userId ?? null }).catch((e: Error) => redirect(`${BACK}?${msgQuery(e.message, "err")}`));
    fileId = f.id;
  }
  const after = Number(fd.get("afterReplyId")) || null;
  const r = await saveAutoReply(
    id,
    {
      keywords: String(fd.get("keywords") ?? ""),
      reply: String(fd.get("reply") ?? ""),
      enabled: fd.get("enabled") === "on",
      isCatalog: fd.get("isCatalog") === "on",
      repeatAmount: fd.get("repeatDefault") === "on" ? null : int(fd.get("repeatAmount")),
      repeatUnit: unit(fd.get("repeatUnit")),
      afterReplyId: after,
      afterAmount: int(fd.get("afterAmount")) ?? 1,
      afterUnit: unit(fd.get("afterUnit")),
      ...(fileId !== undefined ? { fileId } : {}),
    },
    owner.userId ?? null,
    (owner as { name?: string | null }).name ?? null,
  );
  revalidatePath(BACK);
  redirect(`${BACK}?${msgQuery(r.message, r.ok ? "ok" : "err")}`);
}

/** Delete one auto-reply: only by the Owner's own click (an "Are you sure?" first). */
export async function deleteAutoReplyAction(fd: FormData) {
  const owner = await requireOwner("/admin/owner-settings/text-replies");
  const { deleteAutoReply } = await import("@/lib/sms-auto-replies");
  if (!isDbId(Number(fd.get("id")))) redirect(`${BACK}?${msgQuery("Not found.", "err")}`); // deep audit (Dec 1, 2026): a crafted id never reaches the database (Z24)
  await deleteAutoReply(Number(fd.get("id")), owner.userId ?? null, (owner as { name?: string | null }).name ?? null);
  revalidatePath(BACK);
  redirect(`${BACK}?${msgQuery("Deleted.", "ok")}`);
}
