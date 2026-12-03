import { paSnapshot } from "@/lib/pa-options";

/**
 * Website-First Master Developer Specification (Abraham, Dec 3, 2026), architecture rule 4 and mandatory test 15:
 * "Preview deployments must never use ... live payment credentials" and "Preview environment cannot ... charge real
 * cards". Today the preview site has its own Sola settings in Vercel and shares the live database, so nothing in the
 * code stopped a preview from moving money.
 *
 * Admin switch previewNoMoney (Off = today): when On, a deployment Vercel marks as preview never moves money: no Sola
 * card page (the pay page shows the existing "Online payment is not available right now" line), no card payment by
 * phone, no refund, void, saved-card charge or Stripe charge. Reading reports is still allowed. The live site
 * (production) is never affected, whatever the switch says, because the check runs only where VERCEL_ENV is "preview".
 */
export const PREVIEW_MONEY_MESSAGE = "Not done: this is the preview site, and the Admin switch Preview Site Never Moves Money is On. Use the live site.";

export const isPreviewDeploy = (env: Record<string, string | undefined> = process.env) => env.VERCEL_ENV === "preview";

/** For quick checks that cannot wait for the database: the last settings load (the same snapshot the PA options use). */
export function previewBlocksMoneyNow(env: Record<string, string | undefined> = process.env, s: Record<string, unknown> = paSnapshot()): boolean {
  return isPreviewDeploy(env) && s.previewNoMoney === true;
}

/** Before anything that moves money: the saved switch, read fresh. */
export async function previewBlocksMoney(env: Record<string, string | undefined> = process.env): Promise<boolean> {
  if (!isPreviewDeploy(env)) return false;
  const { getSettings } = await import("@/lib/settings");
  return ((await getSettings()) as Record<string, unknown>).previewNoMoney === true;
}
