import { describe, expect, it, vi } from "vitest";

/* Settings plan, step 4: New booking's labels, hints and buttons on Settings > Wording ("New booking words", staff only);
   the form (a client screen) gets them from its page; the defaults are the words it had. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { WORD_DEFS, WORD_SECTIONS, word } from "@/lib/customer-words";
import { POS_PAY_CHOICES } from "@/lib/pos-pay-choices";
import PosForm from "@/app/admin/(app)/pos/PosForm";

const props = { today: "2026-12-01", initialDate: "", initialProduct: null, categories: [], products: [], photos: {}, holdExplain: "", itemTypes: "", askTerms: true, offerThuSun: false, monthCalendar: false };

describe("New booking words", () => {
  it("26 words (17, plus the 9 smaller lines since Dec 1, 2026), staff only, starting as the form's own words (payment choices too)", () => {
    expect(WORD_SECTIONS.newbooking.staff).toBe(true);
    expect(WORD_DEFS.filter((d) => d.section === "newbooking")).toHaveLength(26);
    expect(word("newbooking.bookButton")).toBe("Book it");
    for (const [k, l] of POS_PAY_CHOICES) expect(word(`newbooking.pay_${k}`)).toBe(l);
  });

  it("the form shows the words it is given, and its own words without them", () => {
    const plain = renderToStaticMarkup(createElement(PosForm, props as never));
    expect(plain).toContain('placeholder="Full name *"');
    expect(plain).toContain(">Customer</h2>");
    const mine = renderToStaticMarkup(createElement(PosForm, { ...props, words: { name: "Customer name *", customerHeading: "Who is it for", pay_cash: "Cash now" } } as never));
    expect(mine).toContain('placeholder="Customer name *"');
    expect(mine).toContain(">Who is it for</h2>");
    expect(mine).toContain("Cash now");
    const page = readFileSync("src/app/admin/(app)/pos/page.tsx", "utf8");
    expect(page).toContain("words={Object.fromEntries(NEW_BOOKING_WORDS.map");
    expect(page).toContain("await loadWords()");
    expect(readFileSync("src/app/admin/(app)/pos/PosForm.tsx", "utf8")).not.toContain("customer-words");
  });
});
