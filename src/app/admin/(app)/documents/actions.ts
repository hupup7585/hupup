"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { requireStaff } from "@/lib/auth";
import { getSettings } from "@/lib/settings";
import { isDbId } from "@/lib/db-id";
import { msgQuery } from "@/lib/url-message";
import { orderPath } from "@/lib/order-path";

/** New plan documents (Dec 3, 2026): every action checks signDocsOn. record: each save writes an auditLog row (doc.*). */
async function start(back: string) {
  const me = await requireStaff(["owner", "secretary"]);
  const lib = await import("@/lib/sign-docs");
  const go = (m: string): never => redirect(`${back}${back.includes("?") ? "&" : "?"}${msgQuery(m, "dm")}`);
  if (!lib.signDocsOn((await getSettings()) as unknown as Record<string, unknown>)) go("Documents are turned off in Settings.");
  const who = { userId: me.userId ?? null, role: me.role };
  const run = async (ok: string, fn: () => Promise<unknown>, after?: (r: unknown) => string) => {
    let m = ok;
    let to = back;
    try {
      const r = await fn();
      if (after) to = after(r);
    } catch (e) {
      if (!(e instanceof lib.DocError)) throw e;
      m = `Not saved: ${e.message}`;
    }
    revalidatePath("/admin/documents");
    redirect(`${to}${to.includes("?") ? "&" : "?"}${msgQuery(m, "dm")}`);
  };
  return { lib, who, go, run };
}

export async function saveTemplateAction(fd: FormData) {
  const { lib, who, run } = await start("/admin/documents");
  const id = Number(fd.get("id") || 0);
  // record: saveTemplate writes the auditLog row "doc.template"
  await run("Template saved.", () =>
    lib.saveTemplate({ id: isDbId(id) ? id : null, kind: String(fd.get("kind") ?? ""), name: String(fd.get("name") ?? ""), text: String(fd.get("text") ?? ""), fieldsText: String(fd.get("fields") ?? ""), options: { itemsHeading: String(fd.get("itemsHeading") ?? ""), showPhotos: fd.get("showPhotos") === "1", showSizes: fd.get("showSizes") === "1", hideDates: fd.get("hideDates") === "1", attachmentUrl: String(fd.get("attachmentUrl") ?? "") } }, who),
  );
}
export async function removeTemplateAction(fd: FormData) {
  const { lib, who, go, run } = await start("/admin/documents");
  const id = Number(fd.get("id"));
  if (!isDbId(id)) go("Not found.");
  // record: removeTemplate writes the auditLog row "doc.template_remove" (taken off the list, never deleted)
  await run("Template taken off the list.", () => lib.removeTemplate(id, who));
}
export async function linkTokenAction(fd: FormData) {
  const { lib, who, go, run } = await start("/admin/documents");
  const id = Number(fd.get("id"));
  if (!isDbId(id)) go("Not found.");
  // record: templateLinkToken writes the auditLog row "doc.template_link"
  await run("Sign-up link code made. The public page that opens it is not built yet (waiting for Abraham).", () => lib.templateLinkToken(id, who));
}
export async function makeDocAction(fd: FormData) {
  const orderId = Number(fd.get("orderId") || 0);
  const { lib, who, go, run } = await start(isDbId(orderId) ? `${orderPath(orderId)}#documents` : "/admin/documents");
  const templateId = Number(fd.get("templateId"));
  if (!isDbId(templateId)) go("Choose a template.");
  // record: makeDoc writes the auditLog row "doc.make"
  await run("Document made. Open it to sign in person.", () => lib.makeDoc(templateId, isDbId(orderId) ? orderId : null, fd.getAll("leaveOut").map(String), who), (r) => `/admin/documents/${(r as { id: number }).id}`);
}
export async function signInPersonAction(fd: FormData) {
  const id = Number(fd.get("id"));
  const { lib, who, go, run } = await start(`/admin/documents/${isDbId(id) ? id : 0}`);
  if (!isDbId(id)) go("Not found.");
  const pick = (prefix: string) => Object.fromEntries([...fd.entries()].filter(([k]) => k.startsWith(prefix)).map(([k, v]) => [k.slice(prefix.length), String(v)]));
  const agreed = Object.fromEntries(Object.keys(pick("agree:")).map((k) => [k, true]));
  // record: signDoc writes the auditLog row "doc.sign"
  await run("Signed. Thank you.", () => lib.signDoc(id, { name: String(fd.get("name") ?? ""), initials: pick("initials:"), agreed, fields: pick("field:") }, "in_person", who));
}
export async function docStepAction(fd: FormData) {
  const id = Number(fd.get("id"));
  const { lib, who, go, run } = await start(`/admin/documents/${isDbId(id) ? id : 0}`);
  if (!isDbId(id)) go("Not found.");
  const step = String(fd.get("step") ?? "");
  // record: each step writes its auditLog row (doc.paper_signed, doc.paper_received, doc.countersign, doc.void)
  if (step === "paper") await run("Recorded as signed on paper.", () => lib.recordPaperSigned(id, String(fd.get("signer") ?? ""), who));
  if (step === "received") await run("Paper copy recorded as received.", () => lib.recordPaperReceived(id, String(fd.get("note") ?? ""), who));
  if (step === "countersign") await run("Countersigned.", () => lib.countersign(id, who));
  if (step === "void") await run("Voided (kept on the list).", () => lib.voidDoc(id, who));
  go("Choose what to do.");
}
