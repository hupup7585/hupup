import { describe, expect, it, vi } from "vitest";

/* Deep check 12:50 PM ET (Dec 3, 2026): Middletown is never shown on the website, also when an older saved town list
   still has it. The Service Area box and the footer (CF-3) both take the list from the site content. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import { townsShown } from "@/lib/decided-alternatives";
import { footerExtra } from "@/components/site/SiteFooter";

describe("a saved town list with Middletown", () => {
  it("townsShown: left out while the Owner switch is off, also inside an X and Y line; shown once when on", () => {
    expect(townsShown(["Monroe", "Middletown"], {})).toEqual(["Monroe"]);
    expect(townsShown(["Monroe and Middletown", "Chester"], {})).toEqual(["Monroe", "Chester"]);
    expect(townsShown(["Monroe"], { siteShowMiddletown: true })).toEqual(["Monroe", "Middletown"]);
    expect(townsShown(["Monroe", "Middletown"], { siteShowMiddletown: true })).toEqual(["Monroe", "Middletown"]);
  });
  it("never reaches the Service Area box or the footer", async () => {
    // saved without the Admin check, as an older save could have been (Admin refuses it today)
    const { saveSetting } = await import("@/lib/settings");
    await saveSetting("siteAreaTowns" as never, "Monroe\nMiddletown\nChester and Middletown" as never);
    const { getSiteContent } = await import("@/lib/site-content");
    const c = await getSiteContent();
    expect(c.serviceArea.also.join(" ")).not.toMatch(/middletown/i);
    // a saved list naming Middletown is not used at all: the starting towns show (site-words), and townsShown drops it too
    const { SERVICE_AREA } = await import("@/lib/site-copy");
    expect(c.serviceArea.also).toEqual(SERVICE_AREA.also);
    const extra = footerExtra({ ...c, footerHoursAreaOn: true });
    expect(extra!.towns.join(" ")).not.toMatch(/middletown/i);
    expect(extra!.towns).toContain("Chester");
  });
});
