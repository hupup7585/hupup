import { afterEach, describe, expect, it, vi } from "vitest";

/* Long list B (Dec 3, 2026): the home page with the new plan pieces, for real: announcement (P1-10), closures and the
   after-hours line (P1-12, conflict CF-5: off by default), the organizations callout (P1-6). */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/app/fonts", () => ({ inter: { variable: "" }, poppins: { variable: "" } }));
vi.mock("next/headers", () => ({ headers: async () => new Headers(), cookies: async () => ({ get: () => undefined }) }));

import { renderToStaticMarkup } from "react-dom/server";
import { saveSetting } from "@/lib/settings";
import { todayISO } from "@/lib/dates";
import { addDaysISO } from "@/lib/jewish-calendar";

const env = { ...process.env };
afterEach(() => {
  process.env = { ...env };
});
const home = async () => renderToStaticMarkup(await (await import("@/app/page")).default());
const set = (k: string, v: unknown) => saveSetting(k as never, v as never);
const today = todayISO();

describe("home page new plan pieces", () => {
  it("defaults: none of them shows, one H1", async () => {
    const h = await home();
    for (const m of ["data-announcement", "data-org-callout", "data-hours-closure", "data-hours-after"]) expect(h, m).not.toContain(m);
    expect(h.match(/<h1\b/g)).toHaveLength(1);
  });
  it("on: today's announcement and closure show; a past one does not", async () => {
    Object.assign(process.env, { VERCEL_ENV: "preview" });
    await set("siteAnnouncementsOn", true);
    await set("siteAnnouncements", `${today} | ${addDaysISO(today, 3)} | Book early for Chanukah parties.\n${addDaysISO(today, -9)} | ${addDaysISO(today, -2)} | Old words.`);
    await set("siteClosuresOn", true);
    await set("siteClosures", `${today} | ${today} | Closed today for a family event.`);
    await set("siteAfterHoursLine", "After hours, leave a message and we call back.");
    const h = await home();
    expect(h).toContain("Book early for Chanukah parties.");
    expect(h).not.toContain("Old words.");
    expect(h).toContain("Closed today for a family event.");
    expect(h).toContain("data-hours-closure");
    expect(h).toContain("data-hours-after");
    expect(h.match(/<h1\b/g)).toHaveLength(1);
  });
  it("the organizations callout shows only with its form on", async () => {
    await set("siteOrgCalloutOn", true);
    expect(await home()).not.toContain("data-org-callout");
    Object.assign(process.env, { VERCEL_ENV: "preview" });
    await set("siteInquiryOrgFormOn", true);
    expect(await home()).toContain("data-org-callout");
  });
});
