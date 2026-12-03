"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireOwner } from "@/lib/auth";
import { msgQuery } from "@/lib/url-message";

/**
 * The move onto Admin's one option list (main and Admin, Dec 3, 2026): the website's own extra-option rules (saved in
 * optionLayers) are copied into optionRules (Options screen) and who may change a setting into settingChangeRoles
 * (My Settings). Owner only. Copy only: the website's saved rules stay where they were (never deleted), and a rule
 * already copied is not copied again. Rules Admin's list cannot take (customer words) are listed, not copied.
 */
export async function copyWebsiteRulesAction() {
  const owner = await requireOwner("/admin/config");
  const { rawSetting, saveSetting } = await import("@/lib/settings");
  const { parseLayers } = await import("@/lib/option-layers");
  const { layersToAdminRules, mergeCopied } = await import("@/lib/option-layers-convert");
  const { parseOptionRules } = await import("@/lib/setting-options");
  const { checkRuleList, ruleEligible } = await import("@/lib/setting-options-check");
  const { parseChangeRoles } = await import("@/lib/setting-change-roles");
  const { configDef } = await import("@/lib/config-registry");
  const layers = parseLayers(await rawSetting("optionLayers"));
  const r = layersToAdminRules(layers, (k) => Boolean(configDef(k)?.wording), (k) => configDef(k)?.type, (k) => ruleEligible(configDef(k)));
  const before = parseOptionRules(await rawSetting("optionRules"));
  const next = mergeCopied(before, r.rules);
  const added = next.length - before.length;
  let msg = `Copied ${added} rule${added === 1 ? "" : "s"} to the Options screen.`;
  try {
    if (added > 0) {
      const json = JSON.stringify(next);
      const bad = checkRuleList(json);
      if (bad) throw new Error(bad);
      await saveSetting("optionRules" as never, json as never, owner.userId ?? null, "Copied from the website's own extra options");
    }
    const roles = parseChangeRoles(await rawSetting("settingChangeRoles"));
    const newRoles = Object.fromEntries(Object.entries(r.changeRoles).filter(([k]) => !roles[k]));
    if (Object.keys(newRoles).length) {
      await saveSetting("settingChangeRoles" as never, JSON.stringify({ ...roles, ...newRoles }) as never, owner.userId ?? null, "Copied from the website's own extra options");
      msg += ` Who may change it: ${Object.keys(newRoles).length} setting${Object.keys(newRoles).length === 1 ? "" : "s"}.`;
    }
    // kept in the audit log too (who copied, how many, what was left Off or not copied)
    const { db, schema } = await import("@/lib/db");
    await db.insert(schema.auditLog).values({ userId: owner.userId ?? null, action: "settings.website_rules_copied", entityType: "setting", entityId: "optionRules", before: { rules: before.length }, after: { added, roles: Object.keys(newRoles), keptOff: r.keptOff, notCopied: r.notCopied } });
    if (r.keptOff.length) msg += ` Kept Off (please check): ${r.keptOff.join(", ")}.`;
    if (r.notCopied.length) msg += ` Not copied (customer words keep their own approval steps): ${r.notCopied.join(", ")}.`;
  } catch (e) {
    console.error("website rules copy failed", e);
    redirect(`/admin/config/options?${msgQuery(`Nothing copied: ${e instanceof Error ? e.message : "something went wrong"}`, "err")}`);
  }
  revalidatePath("/", "layout");
  revalidatePath("/admin", "layout");
  redirect(`/admin/config/options?${msgQuery(msg)}`);
}
