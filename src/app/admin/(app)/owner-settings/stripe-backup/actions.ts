"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireOwner } from "@/lib/auth";
import { msgQuery } from "@/lib/url-message";
import type { KeyField } from "@/lib/stripe-backup";

/** Q22: Admin > Settings > Payments > Stripe Backup. Owner only (each action checks again). */
const BACK = "/admin/owner-settings/stripe-backup";
const FIELDS: KeyField[] = ["publishable", "secret", "webhook"];

function done(msg: string, good: boolean): never {
  revalidatePath(BACK);
  redirect(`${BACK}?${msgQuery(msg, good ? "ok" : "err")}`);
}

export async function saveKeyAction(f: FormData) {
  const owner = await requireOwner("/admin/owner-settings/stripe-backup");
  const field = String(f.get("field") ?? "") as KeyField;
  if (!FIELDS.includes(field)) done("Not saved: unknown field.", false);
  const { saveBackupKey, KEY_LABELS } = await import("@/lib/stripe-backup");
  const r = await saveBackupKey(field, String(f.get("value") ?? ""), owner.userId);
  if ("error" in r) done(`Not saved: ${r.error}`, false);
  done(`${KEY_LABELS[field]} saved (encrypted; only the last 4 are shown).`, true);
}

export async function removeKeyAction(f: FormData) {
  const owner = await requireOwner("/admin/owner-settings/stripe-backup");
  const field = String(f.get("field") ?? "") as KeyField;
  if (!FIELDS.includes(field)) done("Not removed: unknown field.", false);
  const { removeBackupKey, KEY_LABELS } = await import("@/lib/stripe-backup");
  await removeBackupKey(field, owner.userId);
  done(`${KEY_LABELS[field]} removed.`, true);
}

export async function switchAction(f: FormData) {
  const owner = await requireOwner("/admin/owner-settings/stripe-backup");
  const on = f.get("on") === "1";
  const { setBackupOn } = await import("@/lib/stripe-backup");
  const r = await setBackupOn(on, owner.userId);
  if ("error" in r) done(`Not changed: ${r.error}`, false);
  done(on ? "Stripe backup is On: when Sola fails, payments go to Stripe." : "Stripe backup is Off: Sola only.", true);
}

export async function optionsAction(f: FormData) {
  const owner = await requireOwner("/admin/owner-settings/stripe-backup");
  const { saveBackupOptions } = await import("@/lib/stripe-backup");
  const r = await saveBackupOptions(
    { timeoutSec: Number(f.get("timeoutSec")), onDown: f.get("onDown") === "on", onTimeout: f.get("onTimeout") === "on", onServerError: f.get("onServerError") === "on", connector: String(f.get("connector") ?? "") },
    owner.userId,
  );
  if ("error" in r) done(`Not saved: ${r.error}`, false);
  done("Saved.", true);
}

export async function testAction(f: FormData) {
  await requireOwner("/admin/owner-settings/stripe-backup");
  const which = f.get("which") === "twilio" ? "twilio" : "stripe";
  const sb = await import("@/lib/stripe-backup");
  const r = which === "stripe" ? await sb.testStripeConnection() : await sb.testTwilioConnector();
  const { db, schema } = await import("@/lib/db");
  await db.insert(schema.auditLog).values({ action: `settings.stripe_backup_test_${which}`, entityType: "settings", entityId: sb.BACKUP_KEY, after: r });
  done(`${which === "stripe" ? "Stripe" : "Twilio Pay connector"}: ${r.pass ? "Pass" : "Fail"}. ${r.reason}`, r.pass);
}
