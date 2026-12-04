"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireOwner } from "@/lib/auth";
import { db, schema } from "@/lib/db";
import { getSettings, saveSetting } from "@/lib/settings";
import { msgQuery } from "@/lib/url-message";

const PAGE = "/admin/owner-settings/new-plan-words";
const KEY = { spanish: "docLanguageSpanishApproved", french: "docLanguageFrenchApproved" } as const;

/**
 * Admin deep audit (Dec 4, 2026): Abraham's OK (or withdrawing it) for one language's quote and invoice headings on the
 * customer's link. Owner only, with the Approve Wording tick; record: saveSetting (settings history) and auditLog
 * "settings.doc_language_approved".
 */
export async function docLanguageApprovalAction(fd: FormData) {
  const me = await requireOwner(PAGE);
  const lang = fd.get("lang") === "french" ? "french" : fd.get("lang") === "spanish" ? "spanish" : null;
  const go = (m: string) => redirect(`${PAGE}?${msgQuery(m, "nw")}`);
  if (!lang) go("Choose a language.");
  const noWords = await (await import("@/lib/staff-perms")).actionRefusal(me, "action:approveWording");
  if (noWords) go(noWords);
  const key = KEY[lang!];
  const next = fd.get("approve") === "1";
  const st = (await getSettings()) as unknown as Record<string, unknown>;
  if ((st[key] === true) === next) go(next ? "Already approved." : "Already not approved.");
  const name = lang === "spanish" ? "Spanish" : "French";
  await saveSetting(key as never, next as never, me.userId ?? null, `${name} headings ${next ? "approved" : "withdrawn"} for customers`);
  await db.insert(schema.auditLog).values({ userId: me.userId ?? null, action: "settings.doc_language_approved", entityType: "settings", entityId: key, before: { approved: st[key] === true }, after: { approved: next } });
  revalidatePath(PAGE);
  go(next ? `${name} headings approved for customers.` : `${name} headings withdrawn: customers see English.`);
}
