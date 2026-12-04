import { sql } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { WORD_DEFS, WORD_SECTIONS, checkWords, fill, wordDef } from "@/lib/customer-words";

/**
 * A838 (Other, Dec 3, 2026): translations of the customer words into one more language, behind translationsOn (Off).
 * The Owner names the language (translationLanguage) and writes each word's translation on Settings > Wording >
 * Translations. The same checks as the English words apply (every needed blank kept, none unknown, not too long).
 * Saved apart from the English words ("words-tr.<id>"), so the English words never change.
 *
 * Nothing a customer sees changes: a translation is used only while the switch is on, a language is named and the
 * Owner has ticked translationsApproved. Open question for Abraham (parked): which language, and which customers get
 * it (for example a language choice on the customer record). Until then translatedWord() is ready but no message
 * uses it.
 */
export const TR_KEY = (id: string) => `words-tr.${id}`;

/** The customer words that can be translated (not the staff-only sections). */
export const translatableDefs = () => WORD_DEFS.filter((d) => !WORD_SECTIONS[d.section]?.staff);

export type TranslationRules = { on: boolean; language: string; ready: boolean };
export function translationRules(st: Record<string, unknown>): TranslationRules {
  const language = String(st.translationLanguage ?? "").trim();
  const on = st.translationsOn === true;
  return { on, language, ready: on && Boolean(language) && st.translationsApproved === true };
}

export async function listTranslations(): Promise<Map<string, string>> {
  const r = await db.execute(sql`SELECT key, value FROM app_settings WHERE key LIKE 'words-tr.%'`);
  const m = new Map<string, string>();
  for (const x of r.rows as { key: string; value: unknown }[]) if (typeof x.value === "string" && wordDef(x.key.slice(9))) m.set(x.key.slice(9), x.value);
  return m;
}

/** Save one translation (empty = remove it). Checked like the English words; logged. Returns an error or null. */
export async function saveTranslation(id: string, text: string, by: { userId: number | null }): Promise<string | null> {
  const d = wordDef(id);
  if (!d || !translatableDefs().includes(d)) return "Unknown text.";
  const t = text.replace(/\r/g, "").trim();
  const key = TR_KEY(id);
  if (!t) {
    await db.execute(sql`DELETE FROM app_settings WHERE key = ${key}`);
  } else {
    const bad = checkWords(id, t);
    if (bad) return bad;
    await db.insert(schema.appSettings).values({ key, value: t }).onConflictDoUpdate({ target: schema.appSettings.key, set: { value: t, updatedAt: new Date() } });
  }
  await db.insert(schema.auditLog).values({ userId: by.userId, action: t ? "words.translation_saved" : "words.translation_removed", entityType: "words", entityId: id, after: t ? { text: t } : null });
  return null;
}

/** The translation with its blanks filled, only when ready (switch on, language named, approved) and one is saved; else null (use the English word). */
export function translatedWord(id: string, rules: TranslationRules, saved: Map<string, string>, vars: Record<string, string | number> = {}): string | null {
  if (!rules.ready) return null;
  const t = saved.get(id);
  return t && !checkWords(id, t) ? fill(t, vars) : null;
}
