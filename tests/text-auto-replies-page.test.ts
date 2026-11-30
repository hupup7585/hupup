import { describe, expect, it, vi } from "vitest";

/* Settings > Text auto-replies (Abraham, Nov 30, 2026, 12:34 / 12:38 AM ET): the page renders every reply with its
   fields and plain explanations, the fixed carrier words, and the default windows; Owner only. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/auth", async (orig) => ({ ...(await orig<typeof import("@/lib/auth")>()), requireOwner: async () => ({ userId: null, role: "owner", name: "Owner" }) }));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));

import { renderToStaticMarkup } from "react-dom/server";
import { saveAutoReply } from "@/lib/sms-auto-replies";

describe("Text auto-replies page", () => {
  it("shows each reply (keywords, words, On | Off, repeat window, previous word), the add form, the fixed words and the defaults", async () => {
    const a = await saveAutoReply(null, { keywords: "PRICES", reply: "Here is our price list.", enabled: true, isCatalog: false, repeatAmount: null, repeatUnit: "days", afterReplyId: null, afterAmount: 1, afterUnit: "hours" }, null, "Owner");
    await saveAutoReply(null, { keywords: "BIG", reply: "The big castle.", enabled: false, isCatalog: false, repeatAmount: 2, repeatUnit: "hours", afterReplyId: a.id!, afterAmount: 1, afterUnit: "days" }, null, "Owner");
    const { default: Page } = await import("@/app/admin/(app)/owner-settings/text-replies/page");
    const html = renderToStaticMarkup(await Page({ searchParams: Promise.resolve({}) }));
    expect(html).toContain("Text auto-replies");
    expect(html).toContain('data-auto-reply="1"');
    expect(html).toContain('data-auto-reply="new"');
    expect(html).toContain("Here is our price list.");
    expect(html).toContain("Do not send again to the same number for:");
    expect(html).toContain("Only answer if the customer already texted:");
    expect(html).toContain("No previous word needed");
    expect(html).toContain("STOP, HELP, START, UNSTOP, JOIN");
    expect(html).toMatch(/<b>30 days<\/b>.*<b>7 days<\/b>/s);
    expect(html).toContain('role="radiogroup"'); // the shared On | Off switch
  });
  it("is on the Settings page under Texts and emails", async () => {
    const { SETTINGS_TILES } = await import("@/lib/settings-tiles");
    expect(SETTINGS_TILES.flatMap((t) => t.links.map((l) => l[0]))).toContain("/admin/owner-settings/text-replies");
  });
});
