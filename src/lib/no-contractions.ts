/**
 * No contractions in spoken wording (Abraham's standing rule): "you are", never "you're". Straight and curly
 * apostrophes both count (Hark's Phases 1-3 review, item 12: "you’re", "we’ll" and "don’t" got through).
 * "Let's" is allowed (an approved line uses it).
 *
 * Hotline Deep Check A item 60 (Dec 2026): "'s" after a noun is a possessive, not a contraction ("each player's
 * vest", "Hup Up Attractions's"), so Admin could not save the approved laser tag instructions part 2. "'s" counts as
 * a contraction only after the words that make one ("it's", "that's", "there's", "he's", "what's" ...); every other
 * ending ('t, 're, 'll, 've, 'd, 'm) is always a contraction, as before.
 */
const CONTRACTION = /\b\w+['’](t|re|ll|ve|d|m)\b/i;
const S_CONTRACTION = /\b(it|that|there|here|what|who|where|when|why|how|he|she|this|everyone|everything|someone|something|nobody|nothing|somebody|everybody|today|tonight|tomorrow|name)['’]s\b/i;

export function hasContraction(text: string, allowLets = true): boolean {
  const t = allowLets ? text.replace(/\blet['’]s\b/gi, "let us") : text;
  return CONTRACTION.test(t) || S_CONTRACTION.test(t) || (!allowLets && /\blet['’]s\b/i.test(t));
}

/** Deep check Dec 2 item 22: Admin "allowLetsInPrompts" (default on, today): whether "Let's" may be saved. */
export async function letsAllowed(): Promise<boolean> {
  try {
    const { getSettings } = await import("@/lib/settings");
    return (await getSettings()).allowLetsInPrompts !== false;
  } catch {
    return true;
  }
}

/**
 * Deep check Dec 2 item 21: the check for every other Admin field the phone speaks (category spoken names, item names
 * and spoken descriptions, holiday day names). As on the screens page, the Owner may tick "Approved exception: keep the
 * contraction" for words Abraham approved exactly; that save is written to the Activity log. Returns the refusal, or null.
 */
export async function contractionGate(texts: (string | null | undefined)[], o: { exception: boolean; userId: number | null; entityType: string; entityId: string }): Promise<string | null> {
  const allowLets = await letsAllowed();
  const bad = texts.filter((t): t is string => Boolean(t) && hasContraction(String(t), allowLets));
  if (!bad.length) return null;
  if (!o.exception) return `Not saved. ${NO_CONTRACTIONS_MESSAGE} If these exact words are an approved exception, tick "Approved Exception: Keep the Contraction" and save again.`;
  const { db, schema } = await import("@/lib/db");
  await db.insert(schema.auditLog).values({ userId: o.userId, action: "phone.spoken_words_contraction_allowed", entityType: o.entityType, entityId: o.entityId, after: { words: bad } });
  return null;
}

/** The contraction check with the Admin "Let's" switch applied: for every save of words the phone speaks. */
export async function spokenContraction(text: string): Promise<boolean> {
  return hasContraction(text, await letsAllowed());
}

export const NO_CONTRACTIONS_MESSAGE = "No contractions in a prompt. Please write the words in full (for example: you are, we will, do not).";
