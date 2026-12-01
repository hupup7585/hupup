import { describe, expect, it, vi } from "vitest";

/* Settings plan, step 6 (Phone: Card blocks): the page shows the limit in force now (calls with card tries in 24 hours,
   tries per call, both Admin settings on Sola PhonePay) and links to where they are changed. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/auth", async (orig) => ({ ...(await orig<typeof import("@/lib/auth")>()), requireAdmin: async () => ({ userId: null, role: "owner" }) }));

import { renderToStaticMarkup } from "react-dom/server";
import { saveSetting, clearSettingsCache } from "@/lib/settings";
import CardBlocksPage from "@/app/admin/(app)/phone/card-blocks/page";

describe("Card blocks: the limit in force", () => {
  it("shows 5 calls and 3 tries at first, follows the settings, and links to Sola PhonePay", async () => {
    let html = renderToStaticMarkup(await CardBlocksPage());
    expect(html).toContain("blocked after <b>5</b> calls with card tries in 24 hours, with up to <b>6</b> card tries");
    expect(html).toContain('href="/admin/phone/phonepay"');
    await saveSetting("phonePayCallsPerDay", "4", null, "test");
    clearSettingsCache();
    html = renderToStaticMarkup(await CardBlocksPage());
    expect(html).toContain("blocked after <b>4</b> calls");
  });
});
