import { vi } from "vitest";
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { PROMPTS } from "@/lib/ivr/prompts";
import { blockers } from "@/lib/system-status";
import { htmlToText } from "@/lib/inbox-format";

/* Abraham, Nov 18, 2026: Music, Inbox, Catalog, Lines. */
describe("approved lines", () => {
  it("box 148 (Nov 25, 2026): the approved Part A, played only from the paid step; nothing at checkout says 'You are all set'", () => {
    expect(PROMPTS.phonepay_approved.text).toBe("Thank you! Your payment was approved, and your booking is confirmed. Your order number is {number}.");
    const f = readFileSync("src/lib/ivr/flow.ts", "utf8");
    expect(f).not.toMatch(/"thanks_order"/);
    expect(f).not.toMatch(/ctx, "phonepay_paid"/);
    expect(f.match(/"phonepay_approved"/g)?.length).toBe(3); // Line 1, PH-30's error ending once paid (off by default), and P5 (Dec 3, 2026: Sola approved but our save failed)
  });
  it("star lines: 'To go back, press star.' wherever star goes back one menu", () => {
    expect(PROMPTS.back_to_menu.text).toBe("To go back, press star.");
    // Nov 19, 2026: the star line is one shared recording, played after each menu; no menu line holds it any more
    expect(PROMPTS.book_back.text).toBe("To go back, press star.");
    for (const p of Object.entries(PROMPTS)) if (p[0] !== "book_back" && p[0] !== "back_to_menu" && p[0] !== "box153" && p[0] !== "box34_menu" && p[0] !== "box34_setup_menu" && p[0] !== "box34_setup_added" /* box 34: approved with its own star line (Nov 21, 2026; the setup versions, Dec 1, 2026) */ && !p[0].startsWith("whole_") /* whole-menu recordings hold the star line on purpose (Nov 26, 2026) */) expect(p[1].text, p[0]).not.toContain("To go back, press star.");
    const all = Object.values(PROMPTS).map((p) => p.text).join("\n");
    expect(all).not.toContain("For the main menu, press star.");
    // Abraham, Nov 30, 2026, 12:29 AM ET: the catalog endings' own shared star line (and the whole catalog-emailed menu)
    expect(Object.entries(PROMPTS).filter(([k, d]) => d.text.includes("To go back to the main menu, press star.")).map(([k]) => k).sort()).toEqual(["catalog_back_to_menu", "whole_catalog_emailed"]);
  });
});

describe("Text CATALOG reply status follows texting", () => {
  it("active when texting is on", async () => {
    const env = { TWILIO_ACCOUNT_SID: "AC1", TWILIO_AUTH_TOKEN: "t", TWILIO_PHONE_NUMBER: "+18454157585", TWILIO_MESSAGING_SERVICE_SID: "MG1" };
    const row = (await blockers(env)).find((r) => r.key === "sms-catalog");
    expect(row?.active).toBe(true);
  });
});

describe("Inbox: HTML emails never show blank", () => {
  it("the text of an HTML email can always be shown", () => {
    expect(htmlToText("<html><head><style>p{color:red}</style></head><body><p>Hi&nbsp;there</p><div>Please send the <b>catalog</b>.</div></body></html>")).toBe("Hi there\nPlease send the catalog.");
    const page = readFileSync("src/app/admin/(app)/inbox/[id]/page.tsx", "utf8");
    expect(page).toContain("<EmailHtml");
    expect(page).not.toContain('sandbox=""');
  });
});
