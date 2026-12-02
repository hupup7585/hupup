import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

/*
 * Website plan item 68 (Abraham, Dec 2, 2026): the business details the website shows (phone, email, address) are Admin
 * website words (draft, Owner approval, history, undo), today's values as the start; the address is empty (not shown).
 * The website only: the phone line, texts, emails and invoices keep their own numbers and addresses.
 */
import { SITE_WORD_DEFAULTS, checkSiteWords, siteWordsFrom } from "@/lib/site-words";
import { specFor } from "@/lib/config-registry";

describe("business details on the website", () => {
  it("start as today's: (845) 777-7585, info@hupupattractions.com, no address", () => {
    expect(siteWordsFrom({}).business).toEqual({ phone: "(845) 777-7585", phoneE164: "+18457777585", email: "info@hupupattractions.com", address: "", addressLabel: "Address" });
    expect(SITE_WORD_DEFAULTS.siteBusinessAddress).toBe("");
  });
  it("checked: a phone like (845) 777-7585, a real email; the address may stay empty", () => {
    expect(checkSiteWords("siteBusinessPhone", "845-777-7585")).toMatch(/like \(845\) 777-7585/);
    expect(checkSiteWords("siteBusinessPhone", "(845) 555-0123")).toBeNull();
    expect(checkSiteWords("siteBusinessEmail", "info at hup")).toMatch(/email address/);
    expect(checkSiteWords("siteBusinessAddress", "")).toBeNull();
    expect(checkSiteWords("siteBusinessAddress", "1 Main St, Middletown")).toMatch(/Middletown/);
  });
  it("a published phone changes the website's number and its call links", () => {
    const b = siteWordsFrom({ siteBusinessPhone: "(845) 555-0123", siteBusinessAddress: "51 Forest Rd, Monroe, NY 10950" }).business;
    expect(b.phoneE164).toBe("+18455550123");
    expect(b.address).toBe("51 Forest Rd, Monroe, NY 10950");
    expect(readFileSync("src/lib/site-content.ts", "utf8")).toContain("return { email: b.email, phoneDisplay: b.phone, phoneE164: b.phoneE164 };");
  });
  it("Contact Us shows the address only when one is set; Google's business details carry it", () => {
    const page = readFileSync("src/app/page.tsx", "utf8");
    expect(page).toContain("{w.business.address && (");
    expect(page).toContain("...(c.words.business.address ? { streetAddress: c.words.business.address } : {})");
  });
  it("customer words in Admin, group Website: business details", () => {
    for (const k of ["siteBusinessPhone", "siteBusinessEmail", "siteBusinessAddress"]) expect(specFor(k), k).toMatchObject({ mode: "edit", wording: true, group: "Website: business details" });
  });
});
