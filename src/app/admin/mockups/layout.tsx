import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { currentStaff } from "@/lib/auth";

/**
 * Sample pages for Abraham only (Nov 30, 2026, 12:46 AM ET): behind the Owner sign-in, at /admin/mockups. Anyone else,
 * signed out (the middleware) or signed in without the Owner role (here), gets the normal not-found page. Never indexed,
 * not linked from the site, not in the sitemap; the old public /mockups addresses no longer exist.
 */
export const metadata: Metadata = { robots: { index: false, follow: false, nocache: true }, description: null };
export const dynamic = "force-dynamic";

export default async function MockupsLayout({ children }: { children: React.ReactNode }) {
  const s = await currentStaff();
  if (!s || s.role !== "owner") notFound();
  return children;
}
