import { describe, expect, it, vi } from "vitest";

/* Settings plan, step 2: the payment link page's words (Abraham's approved words, Nov 13 / 18, 2026) on Settings >
   Wording ("Payment link page"); unchanged until the Owner edits them; {minutes} guarded. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import { checkWords, clearWordsCache, loadWords, WORD_DEFS, WORD_KEY } from "@/lib/customer-words";
import { LINK_TEXT } from "@/lib/late-payment";
import { saveSetting } from "@/lib/settings";

describe("payment link page words", () => {
  it("start as the approved words", () => {
    expect(LINK_TEXT.expiredTitle).toBe("This payment link has expired");
    expect(LINK_TEXT.expiredBody(1)).toBe("Your item was back into stock so other customers could book. Tap below to check if it's still free for your date.");
    expect(LINK_TEXT.expiredBody(2)).toBe("Your items were back into stock so other customers could book. Tap below to check if they are still free for your date.");
    expect(LINK_TEXT.checkButton).toBe("Check availability again");
    expect(LINK_TEXT.heldAgain(10)).toBe("It's still available! We are holding it for you for the next 10 minutes.");
    expect(LINK_TEXT.gone(1)).toBe("This item is no longer available for your date.");
    expect(LINK_TEXT.gone(3)).toBe("These items are no longer available for your date.");
    expect(LINK_TEXT.goneCall).toBe("Please call us at (845) 777-7585, to choose another option or another day.");
    expect(LINK_TEXT.cardNote(25, 5)).toBe("This link holds your booking for 25 minutes. Once you start paying, you get 5 more minutes.");
    expect(WORD_DEFS.filter((d) => d.section === "paylink").length).toBe(13);
  });
  it("the Owner's words show on the page; {minutes} is guarded", async () => {
    await saveSetting(WORD_KEY("paylink.checkButton") as never, "See if it is still free" as never, null, "test");
    clearWordsCache();
    await loadWords();
    expect(LINK_TEXT.checkButton).toBe("See if it is still free");
    expect(checkWords("paylink.heldAgain", "We are holding it for you.")).toBeTruthy();
  });
});
