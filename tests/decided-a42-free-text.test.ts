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
