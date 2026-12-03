import { readFileSync } from "node:fs";
import { beforeAll, describe, expect, it, vi } from "vitest";

/*
 * Website plan item 69 (Abraham, Dec 2, 2026): the legal pages (Privacy, Terms, SMS Terms) editable in Admin with
 * versions (the settings history) and an effective date; empty = today's text exactly (R5). Terms on the live site:
 * an Owner switch, off by default; the pay page, New booking and the phone keep today's Terms setting until those
 * sections connect it ("Needs Claude to connect", said in Admin).
 */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("next/navigation", () => ({ notFound: () => { throw new Error("NOT_FOUND"); }, redirect: () => undefined }));

import { isValidElement, type ReactNode } from "react";
import { saveSetting } from "@/lib/settings";
import { checkLegalDate, checkLegalText, legalBlocks, publishedTermsText, termsLiveNow } from "@/lib/legal-pages";
import { specFor } from "@/lib/config-registry";
import { configExplanation } from "@/lib/config-explanations";
import { TERMS_TEXT, TERMS_VERSION } from "@/lib/terms-content";

/** Every string under an element, and each element's props (to read LegalPage's title and date). */
function text(n: ReactNode): string {
  if (n == null || typeof n === "boolean") return "";
  if (typeof n === "string" || typeof n === "number") return String(n);
  if (Array.isArray(n)) return n.map(text).join(" ");
  if (isValidElement(n)) {
    const p = n.props as { children?: ReactNode; blocks?: { heading?: string; paragraph?: string }[]; updated?: string };
    return [p.updated ?? "", ...(p.blocks ?? []).map((b) => b.heading ?? b.paragraph ?? ""), text(p.children)].join(" ");
  }
  return "";
}

beforeAll(() => {
  process.env.PUBLIC_BASE_URL = "https://hupup.example";
});

describe("the text format", () => {
  it("## starts a heading, a blank line a paragraph; empty = today's page", () => {
    expect(legalBlocks("## Who We Are\nHup Up Attractions rents party equipment.\n\nWe deliver by phone booking.")).toEqual([
      { heading: "Who We Are" },
      { paragraph: "Hup Up Attractions rents party equipment." },
      { paragraph: "We deliver by phone booking." },
    ]);
    expect(legalBlocks("")).toBeNull();
    expect(checkLegalText("")).toBeNull();
    expect(checkLegalText("<script>x</script>")).toMatch(/Plain words only/);
    expect(checkLegalDate("December 2, 2026")).toBeNull();
    expect(checkLegalDate("12/2/2026")).toMatch(/December 2, 2026/);
  });
});

describe("the pages", () => {
  it("nothing published: today's Privacy page and date (R5)", async () => {
    const el = await (await import("@/app/privacy/page")).default();
    expect(text(el)).toContain("November 2026");
    expect(text(el)).toContain("respects your privacy");
  });

  it("a published text and date replace the page; SMS Terms too", async () => {
    await saveSetting("legalPrivacyText" as never, "## Our Promise\nWe never sell your information. Text sign-up data and consent will not be shared with any third parties." as never);
    await saveSetting("legalPrivacyDate" as never, "December 2, 2026" as never);
    const el = await (await import("@/app/privacy/page")).default();
    expect(text(el)).toContain("We never sell your information.");
    expect(text(el)).toContain("December 2, 2026");
    expect(text(el)).not.toContain("respects your privacy");
    await saveSetting("legalSmsTermsText" as never, "## Texts\nMessage frequency varies. Message and data rates may apply. Reply HELP for help. Reply STOP to stop." as never);
    expect(text(await (await import("@/app/sms-terms/page")).default())).toContain("Reply STOP to stop.");
  });

  it("Terms: off by default on the live site; the Owner's switch turns the page on (website part)", async () => {
    const env = { ...process.env };
    process.env.VERCEL_ENV = "production";
    try {
      expect(await termsLiveNow()).toBe(false);
      await expect((await import("@/app/terms/page")).default()).rejects.toThrow("NOT_FOUND");
      await saveSetting("termsLiveOn" as never, true as never);
      expect(await termsLiveNow()).toBe(true);
      await saveSetting("legalTermsText" as never, "## Acceptance\nBooking means you accept these Terms." as never);
      expect(text(await (await import("@/app/terms/page")).default())).toContain("Booking means you accept these Terms.");
    } finally {
      process.env = env;
    }
  });

  it("for the other sections: the published Terms text and its own version (today's when none)", async () => {
    const t = await publishedTermsText();
    expect(t.text).toBe("## Acceptance\nBooking means you accept these Terms.");
    expect(t.version).toMatch(/^terms-owner-[0-9a-f]{12}$/);
    await saveSetting("legalTermsText" as never, "" as never);
    expect(await publishedTermsText()).toEqual({ text: TERMS_TEXT, version: TERMS_VERSION });
  });
});

describe("Admin", () => {
  it("each page's text and date are customer words in Website: legal pages; the Terms switch says what still needs connecting", () => {
    for (const k of ["legalPrivacyText", "legalTermsText", "legalSmsTermsText", "legalPrivacyDate", "legalTermsDate", "legalSmsTermsDate"]) {
      expect(specFor(k), k).toMatchObject({ mode: "edit", wording: true, group: "Website: legal pages" });
    }
    expect(specFor("termsLiveOn")).toMatchObject({ mode: "edit", type: "bool", group: "Website: legal pages" });
    expect(configExplanation("termsLiveOn")!.what).toMatch(/Needs Claude to connect for the pay page's Terms box, New booking and the phone/);
    expect(configExplanation("legalSmsTermsText")!.what).toMatch(/texting approval/);
    expect(readFileSync("src/app/sitemap.ts", "utf8")).toContain("termsLiveNow()");
  });
});
