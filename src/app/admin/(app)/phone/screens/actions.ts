"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireOwner } from "@/lib/auth";
import { addCustomSlot } from "@/lib/custom-slots";
import { allSlots } from "@/lib/recording-slots";
import { customSlots } from "@/lib/custom-slots";
import { addLine, moveLine, removeKey, removeLine, setKey, toggleLine, KEY_ACTIONS, type Editor, type KeyAction } from "@/lib/ivr/menu-editor";
import { SCREENS } from "@/lib/ivr/screens";
import { ScreenDraftError, discardScreens, editScreenDraft, publishScreens, undoScreens } from "@/lib/screen-drafts";

/**
 * Admin > Phone > Screens (Abraham, Nov 26, 2026): Owner only, audited. Draft first (Admin handoff Phase 3; Hark's
 * review M13): every change goes to the draft; callers hear it only after Publish (src/lib/screen-drafts.ts).
 */
/** One locked read-change-write of the draft (Hark's review item 13): edits made at the same moment both survive. */
async function edit(screen: string, userId: number | null, action: string, fn: (d: Editor) => Editor | { error: string }) {
  const r = await editScreenDraft(screen, userId, action, fn);
  revalidatePath("/admin/phone/screens", "layout");
  return r;
}
const back = (screen: string, q: string) => redirect(`/admin/phone/screens/${encodeURIComponent(screen)}?${q}`);
const where = (fd: FormData) => {
  const layout = String(fd.get("layout") ?? "");
  return layout ? { layout } : { screen: String(fd.get("screen") ?? "") };
};

export async function moveLineAction(fd: FormData) {
  const o = await requireOwner("/admin/phone/screens");
  const screen = String(fd.get("screen") ?? "");
  await edit(screen, o.userId, "phone.screen_line_moved", (d) => moveLine(d, where(fd), Number(fd.get("index")), fd.get("dir") === "up" ? -1 : 1));
  back(screen, "ok=1");
}

export async function toggleLineAction(fd: FormData) {
  const o = await requireOwner("/admin/phone/screens");
  const screen = String(fd.get("screen") ?? "");
  await edit(screen, o.userId, "phone.screen_line_switched", (d) => toggleLine(d, where(fd), Number(fd.get("index")), fd.get("on") === "1"));
  back(screen, "ok=1");
}

export async function removeLineAction(fd: FormData) {
  const o = await requireOwner("/admin/phone/screens");
  const screen = String(fd.get("screen") ?? "");
  await edit(screen, o.userId, "phone.screen_line_removed", (d) => removeLine(d, where(fd), Number(fd.get("index"))));
  back(screen, "ok=1");
}

/** Add a line: any recording from the list, or a new one (its exact text; it gets its own slot for a recording). Starts off. */
export async function addLineAction(fd: FormData) {
  const o = await requireOwner("/admin/phone/screens");
  const screen = String(fd.get("screen") ?? "");
  let ref = String(fd.get("ref") ?? "");
  const name = String(fd.get("name") ?? "").trim();
  const text = String(fd.get("text") ?? "").trim();
  if (!ref && name && text) {
    const existing = allSlots([], {}, await customSlots()).map((s) => ({ key: s.key, group: s.group }));
    // New plan 3B item 2: a contraction is refused unless the Owner ticks the override for an approved exception (logged)
    const allowContraction = fd.get("allowContraction") === "on";
    const r = await addCustomSlot({ name, group: "Menu lines", text, lookup: `${screen} ${name}`, allowContraction }, existing, o.userId);
    if (!r.ok) return back(screen, `err=${encodeURIComponent(`Not saved. ${r.message} If these exact words are an approved exception, tick "Approved Exception: Keep the Contraction" and add it again.`)}`);
    ref = r.key;
    if (allowContraction) {
      const { db, schema } = await import("@/lib/db");
      await db.insert(schema.auditLog).values({ userId: o.userId, action: "phone.screen_line_contraction_allowed", entityType: "recording_slot", entityId: ref, after: { text } });
    }
  }
  if (!ref) return back(screen, `err=${encodeURIComponent("Pick a recording from the list, or type a name and the exact words for a new one.")}`);
  const at = fd.get("at") === "" || fd.get("at") === null ? undefined : Number(fd.get("at"));
  await edit(screen, o.userId, "phone.screen_line_added", (d) => addLine(d, where(fd), ref, at));
  back(screen, `ok=${encodeURIComponent("Added to the draft, switched off. Turn it on when its recording is ready, then publish.")}`);
}

export async function setKeyAction(fd: FormData) {
  const o = await requireOwner("/admin/phone/screens");
  const screen = String(fd.get("screen") ?? "");
  const type = String(fd.get("type") ?? "") as KeyAction["type"];
  if (!(type in KEY_ACTIONS)) return back(screen, "err=Choose what the key does.");
  const v = (k: string) => String(fd.get(k) ?? "").trim();
  const action: KeyAction =
    type === "screen" ? { type, target: v("target") }
    : type === "ring" ? { type, ext: v("ext") }
    : type === "voicemail" ? { type, box: v("box") }
    : type === "play" ? { type, lines: fd.getAll("lines").map(String).filter(Boolean) }
    : type === "text" ? { type, text: v("text"), ...(v("picture") ? { picture: v("picture") } : {}) }
    : type === "forward" ? { type, phone: v("phone") }
    : type === "item" ? { type, productId: Number(v("productId")) }
    : type === "category" ? { type, categoryId: Number(v("categoryId")) }
    : type === "hangup" ? { type, ...(v("byeLine") ? { line: v("byeLine") } : {}) }
    : { type: "back" };
  // Every target must be real (Hark's review item 4): screen, extension, box, item, number and recordings
  const { keyTargetProblem, loadKeyTargets } = await import("@/lib/screen-keys");
  const { editingEditor } = await import("@/lib/screen-drafts");
  const problem = keyTargetProblem(action, { ...(await loadKeyTargets()), ownScreens: new Set(Object.keys((await editingEditor()).own ?? {})) });
  if (problem) return back(screen, `err=${encodeURIComponent(`Not saved. ${problem}`)}`);
  // New plan 3D item 5: a key that works today changes only after the Owner confirms
  if (fd.get("on") === "on" && (SCREENS[screen]?.keys ?? "").includes(v("key")) && fd.get("confirmChange") !== "on") {
    return back(screen, `err=${encodeURIComponent(`Not saved. Key ${v("key")} works today. Callers who press it will get the new action. Tick "Yes, change this key" and save again.`)}`);
  }
  const r = await edit(screen, o.userId, "phone.screen_key_set", (d) => setKey(d, screen, { key: v("key"), on: fd.get("on") === "on", line: v("line") || undefined, action }));
  if (r.error) return back(screen, `err=${encodeURIComponent(r.error)}`);
  back(screen, "ok=1");
}

export async function removeKeyAction(fd: FormData) {
  const o = await requireOwner("/admin/phone/screens");
  const screen = String(fd.get("screen") ?? "");
  if (!SCREENS[screen] && !screen.startsWith("own:")) return back(screen, "err=Unknown screen.");
  await edit(screen, o.userId, "phone.screen_key_removed", (d) => removeKey(d, screen, String(fd.get("key") ?? "")));
  back(screen, "ok=1");
}

/** Publish, discard and undo the draft (all screens at once). */
async function draftAction(fd: FormData, fn: (userId: number | null) => Promise<unknown>, done: string) {
  const o = await requireOwner("/admin/phone/screens");
  const screen = String(fd.get("screen") ?? "");
  let q = `ok=${encodeURIComponent(done)}`;
  try {
    await fn(o.userId);
  } catch (e) {
    if (!(e instanceof ScreenDraftError)) console.error("screen draft action failed", e);
    q = `err=${encodeURIComponent(e instanceof ScreenDraftError ? `Not done: ${e.message}` : "Not done: something went wrong. The live screens did not change.")}`;
  }
  revalidatePath("/admin/phone/screens", "layout");
  return screen ? back(screen, q) : redirect(`/admin/phone/screens?${q}`);
}
export async function publishScreensAction(fd: FormData) {
  await draftAction(fd, async (u) => {
    // deep check A-01 (Dec 3, 2026): approving the words needs the Approve Wording tick
    if (fd.get("approveWords") === "on") {
      const no = await (await import("@/lib/staff-perms")).actionRefusal(await requireOwner("/admin/phone/screens"), "action:approveWording");
      if (no) throw new ScreenDraftError(no);
    }
    return publishScreens(u, String(fd.get("reason") ?? ""), { approveWords: fd.get("approveWords") === "on" });
  }, "Published. Callers hear the new screens from the next call step.");
}
export async function discardScreensAction(fd: FormData) {
  await draftAction(fd, (u) => discardScreens(u), "Draft discarded. The live screens did not change.");
}
export async function undoScreensAction(fd: FormData) {
  await draftAction(fd, (u) => undoScreens(u), "The screens from before the last publish are ready as a draft. Publish them to make them live.");
}

/** New plan 3A item 6: undo one published change on this screen; its lines and keys from before it become a draft. */
export async function undoScreenChangeAction(fd: FormData) {
  const o = await requireOwner("/admin/phone/screens");
  const screen = String(fd.get("screen") ?? "");
  const version = Number(fd.get("version"));
  if ((!SCREENS[screen] && !screen.startsWith("own:")) || !Number.isInteger(version)) return back(screen, "err=Unknown change."); // the Owner's own screens can be undone too (audit, Dec 3)
  const { undoScreenChange } = await import("@/lib/screen-history");
  const r = await undoScreenChange(screen, version, o.userId);
  if (r.error) return back(screen, `err=${encodeURIComponent(r.error)}`);
  revalidatePath(`/admin/phone/screens/${encodeURIComponent(screen)}`);
  back(screen, `ok=${encodeURIComponent("The screen as it was before that change is now a draft. Press Make Live to put it on the phone line.")}`);
}

/** New plan 3B item 1h: the pause after a line (none, half a second, three quarters, one second); a draft change. */
export async function setLinePauseAction(fd: FormData) {
  const o = await requireOwner("/admin/phone/screens");
  const screen = String(fd.get("screen") ?? "");
  const { LINE_PAUSES, setLinePause } = await import("@/lib/ivr/menu-editor");
  const ms = Number(fd.get("pause"));
  const pause = (LINE_PAUSES as readonly number[]).includes(ms) ? (ms as (typeof LINE_PAUSES)[number]) : null;
  await edit(screen, o.userId, "phone.screen_line_pause", (d) => setLinePause(d, where(fd), Number(fd.get("index")), pause));
  back(screen, "ok=1");
}

/** New plan 3B item 1g: when a line plays (every time, or only in one case); a draft change. */
export async function setLineWhenAction(fd: FormData) {
  const o = await requireOwner("/admin/phone/screens");
  const screen = String(fd.get("screen") ?? "");
  const { LINE_WHENS, setLineWhen } = await import("@/lib/ivr/menu-editor");
  const v = String(fd.get("when") ?? "");
  const when = (LINE_WHENS as readonly string[]).includes(v) ? (v as (typeof LINE_WHENS)[number]) : null;
  // "Only when a switch is on": the switch must be one of the Owner's on/off settings
  const { configDefs } = await import("@/lib/config-registry");
  const sw = String(fd.get("switchKey") ?? "");
  const isSwitch = configDefs().some((d) => d.key === sw && d.type === "bool");
  if (when === "switchOn" && !isSwitch) return back(screen, `err=${encodeURIComponent("Not saved. Choose which switch.")}`);
  await edit(screen, o.userId, "phone.screen_line_when", (d) => setLineWhen(d, where(fd), Number(fd.get("index")), when, isSwitch ? sw : undefined));
  back(screen, "ok=1");
}

/**
 * New plan 9C item 19: add one of the Owner's own screens, empty or copied from an existing screen (its lines, and the
 * keys set in Admin on it; built keys are code and are not copied). A draft change, like every edit here.
 */
export async function addOwnScreenAction(fd: FormData) {
  const o = await requireOwner("/admin/phone/screens");
  const name = String(fd.get("name") ?? "").trim().replace(/\s+/g, " ").slice(0, 80);
  const from = String(fd.get("copyFrom") ?? "");
  const base = name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 30) || "screen";
  if (!name) return redirect(`/admin/phone/screens?err=${encodeURIComponent("Not saved. Type a name for the new screen.")}`);
  const { defaultLayout, layoutIdFor, OWN_PREFIX } = await import("@/lib/ivr/menu-editor");
  const { PROMPTS } = await import("@/lib/ivr/prompts");
  let made = "";
  const r = await edit(`${OWN_PREFIX}${base}`, o.userId, "phone.own_screen_added", (d) => {
    let id = base;
    for (let i = 2; d.own?.[id]; i++) id = `${base}-${i}`;
    made = id;
    const key = `${OWN_PREFIX}${id}`;
    let lines: { ref: string; on: boolean }[] = [];
    let keys = [] as typeof d.keys[string];
    if (from.startsWith(OWN_PREFIX)) {
      lines = (d.extra[from] ?? []).map((l) => ({ ...l }));
      keys = (d.keys[from] ?? []).map((k) => ({ ...k }));
    } else if (SCREENS[from]) {
      const lay = SCREENS[from].combos.map(layoutIdFor)[0];
      const refs = lay ? (d.layouts[lay] ?? defaultLayout(lay)).filter((l) => l.on).map((l) => l.ref) : SCREENS[from].lines.filter((r) => r in PROMPTS);
      lines = refs.filter((r) => r !== "star" && r !== "pause").map((ref) => ({ ref, on: true }));
      keys = (d.keys[from] ?? []).map((k) => ({ ...k }));
    }
    return { ...d, own: { ...(d.own ?? {}), [id]: { name, on: true } }, extra: { ...d.extra, [key]: lines }, keys: { ...d.keys, [key]: keys } };
  });
  if (r.error) return redirect(`/admin/phone/screens?err=${encodeURIComponent(r.error)}`);
  redirect(`/admin/phone/screens/${encodeURIComponent(`own:${made}`)}?ok=${encodeURIComponent("Added to the draft. Callers reach it only from a key set to go to it, after Make Live, with the Use the Phone screens editor switch on.")}`);
}

/** Rename, or turn on or off (kept, never deleted), one of the Owner's own screens; a draft change. */
export async function setOwnScreenAction(fd: FormData) {
  const o = await requireOwner("/admin/phone/screens");
  const screen = String(fd.get("screen") ?? "");
  const id = screen.replace(/^own:/, "");
  const name = String(fd.get("name") ?? "").trim().replace(/\s+/g, " ").slice(0, 80);
  const on = fd.get("on");
  const r = await edit(screen, o.userId, "phone.own_screen_changed", (d) => {
    const cur = d.own?.[id];
    if (!cur) return { error: "That screen was not found." };
    return { ...d, own: { ...d.own, [id]: { name: name || cur.name, on: on === null ? cur.on : on === "1" } } };
  });
  if (r.error) return back(screen, `err=${encodeURIComponent(`Not saved. ${r.error}`)}`);
  back(screen, "ok=1");
}

/**
 * New plan 3G items 1 and 2: the Owner sets this screen's own wait and no-key end (or every key screen of its kind).
 * Saved to Phone Line's per-screen timing list with a history row, so All Settings shows it and Undo works there.
 */
export async function setScreenTimingAction(fd: FormData) {
  const o = await requireOwner("/admin/phone/screens");
  const screen = String(fd.get("screen") ?? "");
  if (!SCREENS[screen] || !SCREENS[screen].keys.length) return back(screen, `err=${encodeURIComponent("Not saved. This screen does not wait for a key.")}`);
  const num = (k: string) => {
    const v = String(fd.get(k) ?? "").trim();
    return v === "" ? null : Number(v);
  };
  const { getSettings, saveSetting } = await import("@/lib/settings");
  const { screensOfKind, withScreenTiming } = await import("@/lib/screen-timing-edit");
  const ids = fd.get("all") === "1" ? screensOfKind(screen) : [screen];
  const cur = String(((await getSettings()) as Record<string, unknown>).phoneScreenTiming ?? "");
  const r = withScreenTiming(cur, ids, { wait: num("wait"), end: num("end") });
  if (r.problem) return back(screen, `err=${encodeURIComponent(`Not saved. ${r.problem}`)}`);
  await saveSetting("phoneScreenTiming", r.text as never, o.userId, ids.length > 1 ? `Phone screens: ${screen} and ${ids.length - 1} more of its kind` : `Phone screens: ${screen}`);
  revalidatePath(`/admin/phone/screens/${encodeURIComponent(screen)}`);
  back(screen, `ok=${encodeURIComponent(ids.length > 1 ? `Saved on ${ids.length} screens. Undo it on All Settings (Phone screen timing).` : "Saved. Undo it on All Settings (Phone screen timing).")}`);
}

/**
 * New plan F4 (b) (Dec 3, 2026): load the Rental Specification's main menu keys into the DRAFT (one click). Callers
 * keep the live menu; publishing is refused until the main menu words are changed and approved (screen-drafts.ts).
 */
export async function loadDocMenuDraftAction() {
  const o = await requireOwner("/admin/phone/screens");
  const { withDocMenu } = await import("@/lib/ivr/doc-menu-preset");
  const r = await edit("menu", o.userId, "phone.screen_doc_menu_loaded", (d) => withDocMenu(d));
  if (r.error) return redirect(`/admin/phone/screens?err=${encodeURIComponent(r.error)}`);
  redirect(`/admin/phone/screens?ok=${encodeURIComponent("The Rental Specification menu keys are in the draft. Callers still hear the live menu. Change and approve the main menu words before publishing, or discard the draft.")}`);
}
