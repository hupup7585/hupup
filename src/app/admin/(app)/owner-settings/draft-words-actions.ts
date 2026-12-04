"use server";

import { revalidatePath } from "next/cache";
import { requireOwner } from "@/lib/auth";
import { db, schema } from "@/lib/db";
import { getSettings, saveSetting } from "@/lib/settings";
import { DRAFT_WORDS, cleanWords, type DraftWordsId } from "@/lib/draft-words";

// Edits the settings depositWordsDraft, depositWords, depositBalanceWordsDraft, depositBalanceWords, orderPrefixWordsDraft, orderPrefixWords, paymentReminderSubjectDraft,
// paymentReminderSubject, paymentReminderWordsDraft and paymentReminderWords; Payments A45/A74/A102 (Dec 3, 2026): paymentReminderTextWordsDraft,
// paymentReminderTextWords, invoicePoLabelDraft, invoicePoLabel, combinedSummaryTitleDraft and combinedSummaryTitle;
// parked items: offlineReceiptSubjectDraft, offlineReceiptSubject, offlineReceiptWordsDraft, offlineReceiptWords, giftCardPayPageWordsDraft,
// giftCardPayPageWords, giftCardPayPageDoneDraft, giftCardPayPageDone, giftCardPayPageNoDraft,
// giftCardPayPageNo, tipLineNameDraft and tipLineName; ideas list (Dec 4, 2026): payLinkSplitWordsDraft, payLinkSplitWords,
// payTipHeadingDraft, payTipHeading, cardHoldWordsDraft and cardHoldWords (src/lib/draft-words.ts)
export type DraftWordsResult = { ok: boolean; message: string };
const known = (id: string): id is DraftWordsId => Object.hasOwn(DRAFT_WORDS, id);

/** Save the draft (customers never see it). Owner only, logged. */
export async function saveDraftWordsAction(id: string, text: string): Promise<DraftWordsResult> {
  const me = await requireOwner("/admin/owner-settings");
  if (!known(id)) return { ok: false, message: "Unknown words." };
  const d = DRAFT_WORDS[id];
  const next = cleanWords(text);
  const st = (await getSettings()) as unknown as Record<string, unknown>;
  if (cleanWords(st[d.draftKey]) === next) return { ok: true, message: "No changes." };
  await saveSetting(d.draftKey as never, next as never, me.userId ?? null, `Draft words: ${d.title}`);
  await db.insert(schema.auditLog).values({ userId: me.userId ?? null, action: "settings.draft_words_saved", entityType: "settings", entityId: id, before: { draft: cleanWords(st[d.draftKey]) }, after: { draft: next } });
  revalidatePath(d.page);
  return { ok: true, message: "Draft saved. Customers do not see it." };
}

/** Abraham's OK: the draft becomes the approved words (still used only once the part is connected). Owner only, logged. */
export async function approveDraftWordsAction(id: string): Promise<DraftWordsResult> {
  const me = await requireOwner("/admin/owner-settings");
  const noWords = await (await import("@/lib/staff-perms")).actionRefusal(me, "action:approveWording"); // deep check A-01: the Approve Wording tick
  if (noWords) return { ok: false, message: noWords };
  if (!known(id)) return { ok: false, message: "Unknown words." };
  const d = DRAFT_WORDS[id];
  const st = (await getSettings()) as unknown as Record<string, unknown>;
  const draft = cleanWords(st[d.draftKey]);
  if (!draft) return { ok: false, message: "Write the words first." };
  if (draft === cleanWords(st[d.approvedKey])) return { ok: true, message: "These words are already approved." };
  await saveSetting(d.approvedKey as never, draft as never, me.userId ?? null, `Approved words: ${d.title}`);
  await db.insert(schema.auditLog).values({ userId: me.userId ?? null, action: "settings.draft_words_approved", entityType: "settings", entityId: id, before: { approved: cleanWords(st[d.approvedKey]) }, after: { approved: draft } });
  revalidatePath(d.page);
  return { ok: true, message: "Approved." };
}

export async function undoDraftWordsAction(id: string): Promise<DraftWordsResult> {
  const me = await requireOwner("/admin/owner-settings");
  if (!known(id)) return { ok: false, message: "Unknown words." };
  const d = DRAFT_WORDS[id];
  const { undoLastSettingsChange } = await import("@/lib/undo-settings");
  const r = await undoLastSettingsChange([d.draftKey, d.approvedKey] as never, me.userId ?? null, `Words: ${d.title}`);
  revalidatePath(d.page);
  if (!r.restored.length) return { ok: false, message: "Nothing has been changed here yet." };
  return { ok: true, message: "The last change was undone." };
}
