import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";

/* Settings plan, "Not editable yet" (Hark for Abraham, Dec 1, 2026): the words on the Voicemail, Campaigns and
   Compliance pages are in Settings > Wording (staff screens only). Each starts as the exact words the page had before,
   so nothing changes until the Owner edits them; the numbers inside a line ({days}, {count}, {max}, {chars}) are
   filled in by themselves; the voicemail password limits and the promo limits stay fixed (never words). */
import { WORD_DEFS, WORD_SECTIONS, fill, checkWords } from "@/lib/customer-words";
import { NOT_EDITABLE_YET } from "@/lib/settings-not-editable";
import { PROMOS_PER_YEAR } from "@/lib/sms-consent-copy";

const text = (id: string) => WORD_DEFS.find((d) => d.id === id)?.text;

describe("Voicemail, Campaigns and Compliance words are editable", () => {
  it("three staff-only sections", () => {
    for (const k of ["compliance", "campaigns", "voicemail"]) expect(WORD_SECTIONS[k]?.staff, k).toBe(true);
    expect(WORD_DEFS.filter((d) => d.section === "compliance")).toHaveLength(13);
    expect(WORD_DEFS.filter((d) => d.section === "campaigns")).toHaveLength(11);
    expect(WORD_DEFS.filter((d) => d.section === "voicemail")).toHaveLength(15);
  });

  it("each starts as the words the page had before (filled in the same way)", () => {
    expect(text("compliance.title")).toBe("SMS Compliance");
    expect(fill(text("compliance.intro")!, { days: 30, interval: 90 })).toBe("Last 30 days. Review at least every 90 days: system checks, employee access, consent records, opt-outs, and promotional messages.");
    expect(fill(text("compliance.optOuts")!, { count: 4 })).toBe("Opt-Outs Processed (4)");
    expect(text("compliance.reportHelp")).toBe("Report any suspected SMS compliance problem or unauthorized access to customer information right away. The owner is notified immediately.");
    expect(fill(text("campaigns.intro")!, { max: PROMOS_PER_YEAR })).toBe(`Seasonal promo texts. Only customers who signed up for promos get them, at most ${PROMOS_PER_YEAR} a year each. Texts go out between 8 AM and 9 PM in the customer’s time.`);
    expect(text("campaigns.emptyStaff")).toBe("No campaigns yet. The Owner writes and approves campaigns; approved ones show here for you to send.");
    expect(fill(text("campaigns.writeHelp")!, { chars: "1,600" })).toMatch(/^Write only the offer\. The required start and ending are added for you, up to 1,600 characters in all\./);
    expect(text("voicemail.intro")).toBe("Messages left on the hotline, from every box (Main and each extension).");
    expect(fill(text("voicemail.newCount")!, { count: 3 })).toBe("3 new.");
    expect(text("voicemail.save")).toBe("Save Voicemail Settings");
  });

  it("a line that fills in a number must keep it (the Owner can't drop {count})", () => {
    expect(checkWords("compliance.optOuts", "Opt-outs")).toMatch(/Keep \{count\}/);
    expect(checkWords("voicemail.title", "Messages")).toBeNull();
  });

  it("the pages read the words; the voicemail-by-phone steps and the limits stay as they are", () => {
    const c = readFileSync("src/app/admin/(app)/compliance/page.tsx", "utf8");
    const k = readFileSync("src/app/admin/(app)/campaigns/page.tsx", "utf8");
    const v = readFileSync("src/app/admin/(app)/voicemail/page.tsx", "utf8");
    for (const [src, section] of [[c, "compliance"], [k, "campaigns"], [v, "voicemail"]] as const) {
      expect(src).toContain("await loadWords();");
      for (const d of WORD_DEFS.filter((x) => x.section === section)) expect(src, d.id).toContain(`"${d.id}"`);
    }
    expect(v).toContain("{vmRules.tries} wrong tries lock the box for {vmRules.lockMinutes} minutes"); // the numbers from Admin (Phone Line 9A item 10)
    expect(k).toContain("{ max: PROMOS_PER_YEAR }"); // the limit is the code's, never a word
  });

  it("they are off the Not Editable Yet list", () => {
    expect(NOT_EDITABLE_YET.some((n) => /voicemail|campaigns|compliance/i.test(n.area))).toBe(false);
  });
});
