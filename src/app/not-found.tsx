import type { Metadata } from "next";
import ErrorScreen from "@/components/site/ErrorScreen";

export const metadata: Metadata = { title: "Page Unavailable | Hup Up Attractions", robots: { index: false, follow: true }, description: null }; // S42: no description inherited from the home page (noindex)

/**
 * A page that can't be shown (Abraham, Nov 27, 2026, item 7): the same branded error page as error.tsx, with the site
 * header and footer, the approved words and one button back to the homepage. No database needed.
 */
export default async function NotFound() {
  const { websiteContact } = await import("@/lib/site-content");
  let words: { heading: string | null; text: string | null } | undefined;
  try {
    const { getSettings } = await import("@/lib/settings");
    words = (await import("@/lib/decided-alternatives")).errorWords((await getSettings()) as never); // W13: own words (empty = Abraham's)
  } catch {
    words = undefined;
  }
  return <ErrorScreen contact={await websiteContact()} words={words} />; // the website's phone and email (Admin, item 68; hotline if unreadable)
}
