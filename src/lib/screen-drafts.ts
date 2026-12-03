import { and, desc, eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { defaultLayout, parseEditor, type Editor } from "@/lib/ivr/menu-editor";
import { unwrapValue, wrapValue, writeSettingValue } from "@/lib/settings";

/**
 * Phone screens, draft first (Admin handoff Phase 3, section 6; Hark's review M13, Nov 26, 2026). Every change on the
 * Phone screens pages (order of lines, lines on or off, added or removed lines, keys) goes to a draft. Callers keep
 * hearing the live screens until the Owner publishes. Publishing records a version (who, when, before and after) in
 * the same history as every setting; Undo makes the version before into a new draft. Nothing is deleted.
 */
export const LIVE_KEY = "screenEditor";
export const DRAFT_KEY = "screenEditorDraft";

export class ScreenDraftError extends Error {}

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];
const inTx = <T>(fn: (tx: Tx) => Promise<T>): Promise<T> => (typeof db.transaction === "function" ? db.transaction(fn) : fn(db as unknown as Tx));

async function raw(key: string, tx: Pick<typeof db, "select"> = db): Promise<unknown> {
  const [row] = await tx.select({ value: schema.appSettings.value }).from(schema.appSettings).where(eq(schema.appSettings.key, key)).limit(1);
  return row?.value ?? null;
}

export async function liveEditor(): Promise<Editor> {
  return parseEditor(await raw(LIVE_KEY));
}
/** The draft, or null when there is none. */
export async function draftEditor(): Promise<Editor | null> {
  const v = await raw(DRAFT_KEY);
  return v && typeof v === "object" ? parseEditor(v) : null;
}
/** What the Owner is editing: the draft when there is one, else the live screens. */
export async function editingEditor(): Promise<Editor> {
  return (await draftEditor()) ?? (await liveEditor());
}

const same = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

/** Which screens the draft changes (compared with live), for the banner. */
export async function draftChanges(): Promise<string[]> {
  const d = await draftEditor();
  if (!d) return [];
  const l = await liveEditor();
  const ids = new Set([...Object.keys(d.layouts), ...Object.keys(d.extra), ...Object.keys(d.keys), ...Object.keys(l.layouts), ...Object.keys(l.extra), ...Object.keys(l.keys)]);
  // the Owner's own screens (new plan 9C item 19): a new, renamed or switched screen counts as a change on it
  for (const id of new Set([...Object.keys(d.own ?? {}), ...Object.keys(l.own ?? {})])) if (!same(d.own?.[id], l.own?.[id])) ids.add(`own:${id}`);
  return [...ids].filter((id) => !same(d.layouts[id], l.layouts[id]) || !same(d.extra[id], l.extra[id]) || !same(d.keys[id], l.keys[id]) || (id.startsWith("own:") && !same(d.own?.[id.slice(4)], l.own?.[id.slice(4)]))).sort();
}

/** Save an edit into the draft (audited). */
export async function saveScreenDraft(screen: string, before: Editor, after: Editor, userId: number | null, action: string) {
  await db
    .insert(schema.appSettings)
    .values({ key: DRAFT_KEY, value: after as never, updatedAt: new Date(), updatedBy: userId })
    .onConflictDoUpdate({ target: schema.appSettings.key, set: { value: after as never, updatedAt: new Date(), updatedBy: userId } });
  await db.insert(schema.auditLog).values({ userId, action: `${action}_draft`, entityType: "settings", entityId: `screen:${screen}`, before, after });
}

/**
 * Change the draft safely (Hark's Phases 1-3 review, item 13): the draft is read and written in one transaction,
 * with the draft row locked, so two edits made at the same moment (two tabs, two people) both survive instead of one
 * overwriting the other. fn gets the current draft (or the live screens when there is no draft yet).
 */
export async function editScreenDraft(screen: string, userId: number | null, action: string, fn: (e: Editor) => Editor | { error: string }): Promise<{ error?: string }> {
  return inTx(async (tx) => {
    // Make sure there is a draft row to lock (starting from the live screens), then lock it
    const live = await raw(LIVE_KEY, tx);
    await tx.insert(schema.appSettings).values({ key: DRAFT_KEY, value: null as never, updatedBy: userId }).onConflictDoNothing();
    const [row] = await tx.select({ value: schema.appSettings.value }).from(schema.appSettings).where(eq(schema.appSettings.key, DRAFT_KEY)).for("update");
    const before = parseEditor(row?.value && typeof row.value === "object" ? row.value : live);
    const r = fn(before);
    if ("error" in r) return { error: r.error };
    await tx.update(schema.appSettings).set({ value: r as never, updatedAt: new Date(), updatedBy: userId }).where(eq(schema.appSettings.key, DRAFT_KEY));
    await tx.insert(schema.auditLog).values({ userId, action: `${action}_draft`, entityType: "settings", entityId: `screen:${screen}`, before, after: r });
    return {};
  });
}

/** Publish the draft: callers hear it from the next call step. One transaction; the version is recorded. */
export async function publishScreens(userId: number | null, reason: string, opts: { approveWords?: boolean } = {}) {
  const why = reason.trim();
  if (why.length < 3) throw new ScreenDraftError("Write a short reason for the change (it is kept in the history).");
  // New words callers would hear or get need the exact-words approval (Hark's review item 7)
  const words = await newWordsInDraft();
  if (words.length && !opts.approveWords) throw new ScreenDraftError(`This draft has new words callers would hear or get. Read them, then tick "I approve these exact words" and publish again: ${words.map((w) => `"${w.words}"`).join("; ")}`);
  // What keys may point at (items, recordings), read before the transaction (Hark's review item 4)
  const { brokenKeys, loadKeyTargets } = await import("@/lib/screen-keys");
  const targets = await loadKeyTargets();
  // MN-07: the Owner's answer for unsafe edits (block, as today, unless changed in All settings)
  const { screenSafetyModeOf } = await import("@/lib/screen-stuck");
  const safety = screenSafetyModeOf((await (await import("@/lib/settings")).getSettings()).screenSafetyMode);
  // New plan F4 (b): the Rental Specification menu preset is never made live while the words still name the live keys
  const docMenu = await import("@/lib/ivr/doc-menu-preset");
  const { loadPromptOverrides, promptText } = await import("@/lib/ivr/prompts");
  const menuWords = promptText(await loadPromptOverrides(), "main_menu");
  return inTx(async (tx) => {
    const draft = await raw(DRAFT_KEY, tx);
    if (!draft || typeof draft !== "object") throw new ScreenDraftError("There are no draft changes to publish.");
    const live = await raw(LIVE_KEY, tx);
    if (same(draft, live)) throw new ScreenDraftError("The draft is the same as the live screens. Nothing to publish.");
    if (docMenu.hasDocMenu(draft as never) && docMenu.menuWordsStillLive(menuWords)) throw new ScreenDraftError(docMenu.DOC_MENU_WORDS_PROBLEM);
    // Hark's review item 3: the whole draft is checked again; no Admin key on a protected step
    const { protectedKeyProblems, PROTECTED_REASON } = await import("@/lib/ivr/menu-editor");
    const bad = protectedKeyProblems(draft as never);
    if (bad.length) throw new ScreenDraftError(`Not published. ${PROTECTED_REASON} Remove these keys first: ${bad.join(", ")}.`);
    // Hark's review item 4: every key's target is checked again (an item archived since, a recording removed ...)
    // MN-07: which of them block Make Live depends on the Owner's answer (all of them by default, as today)
    const { stuckProblems, safetySplit } = await import("@/lib/screen-stuck");
    const split = safetySplit(draft as never, stuckProblems(draft as never), brokenKeys(draft as never, targets), safety);
    const broken = split.blockKeys;
    if (broken.length) throw new ScreenDraftError(`Not published. These keys do not work: ${broken.map((b) => `${b.screen} key ${b.key} (${b.problem})`).join("; ")}`);
    // New plan 3J item 3: never leave a caller stuck (a screen with no lines, a main menu with no way out, a loop)
    const stuck = split.blockStuck;
    if (stuck.length) throw new ScreenDraftError(`Not made live. A caller could get stuck: ${stuck.map((x) => x.problem).join(" ")}`);
    await writeSettingValue(tx, LIVE_KEY, draft, userId);
    await writeSettingValue(tx, DRAFT_KEY, null, userId);
    await tx.update(schema.configVersions).set({ status: "replaced" }).where(and(eq(schema.configVersions.key, LIVE_KEY), eq(schema.configVersions.status, "live")));
    const [row] = await tx
      .insert(schema.configVersions)
      .values({ key: LIVE_KEY, value: wrapValue(draft), previous: wrapValue(live), status: "live", reason: why.slice(0, 300), createdBy: userId, publishedBy: userId, publishedAt: new Date() })
      .returning();
    await tx.insert(schema.auditLog).values({ userId, action: "phone.screens_published", entityType: "settings", entityId: LIVE_KEY, before: live as never, after: { version: row.id, reason: why } });
    if (words.length) await tx.insert(schema.auditLog).values({ userId, action: "phone.screens_words_approved_published", entityType: "settings", entityId: LIVE_KEY, after: { version: row.id, words } as never });
    return row.id;
  });
}

/** Throw the draft away; the live screens did not change. */
export async function discardScreens(userId: number | null) {
  const d = await raw(DRAFT_KEY);
  if (!d || typeof d !== "object") throw new ScreenDraftError("There are no draft changes.");
  await writeSettingValue(db, DRAFT_KEY, null, userId);
  await db.insert(schema.auditLog).values({ userId, action: "phone.screens_draft_discarded", entityType: "settings", entityId: DRAFT_KEY, before: d as never });
}

/** Undo the last publish: the screens from before it become a new draft (publish it to make it live). */
export async function undoScreens(userId: number | null) {
  return inTx(async (tx) => {
    const d = await raw(DRAFT_KEY, tx);
    if (d && typeof d === "object") throw new ScreenDraftError("There are draft changes waiting. Publish or discard them first.");
    const [last] = await tx.select().from(schema.configVersions).where(and(eq(schema.configVersions.key, LIVE_KEY), eq(schema.configVersions.status, "live"))).orderBy(desc(schema.configVersions.id)).limit(1);
    if (!last) throw new ScreenDraftError("Nothing has been published on Phone screens yet.");
    const live = await raw(LIVE_KEY, tx);
    if (!same(unwrapValue(last.value), live)) throw new ScreenDraftError("The live screens changed since the last publish. Nothing changed.");
    const before = unwrapValue(last.previous) ?? {};
    await writeSettingValue(tx, DRAFT_KEY, before, userId);
    await tx.insert(schema.auditLog).values({ userId, action: "phone.screens_undo_drafted", entityType: "settings", entityId: LIVE_KEY, after: { undoOf: last.id } });
  });
}

/**
 * New words callers would hear or get from this draft (Hark's Phases 1-3 review, item 7): a line turned on (or
 * added on) that has no uploaded recording (the computer voice would read its words), and a "Send a text" key that
 * is new or changed (its words are texted to callers). Publishing these needs "I approve these exact words".
 */
export type NewWords = { screen: string; kind: "line" | "text"; words: string };
export async function newWordsInDraft(): Promise<NewWords[]> {
  const d = await draftEditor();
  if (!d) return [];
  const l = await liveEditor();
  const { PROMPTS } = await import("@/lib/ivr/prompts");
  const recorded = new Set((await db.select({ key: schema.voicePrompts.key, rec: schema.voicePrompts.recordingId }).from(schema.voicePrompts)).filter((r) => r.rec).map((r) => r.key));
  const { customSlots } = await import("@/lib/custom-slots");
  const texts = Object.fromEntries((await customSlots()).map((c) => [c.key, c.text]));
  const wordsOf = (ref: string) => (PROMPTS as Record<string, { text: string }>)[ref]?.text ?? texts[ref] ?? "";
  const out: NewWords[] = [];
  for (const group of ["layouts", "extra"] as const) {
    for (const [screen, lines] of Object.entries(d[group])) {
      // the live lines, or the screen as built when nothing was ever changed there
      const liveLines = l[group][screen] ?? (group === "layouts" ? defaultLayout(screen) : []);
      const liveOn = new Set(liveLines.filter((x) => x.on).map((x) => x.ref));
      for (const line of lines ?? []) {
        if (!line.on || liveOn.has(line.ref) || line.ref === "star" || line.ref === "pause" || recorded.has(line.ref)) continue;
        const words = wordsOf(line.ref);
        if (words) out.push({ screen, kind: "line", words });
      }
    }
  }
  for (const [screen, keys] of Object.entries(d.keys)) {
    for (const k of keys ?? []) {
      if (k.action.type !== "text" || !k.on) continue;
      const before = (l.keys[screen] ?? []).find((x) => x.key === k.key);
      if (before && before.on && same(before.action, k.action)) continue;
      out.push({ screen, kind: "text", words: k.action.text });
    }
  }
  return out;
}
