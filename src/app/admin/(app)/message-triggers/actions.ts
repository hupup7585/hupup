"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireOwner } from "@/lib/auth";
import { ConfigError } from "@/lib/config-versions";
import { publishNow, undoNow } from "@/lib/setting-publish";
import { msgQuery } from "@/lib/url-message";
import { TEMPLATES_KEY, applyTemplateOp, loadTemplates, type TemplateOp } from "@/lib/message-templates";
import { MESSAGE_DATES_KEY, MESSAGE_DATE_LIST, parseMessageDates } from "@/lib/message-dates";
import { ALERTS_KEY, applyAlertOp, loadAlerts, type Via } from "@/lib/owner-alert-routes";
import { NEW_EVENTS, TRIGGERS_KEY, applyTriggerOp, loadTriggers, type Channel, type CustomTrigger, type TriggerOp } from "@/lib/message-triggers";

/**
 * Messages and triggers (new plan, Abraham, Dec 2, 2026): Owner only (R6). Every change is written through the
 * settings history (who, when, old and new; the Activity log), so "Undo the last change" steps back one change.
 * Saving here is the Owner's approval of the list; new words still wait as a draft until he presses Approve (R3).
 */
/** The link mark that jumps to one entry's box on the page */
const ANCHOR = "\u0023";

async function run(tab: string, key: string, change: (userId: number | null) => Promise<void>, ok: string) {
  const owner = await requireOwner("/admin/message-triggers");
  let msg = ok;
  let good = true;
  try {
    await change(owner.userId);
  } catch (e) {
    good = false;
    msg = e instanceof ConfigError ? `Not saved: ${e.message}` : "Not saved: something went wrong. Nothing changed.";
    if (!(e instanceof ConfigError)) console.error("messages and triggers action failed", e);
  }
  revalidatePath("/admin", "layout");
  redirect(`/admin/message-triggers?tab=${encodeURIComponent(tab)}&${msgQuery(msg, good ? "ok" : "err")}${key ? `${ANCHOR}${encodeURIComponent(key)}` : ""}`);
}

const REASON: Record<TemplateOp["op"], string> = {
  add: "Template added (words waiting for approval)",
  rename: "Template renamed",
  draft: "New words saved as a draft (waiting for approval)",
  approve: "Words approved by the Owner",
  discard: "Draft words discarded",
  remove: "Template removed",
  toggle: "Template turned on or off",
  move: "Driver list order changed",
};

async function templateOp(o: TemplateOp, ok: string, anchor: string) {
  await run("templates", anchor, async (u) => {
    const r = applyTemplateOp(await loadTemplates(), o);
    if (!r.ok) throw new ConfigError(r.error);
    await publishNow(TEMPLATES_KEY, JSON.stringify(r.value), u, REASON[o.op]);
  }, ok);
}

const str = (f: FormData, k: string) => String(f.get(k) ?? "").replace(/\r/g, "");

export async function addTemplateAction(f: FormData) {
  const use = str(f, "use") === "other" ? "other" : "driver";
  await templateOp({ op: "add", id: `c${Date.now()}`, label: str(f, "label"), use, words: str(f, "words") }, "Added. The words wait for your approval below; nothing is sent until you approve them.", "custom");
}
export async function renameTemplateAction(f: FormData) {
  await templateOp({ op: "rename", id: str(f, "id"), label: str(f, "label") }, "Renamed.", str(f, "id"));
}
export async function draftTemplateAction(f: FormData) {
  await templateOp({ op: "draft", id: str(f, "id"), words: str(f, "words") }, "Saved as a draft. The approved words are still the ones sent until you approve.", str(f, "id"));
}
export async function approveTemplateAction(f: FormData) {
  if (f.get("approve") !== "on") return run("templates", str(f, "id"), async () => { throw new ConfigError("Tick that you approve these exact words first."); }, "");
  await templateOp({ op: "approve", id: str(f, "id") }, "Approved. These words are sent from now on.", str(f, "id"));
}
export async function discardTemplateAction(f: FormData) {
  await templateOp({ op: "discard", id: str(f, "id") }, "Draft discarded.", str(f, "id"));
}
export async function removeTemplateAction(f: FormData) {
  await templateOp({ op: "remove", id: str(f, "id") }, "Removed. Undo the last change brings it back.", "custom");
}
export async function toggleTemplateAction(f: FormData) {
  await templateOp({ op: "toggle", key: str(f, "key") }, "Saved.", str(f, "key"));
}
export async function moveTemplateAction(f: FormData) {
  await templateOp({ op: "move", key: str(f, "key"), dir: str(f, "dir") === "up" ? "up" : "down" }, "Moved.", str(f, "key"));
}
export async function undoTemplatesAction() {
  await run("templates", "", (u) => undoNow(TEMPLATES_KEY, u), "The list from before the last change is back.");
}

/* Triggers (new plan item 34) */
async function triggerOp(o: TriggerOp, ok: string, anchor: string) {
  await run("triggers", anchor, async (u) => {
    const r = applyTriggerOp(await loadTriggers(), o);
    if (!r.ok) throw new ConfigError(r.error);
    await publishNow(TRIGGERS_KEY, JSON.stringify(r.value), u, `Trigger ${o.op === "add" ? "added" : o.op === "edit" ? "changed" : o.op === "remove" ? "removed" : o.op === "toggle" ? "turned on or off" : "moved"}`);
  }, ok);
}
function triggerFrom(f: FormData, id: string): CustomTrigger {
  const ch = str(f, "channel");
  const ev = str(f, "event");
  const mins = Number(str(f, "delayMinutes") || "0");
  return { id, name: str(f, "name").trim(), event: ev in NEW_EVENTS ? ev : "", who: str(f, "who") === "owner" ? "owner" : "customer", channel: (["text", "email", "both"].includes(ch) ? ch : "text") as Channel, template: str(f, "template"), on: f.get("on") === "on", delayMinutes: Number.isFinite(mins) ? mins : -1 };
}
export async function addTriggerAction(f: FormData) {
  const id = `t${Date.now()}`;
  await triggerOp({ op: "add", t: triggerFrom(f, id) }, "Added. It shows Needs Claude to connect: nothing is sent by it until Claude connects it.", id);
}
export async function editTriggerAction(f: FormData) {
  const id = str(f, "id");
  await triggerOp({ op: "edit", t: triggerFrom(f, id) }, "Saved.", id);
}
export async function removeTriggerAction(f: FormData) {
  await triggerOp({ op: "remove", id: str(f, "id") }, "Removed. Undo the last change brings it back.", "");
}
export async function toggleTriggerAction(f: FormData) {
  await triggerOp({ op: "toggle", id: str(f, "id") }, "Saved.", str(f, "id"));
}
export async function moveTriggerAction(f: FormData) {
  await triggerOp({ op: "move", id: str(f, "id"), dir: str(f, "dir") === "up" ? "up" : "down" }, "Moved.", str(f, "id"));
}
export async function undoTriggersAction() {
  await run("triggers", "", (u) => undoNow(TRIGGERS_KEY, u), "The triggers from before the last change are back.");
}

/* Text rules (new plan item 35): only these settings can be saved from this tab; each is checked by its own rule */
const RULE_KEYS = ["orderStopGapDays", "smsCatalogRepeatDays", "helpReplyText", "extraStopWords", "extraHelpWords", "extraNopromoWords"];
export async function saveRuleAction(f: FormData) {
  const key = str(f, "key");
  await run("rules", key, async (u) => {
    if (!RULE_KEYS.includes(key)) throw new ConfigError("Unknown rule.");
    await publishNow(key, str(f, "value").trim(), u, "Changed on Messages and triggers > Text rules");
  }, "Saved. It works from the next text.");
}
export async function undoRuleAction(f: FormData) {
  const key = str(f, "key");
  await run("rules", key, async (u) => {
    if (!RULE_KEYS.includes(key)) throw new ConfigError("Unknown rule.");
    await undoNow(key, u);
  }, "The value from before the last change is back.");
}

/* Owner alerts (new plan item 37) */
export async function saveAlertAction(f: FormData) {
  const id = str(f, "id");
  const via = str(f, "via");
  const staff = f.getAll("staff").map((x) => Number(x)).filter((n) => Number.isInteger(n) && n > 0);
  await run("alerts", id, async (u) => {
    const r = applyAlertOp(await loadAlerts(), { op: "set", id, route: { on: f.get("on") === "on", via: (["email", "text", "both"].includes(via) ? via : "email") as Via, staff } });
    if (!r.ok) throw new ConfigError(r.error);
    await publishNow(ALERTS_KEY, JSON.stringify(r.value), u, "Owner alert changed");
  }, "Saved. The next alert goes this way.");
}
export async function saveInfoPhoneAction(f: FormData) {
  const raw = str(f, "phone").trim();
  const { toE164 } = await import("@/lib/phone");
  const phone = raw ? (toE164(raw) ?? raw) : "";
  await run("alerts", "info-phone", async (u) => {
    const r = applyAlertOp(await loadAlerts(), { op: "infoPhone", phone });
    if (!r.ok) throw new ConfigError(r.error);
    await publishNow(ALERTS_KEY, JSON.stringify(r.value), u, "Number for info@ texts changed");
  }, "Saved. info@ emails are texted to this number, and MORE works only from it.");
}
export async function undoAlertsAction() {
  await run("alerts", "", (u) => undoNow(ALERTS_KEY, u), "The alerts from before the last change are back.");
}

/* Dates in texts and emails (new plan item 39) */
export async function saveMessageDatesAction(f: FormData) {
  const v: Record<string, string> = {};
  for (const m of MESSAGE_DATE_LIST) {
    const pick = f.get(m.id) === "both" ? "both" : "en";
    if (pick !== m.def) v[m.id] = pick; // only what differs from today is saved
  }
  await run("dates", "", async (u) => {
    const r = parseMessageDates(JSON.stringify(v));
    if (!r.ok) throw new ConfigError(r.error);
    await publishNow(MESSAGE_DATES_KEY, Object.keys(r.value).length ? JSON.stringify(r.value) : "", u, "Dates in messages changed");
  }, "Saved. The next messages show the dates this way.");
}
export async function undoMessageDatesAction() {
  await run("dates", "", (u) => undoNow(MESSAGE_DATES_KEY, u), "The dates from before the last change are back.");
}
