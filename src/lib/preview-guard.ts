/**
 * Phase 1 item O15 (Website-First p2 §2 rule 4 "Preview deployments must never use ... live SMS credentials" and p11
 * test 15 "Preview environment cannot send real SMS or charge real cards"; Complete Rental System p17 test 21). Until
 * now only the preview's own keys decided this: a preview with Twilio or Resend keys would really send. With the switch
 * "previewNoRealSends" on (off by default, as today), a preview or development build never sends a real text or email:
 * it is written to the log and marked as a test, exactly like a build without keys. The live site is never affected.
 */
export function onPreviewOrDev(env: NodeJS.ProcessEnv = process.env): boolean {
  return Boolean(env.VERCEL_ENV) && env.VERCEL_ENV !== "production";
}

/** Should this real send be stopped? Only on a preview/development build, and only with the switch on. */
export async function previewStopsSends(env: NodeJS.ProcessEnv = process.env): Promise<boolean> {
  if (!onPreviewOrDev(env)) return false;
  try {
    const { getSettings } = await import("@/lib/settings");
    return (await getSettings()).previewNoRealSends === true;
  } catch {
    return true; // on a preview, if the switch can't be read, the safe side is not to send
  }
}
