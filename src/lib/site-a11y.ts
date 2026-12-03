/**
 * Deep check W-11 (Dec 2, 2026): two helps for keyboard and screen-reader visitors, both new words, so both start Off
 * (Admin "siteA11yExtrasOn") until Abraham approves the exact words below:
 *  - a "Skip to Main Content" link, the first thing a keyboard visitor reaches (hidden until it gets focus);
 *  - the light-grey sample number in the phone boxes is read aloud as an example, not as a typed number.
 * Nothing changes on screen for other visitors.
 */
export const SKIP_LINK_WORDS = "Skip to Main Content";
export const PHONE_EXAMPLE_WORDS = "Example: 845-415-7585";
export const MAIN_ID = "main-content";

export async function a11yExtrasOn(): Promise<boolean> {
  try {
    const { getSettings } = await import("@/lib/settings");
    const v = ((await getSettings()) as Record<string, unknown>).siteA11yExtrasOn;
    return v === true || v === "on" || v === "true";
  } catch {
    return false;
  }
}
