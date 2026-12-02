import type { Metadata } from "next";
import "./globals.css";
import PhoneAutoFormat from "@/components/PhoneAutoFormat";
import { isLiveSite } from "@/lib/seo";
import { config } from "@/lib/config";

import { inter, poppins } from "./fonts";

const BASE_METADATA: Metadata = {
  // canonical and share links use the real site address, never a vercel.app one (item 7, Nov 25, 2026)
  metadataBase: new URL(config.siteUrl()),
  title: "Bounce House & Party Rentals in Kiryas Joel, NY | Hup Up Attractions",
  description:
    "Hup Up Attractions makes party planning easy with bounce house, laser tag, inflatable maze and paddle boat rentals in Kiryas Joel and Orange County, NY. Call (845) 777-7585.", // the phone follows Admin (generateMetadata below)
  // Only the live site is indexed; every preview stays noindex (SEO rule in CLAUDE.md).
  robots: isLiveSite() ? { index: true, follow: true } : { index: false, follow: false },
};

/** Website plan item 68: the description says the phone the website shows (Admin), today's number when unreadable. */
export async function generateMetadata(): Promise<Metadata> {
  const { websiteContact } = await import("@/lib/site-content");
  const phone = (await websiteContact()).phoneDisplay;
  return { ...BASE_METADATA, description: String(BASE_METADATA.description).replace("(845) 777-7585", phone) };
}

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${poppins.variable} ${inter.variable}`}>
      <body className="font-sans antialiased">
        <PhoneAutoFormat />
        {children}
      </body>
    </html>
  );
}
