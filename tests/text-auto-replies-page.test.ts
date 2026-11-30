import { describe, expect, it, vi } from "vitest";

/* Settings > Automatic Replies (was Text auto-replies; Abraham, Nov 30, 2026, 12:34 / 12:38 AM and 12:47 PM ET): the page
   renders every text and email reply with its fields and plain explanations, its status (Live / Off / Waiting for Owner
   Approval), the built-in and locked replies, and the default windows; Owner only. The old address opens it. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/auth", async (orig) => ({ ...(await orig<typeof import("@/lib/auth")>()), requireOwner: async () => ({ userId: null, role: "owner", name: "Owner" }) }));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));
const went: string[] = [];
vi.mock("next/navigation", () => ({ redirect: (u: string) => void went.push(u), notFound: () => undefined }));

import { readFileSync } from "node:fs";
import { renderToStaticMarkup } from "react-dom/server";
import { saveAutoReply, setAutoReplyOn } from "@/lib/sms-auto-replies";

const base = { isCatalog: false, repeatAmount: null, repeatUnit: "days" as const, afterReplyId: null, afterAmount: 1, afterUnit: "hours" as const };

describe("Automatic Replies page", () => {
  it("shows text and email replies with their status, the add forms, the built-in and locked replies and the defaults", async () => {
    const a = await saveAutoReply(null, { ...base, keywords: "PRICES", reply: "Here is our price list.", enabled: true }, null, "Owner");
    await setAutoReplyOn(a.id!, true, null, "Owner");
    await saveAutoReply(null, { ...base, keywords: "BIG", reply: "The big castle.", enabled: false, repeatAmount: 2, repeatUnit: "hours", afterReplyId: a.id!, afterUnit: "days" }, null, "Owner");
    await saveAutoReply(null, { ...base, channel: "email", keywords: "PRICES", reply: "Our prices are attached.", emailSubject: "Our Prices", enabled: true, activeHours: "closed" }, null, "Owner");
    const { default: Page } = await import("@/app/admin/(app)/owner-settings/auto-replies/page");
    const html = renderToStaticMarkup(await Page({ searchParams: Promise.resolve({}) }));
    expect(html).toContain("<h1 class=\"text-2xl font-black sm:text-3xl\">Automatic Replies</h1>");
    expect(html).toContain('data-auto-reply="new-sms"');
    expect(html).toContain('data-auto-reply="new-email"');
    expect(html).toContain("Here is our price list.");
    expect(html).toContain('data-auto-reply-status="live"');
    expect(html).toContain('data-auto-reply-status="waiting"');
    expect(html).toContain("Waiting for Owner Approval");
    expect(html).toContain("Do Not Send Again to the Same Number For");
    expect(html).toContain("Do Not Send Again to the Same Address For");
    expect(html).toContain("Only Answer if the Customer Already Texted");
    expect(html).toContain("Words in the Subject");
    expect(html).toContain("Only while we are closed");
    expect(html).toContain('data-built-in="catalog-email"');
    expect(html).toContain("STOP, START, HELP");
    expect(html).toMatch(/<b>30 days<\/b>.*<b>7 days<\/b>/s);
    expect(html).toContain('role="radiogroup"'); // the shared On | Off switch
  });
  it("is on the Settings page; the old Text auto-replies address opens it", async () => {
    const { SETTINGS_TILES } = await import("@/lib/settings-tiles");
    expect(SETTINGS_TILES.flatMap((t) => t.links.map((l) => l[0]))).toContain("/admin/owner-settings/auto-replies");
    expect(readFileSync("src/app/admin/(app)/owner-settings/text-replies/page.tsx", "utf8")).toContain('redirect("/admin/owner-settings/auto-replies")');
  });
});
