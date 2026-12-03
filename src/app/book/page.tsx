import { notFound, redirect } from "next/navigation";
import { bookTargetHref } from "@/lib/book-paths";

export const dynamic = "force-dynamic";

/** /book (long list item 8): where the Owner chose in Admin (Website: switches); today the "temporarily unavailable" page. */
export default async function BookPath(): Promise<never> {
  let href: string | null = null;
  try {
    const { getSettings } = await import("@/lib/settings");
    href = bookTargetHref(((await getSettings()) as Record<string, unknown>).siteBookPathTarget);
  } catch {
    href = null;
  }
  if (href) redirect(href);
  notFound();
}
