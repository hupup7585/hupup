import { beforeAll, describe, expect, it, vi } from "vitest";

/* WB-38 (deep check website, Dec 2, 2026): logo on light blue (header, footer, tab), Service Area card style, and the
   Excel / Google Sheets download switches. All off / today by default; each combination renders. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/app/fonts", () => ({ inter: { variable: "" }, poppins: { variable: "" } }));

import { existsSync, readFileSync } from "node:fs";
import { renderToStaticMarkup } from "react-dom/server";
import { saveSetting } from "@/lib/settings";
import { TAB_LOGO_SKY } from "@/lib/site-logo-look";
import { buildXlsx } from "@/lib/xlsx";

beforeAll(() => {
  process.env.PUBLIC_BASE_URL = "https://hupup.example";
});
const home = async () => renderToStaticMarkup(await (await import("@/app/page")).default());
const meta = async () => (await import("@/app/layout")).generateMetadata();
const skyLogos = (html: string) => (html.match(/data-logo-sky/g) ?? []).length;

describe("WB-38: logo previews and card style", () => {
  it("default: as today (no light-blue logo, today's tab icon, card style C)", async () => {
    const html = await home();
    expect(skyLogos(html)).toBe(0);
    expect(html).toContain('data-sa-option="C"');
    expect((await meta()).icons).toBeUndefined();
  });
  const combos: [boolean, boolean, boolean][] = [[true, false, false], [false, true, false], [false, false, true], [true, true, true]];
  for (const [header, footer, tab] of combos)
    it(`header ${header}, footer ${footer}, tab ${tab}`, async () => {
      await saveSetting("siteLogoSkyHeader" as never, header as never);
      await saveSetting("siteLogoSkyFooter" as never, footer as never);
      await saveSetting("siteLogoSkyTab" as never, tab as never);
      const html = await home();
      expect(skyLogos(html)).toBe(Number(header) + Number(footer));
      expect(html.match(/<h1/g)).toHaveLength(1);
      const icons = (await meta()).icons as { icon?: string } | undefined;
      expect(icons?.icon).toBe(tab ? TAB_LOGO_SKY.icon : undefined);
    });
  it("the tab icons exist", () => {
    expect(existsSync(`public${TAB_LOGO_SKY.icon}`)).toBe(true);
    expect(existsSync(`public${TAB_LOGO_SKY.apple}`)).toBe(true);
  });
  for (const style of ["A", "B", "today"] as const)
    it(`Service Area card style ${style}`, async () => {
      await saveSetting("siteAreaCardStyle" as never, style as never);
      const html = await home();
      expect(html).toContain(`data-sa-option="${style === "today" ? "C" : style}"`);
      expect(html).toContain("All in Orange County, NY."); // the words stay
    });
});

describe("WB-38: download switches", () => {
  it("Excel on All Orders and Google Sheets on Reports show only when on", () => {
    expect(readFileSync("src/app/admin/(app)/orders/page.tsx", "utf8")).toContain("{excelOn && <a");
    expect(readFileSync("src/app/admin/(app)/reports/page.tsx", "utf8")).toContain("{sheetsOn && (");
    expect(readFileSync("src/app/api/admin/orders.csv/route.ts", "utf8")).toContain('u.searchParams.get("format") === "xlsx"');
  });
  it("the Excel file opens (a real zip with the sheet)", () => {
    const x = buildXlsx([{ name: "Orders", header: ["Order", "Total"], rows: [["11001", "100.00"]] }]);
    expect(x.subarray(0, 2).toString()).toBe("PK");
    expect(x.toString("latin1")).toContain("xl/worksheets/sheet1.xml");
  });
});
