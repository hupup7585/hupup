import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

/*
 * Website Title Case rule (Abraham, Nov 29, 2026, 4:21 PM ET) and the error page line (4:22 PM ET, approved word for
 * word). Headings, titles, buttons, links, menus, field labels and badges on the public website, the pay page and /paid
 * are in Title Case; full sentences stay in sentence case; only capitals change, never the words.
 */
vi.mock("@/app/fonts", () => ({ inter: { variable: "font-inter" }, poppins: { variable: "font-poppins" } }));
vi.mock("@/lib/db", () => ({ db: new Proxy({}, { get: () => { throw new Error("database is down"); } }), schema: {} }));

import { titleCase } from "@/lib/title-case";
import { ERROR_PAGE_BUTTON, ERROR_PAGE_HEADING, ERROR_PAGE_TEXT } from "@/lib/error-page-copy";
import ErrorPage from "@/app/error";
import GlobalError from "@/app/global-error";
import NotFound from "@/app/not-found";

const visible = (html: string) => html.replace(/<\/(h1|p|div|section|li|nav|header)>/g, " ").replace(/<[^>]+>/g, "").replace(/&#x27;/g, "'").replace(/&amp;/g, "&").replace(/\s+/g, " ");

describe("titleCase (Abraham's rule)", () => {
  it("his examples", () => {
    expect(titleCase("We apologize, this page is temporarily unavailable.")).toBe("We Apologize, This Page Is Temporarily Unavailable.");
    expect(titleCase("Back to homepage")).toBe("Back to Homepage");
    expect(titleCase("Book now")).toBe("Book Now");
    expect(titleCase("Check availability again")).toBe("Check Availability Again");
    expect(titleCase("Our rentals")).toBe("Our Rentals");
  });
  it("short words stay lowercase except first or last; brand names, capitals and numbers kept", () => {
    expect(titleCase("the price of a rental to book")).toBe("The Price of a Rental to Book");
    expect(titleCase("sign up")).toBe("Sign Up");
    expect(titleCase("Thank you for booking with Hup Up Attractions!")).toBe("Thank You for Booking with Hup Up Attractions!");
    expect(titleCase("Kiryas Joel, plus nearby Orange County, NY towns")).toBe("Kiryas Joel, Plus Nearby Orange County, NY Towns");
    expect(titleCase("CALL TO BOOK")).toBe("Call to Book"); // capitals guide (Nov 30, 2026): no ALL CAPS
    expect(titleCase("Print or save as PDF")).toBe("Print or Save as PDF");
    expect(titleCase("First name (optional)")).toBe("First Name (Optional)");
    expect(titleCase("Review and pay for order #1093")).toBe("Review and Pay for Order #1093");
  });
  it("only capitals change, never the words", () => {
    for (const s of ["Book by phone 24 hours.", "Choose the texts you want (check one or both)", "Total due"]) expect(titleCase(s).toLowerCase()).toBe(s.toLowerCase());
  });
});

describe("error page (Abraham, 4:22 PM ET)", () => {
  const EXACT_LINE = "Please try again in a few minutes. For reservations or any questions, please call us at (845) 777-7585. Our friendly customer service representatives will assist you with all your needs.";
  it("the heading, his exact line with the tap-to-call number (yellow underline), and the button, on all three pages", async () => {
    expect(ERROR_PAGE_HEADING).toBe("We Apologize, This Page Is Temporarily Unavailable.");
    expect(ERROR_PAGE_BUTTON).toBe("Back to Homepage");
    expect(ERROR_PAGE_TEXT).toBe(`${ERROR_PAGE_HEADING} ${EXACT_LINE}`);
    const err = Object.assign(new Error("boom"), { digest: "1" });
    for (const html of [renderToStaticMarkup(createElement(ErrorPage as never, { error: err, reset: () => {} })), renderToStaticMarkup(createElement(GlobalError as never, { error: err, reset: () => {} })), renderToStaticMarkup(await NotFound())] /* not-found reads the website phone from Admin (item 68) */) {
      expect(visible(html)).toContain(`${ERROR_PAGE_HEADING} ${EXACT_LINE}`);
      expect(html).toMatch(/<a href="tel:\+18457777585"[^>]*decoration-hu-yellow[^>]*data-error-phone[^>]*>\(845\) 777-7585<\/a>/);
      expect(html).toContain(">Back to Homepage</a>");
      expect(visible(html)).not.toContain("For immediate assistance");
    }
  });
});

/** Every source file of the public pages: the website, the pay page, /paid, the error pages, invoice and unsubscribe. */
function files(dir: string): string[] {
  return readdirSync(dir).flatMap((f) => {
    const p = join(dir, f);
    return statSync(p).isDirectory() ? (/admin|api|mockups/.test(f) ? [] : files(p)) : /\.tsx$/.test(f) ? [p] : [];
  });
}
const PUBLIC = [...files("src/app").filter((f) => !f.includes("/admin") && !f.includes("/api/") && !f.includes("/mockups")), ...files("src/components/site"), "src/components/TextConsentBoxes.tsx"];

describe("Title Case on every public page (source check)", () => {
  it("headings, buttons, labels and legends written in the page are in Title Case (full sentences exempt)", () => {
    const bad: string[] = [];
    for (const f of PUBLIC) {
      // the old SMS Terms (version 1) is kept as a record and never shown while version 3 is on (SmsTermsV3.tsx is checked)
      if (f.endsWith("src/app/sms-terms/page.tsx")) continue;
      // capitals guide rule 7: the Terms headings are stored with every accepted Terms version (kept; decision list)
      if (f.endsWith("src/app/terms/page.tsx")) continue;
      const src = readFileSync(f, "utf8");
      for (const m of src.matchAll(/<(h[1-6]|button|legend|label|summary|th)\b[^>]*>\s*([^<{}]*[A-Za-z][^<{}]*?)\s*(?=<|\{)/g)) {
        const t = m[2].replace(/\s+/g, " ").trim();
        if (/=>|\(\)|[;=]/.test(t)) continue; // code, not words (e.g. an onClick inside a button)
        const sentence = t.split(" ").length > 7 || /[.?!:]$/.test(t) && t.split(" ").length > 4;
        if (!sentence && titleCase(t) !== t) bad.push(`${f}: <${m[1]}> "${t}"`);
      }
      for (const m of src.matchAll(/<span className="(?:block )?(?:text-lg )?font-bold">([^<{}]+)<\/span>/g)) {
        const t = m[1].trim();
        if (t.split(" ").length <= 7 && titleCase(t) !== t) bad.push(`${f}: label "${t}"`);
      }
      for (const m of src.matchAll(/title: "([^"]+)"/g)) if (titleCase(m[1]) !== m[1]) bad.push(`${f}: page title "${m[1]}"`);
    }
    expect(bad).toEqual([]);
  });
  it("labels shared with texts or emails, or editable in Admin, are Title Cased where the page shows them", () => {
    const pay = readFileSync("src/app/pay/[orderId]/page.tsx", "utf8");
    for (const s of ["titleCase(PAY_HEADING)", "titleCase(LINK_TEXT.expiredTitle)", "titleCase(LINK_TEXT.checkButton)", "titleCase(BREAKDOWN_LABELS.totalDue)", "titleCase(payWords.reviewTitle"]) expect(pay).toContain(s);
    // website plan item 66: the pay page's words are Admin website words, shown in Title Case
    expect(readFileSync("src/app/pay/[orderId]/PayForm.tsx", "utf8")).toContain("titleCase(pending ? words.pending : words.button)");
    expect(readFileSync("src/app/page.tsx", "utf8")).toContain("{titleCase(w.hoursNote)}");
  });
  it("the rule is in the website notes (CLAUDE.md)", () => {
    expect(readFileSync("CLAUDE.md", "utf8")).toContain("**Title Case (Abraham, Nov 29, 2026, 4:21 PM ET):**");
  });
});
