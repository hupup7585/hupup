import { ImageResponse } from "next/og";
import { theme } from "@/lib/theme";

export const alt = "Hup Up Attractions: Bringing something special to every occasion";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";
/** Rebuilt at least hourly, so a new phone or new colors from Admin reach the share picture (audit Dec 2, 2026). */
export const revalidate = 3600;

export default async function OgImage() {
  const { websiteContact } = await import("@/lib/site-content");
  const phone = (await websiteContact()).phoneDisplay; // the website's phone (Admin, item 68)
  // the brand colors from Admin (item 68; audit Dec 2, 2026): today's colors until the Owner publishes new ones
  let colors: { sky: string; deep: string; yellow: string } = theme;
  try {
    const { getSettings } = await import("@/lib/settings");
    const { siteColors } = await import("@/lib/site-colors");
    colors = siteColors(((await getSettings()) as Record<string, unknown>).siteColors);
  } catch {
    /* today's colors */
  }
  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", flexDirection: "column", justifyContent: "center", padding: 80, background: colors.sky, color: colors.deep }}>
        <div style={{ display: "flex", fontSize: 44, fontWeight: 800 }}>
          Hup Up <span style={{ background: colors.yellow, padding: "0 12px", marginLeft: 12, borderRadius: 10 }}>Attractions</span>
        </div>
        <div style={{ fontSize: 76, fontWeight: 800, lineHeight: 1.05, marginTop: 36, maxWidth: 1000 }}>Bringing Something Special to Every Occasion</div>
        <div style={{ fontSize: 36, marginTop: 36, fontWeight: 700 }}>{`Call to Book ${phone}`}</div>
      </div>
    ),
    size,
  );
}
