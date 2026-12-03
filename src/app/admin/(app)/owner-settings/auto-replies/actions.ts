"use server";

import { isDbId } from "@/lib/db-id";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireOwner } from "@/lib/auth";
import { msgQuery } from "@/lib/url-message";

const BACK = "/admin/owner-settings/auto-replies";
const unit = (v: FormDataEntryValue | null) => (["minutes", "hours", "days"].includes(String(v)) ? (String(v) as "minutes" | "hours" | "days") : "days");
const int = (v: FormDataEntryValue | null) => (String(v ?? "").trim() === "" ? null : Math.floor(Number(v)));
const who = (o: unknown) => (o as { name?: string | null }).name ?? null;

/** Add or save one automatic reply, text or email (Owner only; logged who and when). New or changed words are saved Off. */
export async function saveAutoReplyAction(fd: FormData) {
  const owner = await requireOwner("/admin/owner-settings/auto-replies");
  const id = Number(fd.get("id")) || null;
  if (id !== null && !isDbId(id)) redirect(`${BACK}?${msgQuery("Not found.", "err")}`); // deep audit (Dec 1, 2026): a crafted id never reaches the database (Z24)
  const channel = fd.get("channel") === "email" ? "email" : "sms";
  const { saveAutoReply } = await import("@/lib/sms-auto-replies");
  let fileId: number | null | undefined;
  const file = fd.get("file");
  if (fd.get("removeFile") === "on") fileId = null;
  if (file instanceof File && file.size) {
    if (file.size > 15 * 1024 * 1024) redirect(`${BACK}?${msgQuery("That file is too big (15 MB at most).", "err")}`);
    const { saveMessageFile } = await import("@/lib/message-files");
    const f = await saveMessageFile({ data: new Uint8Array(await file.arrayBuffer()), contentType: file.type || "application/octet-stream", fileName: file.name, direction: "out", contactPhone: "auto-reply", userId: owner.userId ?? null }).catch((e: Error) => redirect(`${BACK}?${msgQuery(e.message, "err")}`));
    fileId = f.id;
  }
  const active = String(fd.get("activeHours") ?? "always");
  const r = await saveAutoReply(
    id,
    {
      channel,
      keywords: String(fd.get("keywords") ?? ""),
      reply: String(fd.get("reply") ?? ""),
      enabled: fd.get("enabled") === "on",
      isCatalog: fd.get("isCatalog") === "on",
      repeatAmount: fd.get("repeatDefault") === "on" ? null : int(fd.get("repeatAmount")),
      repeatUnit: unit(fd.get("repeatUnit")),
      afterReplyId: channel === "sms" ? Number(fd.get("afterReplyId")) || null : null,
      afterAmount: int(fd.get("afterAmount")) ?? 1,
      afterUnit: unit(fd.get("afterUnit")),
      emailMatch: fd.get("emailMatch") === "any" ? "any" : "subject",
      emailSubject: String(fd.get("emailSubject") ?? ""),
      activeHours: (["always", "closed", "shabbos"].includes(active) ? active : "always") as "always" | "closed" | "shabbos",
      ...(fileId !== undefined ? { fileId } : {}),
    },
    owner.userId ?? null,
    who(owner),
  );
  revalidatePath(BACK);
  redirect(`${BACK}?${msgQuery(r.message, r.ok ? "ok" : "err")}` + (channel === "email" ? "#email" : "#sms")); // back to its own list
}

/** The Owner's On | Off. On approves the reply's exact words (it is the Owner's own approval, logged). */
export async function setAutoReplyOnAction(fd: FormData) {
  const owner = await requireOwner("/admin/owner-settings/auto-replies");
  const { setAutoReplyOn } = await import("@/lib/sms-auto-replies");
  if (!isDbId(Number(fd.get("id")))) redirect(`${BACK}?${msgQuery("Not found.", "err")}`); // deep audit (Dec 1, 2026): a crafted id never reaches the database (Z24)
  const r = await setAutoReplyOn(Number(fd.get("id")), fd.get("enabled") === "on", owner.userId ?? null, who(owner));
  revalidatePath(BACK);
  redirect(`${BACK}?${msgQuery(r.message, r.ok ? "ok" : "err")}`);
}

/** Delete one automatic reply: only by the Owner's own click (an "Are you sure?" first). */
export async function deleteAutoReplyAction(fd: FormData) {
  const owner = await requireOwner("/admin/owner-settings/auto-replies");
  const { deleteAutoReply } = await import("@/lib/sms-auto-replies");
  if (!isDbId(Number(fd.get("id")))) redirect(`${BACK}?${msgQuery("Not found.", "err")}`); // deep audit (Dec 1, 2026): a crafted id never reaches the database (Z24)
  await deleteAutoReply(Number(fd.get("id")), owner.userId ?? null, who(owner));
  revalidatePath(BACK);
  redirect(`${BACK}?${msgQuery("Deleted.", "ok")}`);
}

/** Who gets email automatic replies (Q64, Dec 2, 2026): the selector and the trusted list. Owner only; logged, with Undo in All Settings. */
export async function saveEmailTrustAction(fd: FormData) {
  const owner = await requireOwner("/admin/owner-settings/auto-replies");
  const { TRUST_KEY, TRUST_LIST_KEY, trustOf, checkTrustedList, trustedEntries } = await import("@/lib/email-auto-reply-trust");
  const { getSettings } = await import("@/lib/settings");
  const { publishNow } = await import("@/lib/setting-publish");
  const who = trustOf(fd.get("who"));
  const list = trustedEntries(String(fd.get("trusted") ?? "")).join("\n");
  const bad = checkTrustedList(list) ?? (who === "list" && !list ? "Add at least one address or domain to the list, or choose another option." : null);
  if (bad) redirect(`${BACK}?${msgQuery(`Not saved: ${bad}`, "err")}#email-trust`);
  const s = (await getSettings()) as unknown as Record<string, unknown>;
  let msg = "Saved. It works from the next email.";
  try {
    if (list !== String(s[TRUST_LIST_KEY] ?? "")) await publishNow(TRUST_LIST_KEY, list, owner.userId, "Email auto-replies: trusted list changed");
    if (who !== trustOf(s[TRUST_KEY])) await publishNow(TRUST_KEY, who, owner.userId, "Email auto-replies: who gets them changed");
    const cat = fd.get("catalog") === "on";
    if (cat !== (s.emailAutoReplyTrustCatalog === true || s.emailAutoReplyTrustCatalog === "true")) await publishNow("emailAutoReplyTrustCatalog", cat ? "true" : "false", owner.userId, "Email auto-replies: Catalog reply follows the choice changed");
  } catch (e) {
    msg = "";
    redirect(`${BACK}?${msgQuery(`Not saved: ${(e as Error).message}`, "err")}#email-trust`);
  }
  revalidatePath(BACK);
  redirect(`${BACK}?${msgQuery(msg, "ok")}#email-trust`);
}
