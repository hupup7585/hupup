import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { MENU_COMBOS, lineSetFingerprint } from "@/lib/ivr/prompts";
import { comboLines, combinedReadiness } from "@/lib/combined-ready";

describe("new plan 3C item 8: which combined recordings can be made now (read-only, built around Abraham's y)", () => {
  it("lists every combined slot; pauses are skipped and star is the shared go-back line", () => {
    expect(combinedReadiness({}).length).toBe(Object.keys(MENU_COMBOS).length);
    expect(comboLines("book_r2")).toEqual(["book_r2", "cart_key", "book_back"]);
    expect(comboLines("catalog_emailed")).not.toContain("pause");
  });

  it("missing until every line has a recording, then ready; nothing is in use without a chosen combined recording", () => {
    const none = combinedReadiness({}).find((r) => r.id === "cart_key")!;
    expect(none.status).toBe("missing");
    expect(none.missing).toEqual(["cart_key", "book_back"]);
    const rec = { cart_key: { text: null, audioUrl: null, recordingId: 1 }, book_back: { text: null, audioUrl: null, recordingId: 2 } };
    expect(combinedReadiness(rec as never).find((r) => r.id === "cart_key")!.status).toBe("ready");
  });

  it("a chosen combined recording is in use while it matches, out of date when a line changed", () => {
    const base = { cart_key: { text: null, audioUrl: null, recordingId: 1 }, book_back: { text: null, audioUrl: null, recordingId: 2 } };
    const lineSet = lineSetFingerprint("cart_key", base as never);
    const inUse = { ...base, whole_cart_key: { text: null, audioUrl: null, recordingId: 9, lineSet } };
    expect(combinedReadiness(inUse as never).find((r) => r.id === "cart_key")!.status).toBe("in-use");
    const changed = { ...inUse, cart_key: { text: null, audioUrl: null, recordingId: 3 } };
    expect(combinedReadiness(changed as never).find((r) => r.id === "cart_key")!.status).toBe("out-of-date");
  });

  it("the page is Owner only, read-only, linked from Phone screens and allowed in permissions", () => {
    const page = readFileSync("src/app/admin/(app)/phone/screens/combined/page.tsx", "utf8");
    expect(page).toContain("await requireOwner()");
    expect(page).not.toMatch(/"use server"|action=\{/);
    expect(readFileSync("src/app/admin/(app)/phone/screens/page.tsx", "utf8")).toContain("data-combined-link");
    expect(readFileSync("src/lib/permissions.ts", "utf8")).toContain('"/admin/phone/screens/combined"');
  });
});
