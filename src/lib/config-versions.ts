import { and, desc, eq, inArray } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { rawSetting, unwrapValue, wrapValue, writeSettingValue } from "@/lib/settings";
import { configDef, validateConfig } from "@/lib/config-registry";

/**
 * Draft, publish, discard and undo for every Admin setting (Admin handoff Phase 2, Nov 26, 2026), tightened after
 * Hark's review (H2, H3, M5, M6): a draft never affects customers; Publish makes exactly the draft the Owner was
 * looking at live (its version number), in one transaction, only if the setting did not change elsewhere since the
 * draft was made, and only after checking the value again. Undo is refused while a draft is waiting or when the
 * setting changed since. History is never edited or erased; every write anywhere in Admin is in it (saveSetting).
 */
export class ConfigError extends Error {}

export const wrap = wrapValue;
export const unwrap = unwrapValue;
const same = (a: unknown, b: unknown) => (typeof a === "object" || typeof b === "object" ? JSON.stringify(a) === JSON.stringify(b) : String(a) === String(b));
type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];
const inTx = <T>(fn: (tx: Tx) => Promise<T>): Promise<T> => (typeof db.transaction === "function" ? db.transaction(fn) : fn(db as unknown as Tx));

export async function currentDraft(key: string) {
  const [d] = await db.select().from(schema.configVersions).where(and(eq(schema.configVersions.key, key), eq(schema.configVersions.status, "draft"))).orderBy(desc(schema.configVersions.id)).limit(1);
  return d ?? null;
}

export async function configHistory(key: string, limit = 10) {
  return db.select().from(schema.configVersions).where(eq(schema.configVersions.key, key)).orderBy(desc(schema.configVersions.id)).limit(limit);
}

/** D19: a website title or description another page already uses is refused (each page its own). */
async function refuseSeoClash(key: string, value: string) {
  const { SEO_KEYS, SEO_PAGES, seoClash, seoFor, seoPageOf } = await import("@/lib/site-seo");
  // Website audit (Dec 2, 2026): the Owner's own pages (item 67) and the search listing's titles never share a title,
  // checked against the titles as published now (not only the starting ones)
  if (key === "sitePages") {
    const { getBaseSettings } = await import("@/lib/settings");
    const s = (await getBaseSettings()) as unknown as Record<string, unknown>;
    const { sitePages } = await import("@/lib/site-pages");
    const taken = new Map(Object.keys(SEO_PAGES).map((p) => [seoFor(p as never, s).title.toLowerCase(), SEO_PAGES[p as keyof typeof SEO_PAGES].name]));
    for (const pg of sitePages(value)) {
      const other = taken.get(`${pg.title} | Hup Up Attractions`.toLowerCase());
      if (other) throw new ConfigError(`"${pg.title}": each page needs its own title: this is the title of the ${other}.`);
    }
    return;
  }
  if (!SEO_KEYS.includes(key)) return;
  const { getBaseSettings } = await import("@/lib/settings");
  const s = (await getBaseSettings()) as unknown as Record<string, unknown>;
  const clash = seoClash(key, value, s);
  if (clash) throw new ConfigError(clash);
  if (key.endsWith("Title") && seoPageOf(key)) {
    const { sitePages } = await import("@/lib/site-pages");
    const own = sitePages(s.sitePages).find((pg) => `${pg.title} | Hup Up Attractions`.toLowerCase() === value.replace(/\r/g, "").trim().toLowerCase());
    if (own) throw new ConfigError(`Each page needs its own title: this is the title of your page /p/${own.slug}.`);
  }
}

/** Save a draft (an earlier draft of the same setting is kept as discarded). A reason is required (it is recorded). */
export async function saveDraft(key: string, raw: string, userId: number | null, reason = "") {
  const def = configDef(key);
  if (!def) throw new ConfigError("Unknown setting.");
  {
    const refused = await (await import("@/lib/sms-terms-lock")).smsTermsGuard(key, "draft");
    if (refused) throw new ConfigError(refused); // WB-50
  }
  const v = validateConfig(def, raw);
  if (!v.ok) throw new ConfigError(v.error);
  await refuseSeoClash(key, String(v.value));
  { // P33: options 2 and 3 for new extensions need approved main-menu words
    const blocked = await (await import("@/lib/ivr/new-ext-reach")).refuseNewExtReach(key, v.value);
    if (blocked) throw new ConfigError(blocked);
  }
  const why = reason.trim();
  if (why.length < 3) throw new ConfigError("Write a short reason for the change (it is kept in the history).");
  return inTx(async (tx) => {
    const live = await rawSetting(key, tx);
    if (same(live, v.value)) throw new ConfigError("That is already the live value. Nothing to save.");
    await tx.update(schema.configVersions).set({ status: "discarded" }).where(and(eq(schema.configVersions.key, key), eq(schema.configVersions.status, "draft")));
    const [row] = await tx.insert(schema.configVersions).values({ key, value: wrap(v.value), previous: wrap(live), status: "draft", reason: why.slice(0, 300), createdBy: userId }).returning();
    await tx.insert(schema.auditLog).values({ userId, action: "config.draft_saved", entityType: "config", entityId: key, before: { value: live }, after: { value: v.value, reason: row.reason, version: row.id } });
    return row;
  });
}

/**
 * Publish exactly this draft (versionId): the Owner's approval. Customer words need approveWords (the exact words
 * approved). Refused when the draft is gone or not the current one, when the setting changed since the draft was made,
 * or when the value no longer passes its check. All or nothing.
 */
export async function publishDraft(key: string, versionId: number, userId: number | null, opts: { approveWords?: boolean; confirmPhrase?: string } = {}) {
  const def = configDef(key);
  if (!def) throw new ConfigError("Unknown setting.");
  {
    const refused = await (await import("@/lib/sms-terms-lock")).smsTermsGuard(key, "publish", opts.confirmPhrase ?? "");
    if (refused) throw new ConfigError(refused); // WB-50
  }
  // D19: checked before the locked step (reads the other pages' live values)
  const [waiting] = await db.select().from(schema.configVersions).where(and(eq(schema.configVersions.id, versionId), eq(schema.configVersions.key, key)));
  if (waiting) await refuseSeoClash(key, String(unwrap(waiting.value) ?? ""));
  // audit (Dec 2, 2026): the delivery zones come from the map, so a new map link (from any page, Undo included) is
  // read first and its zones are used at once; a map that cannot be read leaves the link as it was
  // audit (Dec 2, 2026): an extra STOP, HELP or NOPROMO word can mean only one thing (it is not in the other two lists)
  const EXTRA = ["extraStopWords", "extraHelpWords", "extraNopromoWords"];
  if (waiting && EXTRA.includes(key) && waiting.status === "draft") {
    const { checkExtraWords, splitWords } = await import("@/lib/text-rules");
    const others = (await Promise.all(EXTRA.filter((k) => k !== key).map((k) => rawSetting(k)))).flatMap((v) => splitWords(String(v ?? "")));
    const bad = checkExtraWords(String(unwrap(waiting.value) ?? ""), others);
    if (bad) throw new ConfigError(bad);
    // audit (Dec 2, 2026): nor a text auto-reply keyword (the STOP/HELP/NOPROMO word would win and the reply never go out)
    const { listAutoReplies, keywordsOf } = await import("@/lib/sms-auto-replies");
    const used = new Set((await listAutoReplies("sms")).flatMap(keywordsOf));
    const clash = splitWords(String(unwrap(waiting.value) ?? "")).find((w) => used.has(w));
    if (clash) throw new ConfigError(`"${clash}" is the keyword of a text auto-reply (Messages and triggers > Auto-replies). Each word can mean only one thing. Nothing changed.`);
  }
  // audit (Dec 2, 2026): the promo sending hours must still leave a window (crossed hours would fall back to 8 AM - 9 PM)
  if (waiting && (key === "promoStartHour" || key === "promoEndHour") && waiting.status === "draft") {
    const v = Number(unwrap(waiting.value));
    const start = key === "promoStartHour" ? v : Number(await rawSetting("promoStartHour"));
    const end = key === "promoEndHour" ? v : Number(await rawSetting("promoEndHour"));
    if (Number.isFinite(start) && Number.isFinite(end) && start >= end) throw new ConfigError("The earliest hour must be before the stop hour. Nothing changed.");
  }
  // audit (Dec 2, 2026): every delivery zone off would leave no delivery price for any address (any page, Undo included)
  if (waiting && key === "deliveryZoneList" && waiting.status === "draft") {
    const { applyZoneList } = await import("@/lib/delivery-zone-list");
    const { savedAreas } = await import("@/lib/delivery-areas");
    const areas = savedAreas(String((await rawSetting("deliveryAreas")) ?? ""));
    if (areas.length && !applyZoneList(areas, String(unwrap(waiting.value) ?? "")).length) throw new ConfigError("At least one delivery zone must stay on, or no address gets a delivery price. Nothing changed.");
  }
  // Phone Line (Dec 3, 2026): next_working_day only once the phone's closing line for it is approved
  if (waiting && key === "payLinkReopenRule" && waiting.status === "draft") {
    // the phone's approved closing lines for it (prompts.ts approvedNwdLines: the same test the phone uses before playing)
    const approved = unwrap(waiting.value) === "next_working_day" ? await (await import("@/lib/ivr/prompts")).approvedNwdLines() : undefined;
    const bad = (await import("@/lib/pay-link-reopen-guard")).reopenRuleRefusal(unwrap(waiting.value), approved);
    if (bad) throw new ConfigError(bad);
  }
  // Books request B-20 (Dec 3, 2026): a deposit only once the deposit words for customers are approved
  if (waiting && key === "depositOn" && waiting.status === "draft") {
    const bad = (await import("@/lib/deposit-rules")).depositOnRefusal(unwrap(waiting.value), unwrapValue(await rawSetting("depositWords")));
    if (bad) throw new ConfigError(bad);
  }
  // MN-08 (Dec 3, 2026): Achird everywhere only behind the paid Google voice switch (never turns it on)
  if (waiting && key === "voiceSwitchMode" && waiting.status === "draft") {
    const on = unwrapValue(await rawSetting("googleLiveVoice")) === true && Boolean(process.env.GOOGLE_TTS_API_KEY);
    const bad = (await import("@/lib/voice-mode")).voiceModeRefusal(unwrap(waiting.value), on);
    if (bad) throw new ConfigError(bad);
  }
  // M4 alternative (Dec 3, 2026): Achird for a slot only behind the paid Google voice switch (never turns it on)
  if (waiting && key === "slotVoices" && waiting.status === "draft") {
    const on = unwrapValue(await rawSetting("googleLiveVoice")) === true && Boolean(process.env.GOOGLE_TTS_API_KEY);
    const bad = (await import("@/lib/slot-voices")).slotVoicesRefusal(unwrap(waiting.value), on);
    if (bad) throw new ConfigError(bad);
  }
  // MN-06 (Dec 3, 2026): retire only once every older item-taken line on key 2 has an approved replacement
  if (waiting && key === "takenOldSlots" && waiting.status === "draft") {
    const bad = (await import("@/lib/taken-old-slots")).takenOldRefusal(unwrap(waiting.value));
    if (bad) throw new ConfigError(bad);
  }
  if (waiting && key === "deliveryMapUrl" && waiting.status === "draft") {
    const r = await (await import("@/lib/delivery-areas")).reloadDeliveryMap(fetch, String(unwrap(waiting.value) ?? ""));
    if (!r.ok) throw new ConfigError(`${r.message} The map link was not changed.`);
  }
  const published = await inTx(async (tx) => {
    const [draft] = await tx.select().from(schema.configVersions).where(and(eq(schema.configVersions.id, versionId), eq(schema.configVersions.key, key))).for("update");
    if (!draft || draft.status !== "draft") throw new ConfigError("This draft is no longer waiting (it was published, discarded or replaced). Nothing changed. Review the page again.");
    const live = await rawSetting(key, tx);
    if (!same(unwrap(draft.previous), live)) throw new ConfigError("This setting changed since you made the draft. Nothing changed. Review it again and save a new draft.");
    const check = validateConfig(def, String(unwrap(draft.value) ?? ""));
    if (!check.ok) throw new ConfigError(check.error);
    { const blocked = await (await import("@/lib/ivr/new-ext-reach")).refuseNewExtReach(key, check.value); if (blocked) throw new ConfigError(blocked); } // P33
    if (def.wording && !opts.approveWords) throw new ConfigError("These are customer words: tick that you approve the exact words before publishing.");
    await writeSettingValue(tx, key, check.value, userId);
    await tx.update(schema.configVersions).set({ status: "replaced" }).where(and(eq(schema.configVersions.key, key), eq(schema.configVersions.status, "live")));
    await tx.update(schema.configVersions).set({ status: "live", publishedBy: userId, publishedAt: new Date() }).where(eq(schema.configVersions.id, draft.id));
    await tx.insert(schema.auditLog).values({ userId, action: def.wording ? "config.words_approved_published" : "config.published", entityType: "config", entityId: key, before: { value: live }, after: { value: check.value, version: draft.id } });
    return draft.id;
  });
  // M11 alternative (Dec 3, 2026): a corrected tally, alert line or alert switch is checked at once (one email at most)
  if (["ttsCharsUsed", "ttsAlertPercent", "ttsAlertOn"].includes(key)) await (await import("@/lib/tts-tally")).checkTtsAlert().catch((e) => console.error("[tts alert]", e));
  return published;
}

export async function discardDraft(key: string, versionId: number, userId: number | null) {
  return inTx(async (tx) => {
    const [draft] = await tx.select().from(schema.configVersions).where(and(eq(schema.configVersions.id, versionId), eq(schema.configVersions.key, key))).for("update");
    if (!draft || draft.status !== "draft") throw new ConfigError("There is no such draft waiting. Nothing changed.");
    await tx.update(schema.configVersions).set({ status: "discarded" }).where(eq(schema.configVersions.id, draft.id));
    await tx.insert(schema.auditLog).values({ userId, action: "config.draft_discarded", entityType: "config", entityId: key, after: { version: draft.id } });
  });
}

/**
 * Undo the last change: the value from before it becomes a new draft (publish it to make it live). Refused while a
 * draft is waiting, when the setting changed since that change, or when the old value does not pass today's check.
 * Abraham, Nov 28, 2026, 11:41 PM ("Undo last change" can be pressed more than once to step back): an undo that was
 * published is skipped over, so the next Undo goes to the change before the one undone, not back and forth.
 */
export async function undoLast(key: string, userId: number | null) {
  const def = configDef(key);
  if (!def) throw new ConfigError("Unknown setting.");
  {
    const refused = await (await import("@/lib/sms-terms-lock")).smsTermsGuard(key, "undo");
    if (refused) throw new ConfigError(refused); // WB-50
  }
  return inTx(async (tx) => {
    const [waiting] = await tx.select({ id: schema.configVersions.id }).from(schema.configVersions).where(and(eq(schema.configVersions.key, key), eq(schema.configVersions.status, "draft"))).limit(1);
    if (waiting) throw new ConfigError("A draft is waiting for this setting. Publish or discard it first.");
    const published = await tx
      .select()
      .from(schema.configVersions)
      .where(and(eq(schema.configVersions.key, key), inArray(schema.configVersions.status, ["live", "replaced"])))
      .orderBy(desc(schema.configVersions.id));
    const last = published[0];
    if (!last) throw new ConfigError("Nothing has been changed here yet.");
    const live = await rawSetting(key, tx);
    if (!same(unwrap(last.value), live)) throw new ConfigError("This setting changed since its last recorded change. Nothing changed.");
    // step back: past every published undo (and the change it undid) to the change before
    let i = 0;
    for (let guard = 0; guard < published.length && i < published.length; guard++) {
      const m = /^Undo of version (\d+)/.exec(published[i].reason ?? "");
      if (!m) break;
      const k = published.findIndex((v) => v.id === Number(m[1]));
      if (k < 0) break;
      i = k + 1;
    }
    const target = published[i];
    if (!target) throw new ConfigError("There is no earlier change to go back to.");
    const back = String(unwrap(target.previous) ?? "");
    const check = validateConfig(def, back);
    if (!check.ok) throw new ConfigError(`The value from before cannot be restored here: ${check.error}`);
    if (same(check.value, live)) throw new ConfigError("Going back one more change gives the value that is live now. Nothing to undo.");
    const [row] = await tx.insert(schema.configVersions).values({ key, value: wrap(check.value), previous: wrap(live), status: "draft", reason: `Undo of version ${target.id}`, createdBy: userId }).returning();
    await tx.insert(schema.auditLog).values({ userId, action: "config.undo_drafted", entityType: "config", entityId: key, before: { value: live }, after: { value: check.value, undoOf: target.id } });
    return row;
  });
}

/**
 * Reset to original (Abraham, Nov 28, 2026, 11:41 PM): the system's original value becomes a draft (publish it to
 * make it live, like every change). Refused while a draft is waiting or when the live value already is the original.
 */
export async function resetToOriginal(key: string, userId: number | null) {
  const def = configDef(key);
  if (!def) throw new ConfigError("Unknown setting.");
  {
    const refused = await (await import("@/lib/sms-terms-lock")).smsTermsGuard(key, "reset");
    if (refused) throw new ConfigError(refused); // WB-50
  }
  const { SETTING_DEFAULTS } = await import("@/lib/settings");
  const { isWordKey, wordDef } = await import("@/lib/customer-words");
  if (!(key in SETTING_DEFAULTS) && !isWordKey(key)) throw new ConfigError("This setting has no original value to go back to.");
  const original = isWordKey(key) ? wordDef(key)!.text : (SETTING_DEFAULTS as Record<string, unknown>)[key];
  return inTx(async (tx) => {
    const [waiting] = await tx.select({ id: schema.configVersions.id }).from(schema.configVersions).where(and(eq(schema.configVersions.key, key), eq(schema.configVersions.status, "draft"))).limit(1);
    if (waiting) throw new ConfigError("A draft is waiting for this setting. Publish or discard it first.");
    const live = await rawSetting(key, tx);
    if (same(live, original)) throw new ConfigError("This is already the original value. Nothing to reset.");
    const raw = typeof original === "boolean" ? (original ? "on" : "off") : typeof original === "object" ? JSON.stringify(original) : String(original ?? "");
    const check = validateConfig(def, raw);
    if (!check.ok) throw new ConfigError(`The original value cannot be set here: ${check.error}`);
    const [row] = await tx.insert(schema.configVersions).values({ key, value: wrap(check.value), previous: wrap(live), status: "draft", reason: "Reset to original", createdBy: userId }).returning();
    await tx.insert(schema.auditLog).values({ userId, action: "config.reset_drafted", entityType: "config", entityId: key, before: { value: live }, after: { value: check.value } });
    return row;
  });
}
