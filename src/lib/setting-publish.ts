import { publishDraft, saveDraft, undoLast } from "@/lib/config-versions";

/**
 * For Owner pages that save a whole setting at once (Messages and triggers, new plan, Dec 2, 2026). Not a server
 * action: the page's own action checks the Owner first. Each write is one history row and one Activity entry.
 */
/** Write a whole setting value now: a draft published at once (one history row, logged). */
export async function publishNow(key: string, value: string, userId: number | null, reason: string) {
  const d = await saveDraft(key, value, userId, reason);
  await publishDraft(key, d.id, userId, { approveWords: true });
}

/** Undo the last change of a setting now (the value before it comes back, logged). */
export async function undoNow(key: string, userId: number | null) {
  const d = await undoLast(key, userId);
  await publishDraft(key, d.id, userId, { approveWords: true });
}
