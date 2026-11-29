import type { Metadata } from "next";

/** Review pages for Abraham only: never indexed, not linked from the site, not in the sitemap. */
export const metadata: Metadata = { robots: { index: false, follow: false, nocache: true }, description: null }; // S42: no description inherited from the home page (noindex)

export default function MockupsLayout({ children }: { children: React.ReactNode }) {
  return children;
}
