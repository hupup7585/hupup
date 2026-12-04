import { describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";

/* Decided item A42: template texts only by default; a driver's own message is sent only after the Owner's OK (Off). */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import { SETTING_DEFAULTS } from "@/lib/settings";
import { checkFreeText, closeFreeText, deliveryFreeTextOn, requestFreeText, waitingFreeTexts } from "@/lib/delivery-free-text";

describe("A42: drivers' own messages", () => {
  it("Off by default (template texts only, the decision)", () => {
    expect((SETTING_DEFAULTS as unknown as Record<string, unknown>).deliveryFreeTextOn).toBe(false);
    expect(deliveryFreeTextOn(SETTING_DEFAULTS as unknown as Record<string, unknown>)).toBe(false);
    expect(checkFreeText("  ")).toBe("Write the message first.");
    expect(checkFreeText("x".repeat(321))).toBe("At most 320 characters.");
    expect(checkFreeText("<b>hi</b>")).toBe("Without < or >.");
    expect(checkFreeText("Running 10 minutes late")).toBeNull();
  });
  it("a request waits until the Owner approves or declines it", async () => {
    const a = await requestFreeText(11001, " Running 10 minutes late ", { userId: 5, name: "Driver One" });
    const b = await requestFreeText(11002, "At the door", { userId: 5, name: "Driver One" });
    expect((await waitingFreeTexts()).map((r) => [r.id, r.orderId, r.text, r.by])).toEqual([[b, 11002, "At the door", "Driver One"], [a, 11001, "Running 10 minutes late", "Driver One"]].sort((x, y) => Number(y[0]) - Number(x[0])));
    await closeFreeText(a, true, 1);
    await closeFreeText(b, false, 1);
    expect(await waitingFreeTexts()).toEqual([]);
  });
  it("the driver's action only asks; only the Owner's action sends, with the stored words", () => {
    const act = readFileSync("src/app/admin/deliveries/actions.ts", "utf8");
    const req = act.slice(act.indexOf("export async function requestFreeTextAction"), act.indexOf("export async function decideFreeTextAction"));
    expect(req).not.toContain("sendOrderText");
    expect(req).toContain("if (staff.role === \"delivery\" && (!isCurrentStop(full.order) || !hasAnyStop(full.order, staff.userId)))");
    const dec = act.slice(act.indexOf("export async function decideFreeTextAction"));
    expect(dec).toContain('const staff = await requireStaff(["owner"]);');
    expect(dec).toContain("body: req.text,");
    expect(readFileSync("src/app/admin/deliveries/page.tsx", "utf8")).toContain('{staff.role === "owner" && freeWaiting.length > 0 && (');
  });
});

describe("A42: one decision per request (two Approve taps never send twice)", () => {
  it("the first claim wins; a second is refused; a closed request cannot be claimed; a released claim can be taken again", async () => {
    const { claimFreeText } = await import("@/lib/delivery-free-text");
    const { releaseClaim } = await import("@/lib/action-claims");
    const id = await requestFreeText(11003, "Five minutes away", { userId: 5, name: "Driver One" });
    const first = await claimFreeText(id);
    expect(first).toBeTypeOf("number");
    expect(await claimFreeText(id)).toBeNull();
    await releaseClaim(first!);
    const again = await claimFreeText(id);
    expect(again).toBeTypeOf("number");
    await closeFreeText(id, true, 1);
    await releaseClaim(again!);
    expect(await claimFreeText(id)).toBeNull();
  });
  it("the Owner's action claims before sending and frees the claim when nothing went out", () => {
    const act = readFileSync("src/app/admin/deliveries/actions.ts", "utf8");
    const dec = act.slice(act.indexOf("export async function decideFreeTextAction"));
    expect(dec).toContain("const claim = await ft.claimFreeText(id);");
    expect(dec.indexOf("const claim = await ft.claimFreeText(id);")).toBeLessThan(dec.indexOf("body: req.text,"));
    expect(dec).toContain("releaseClaim(claim)");
  });
});
