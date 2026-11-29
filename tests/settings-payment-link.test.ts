import { describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";

/* Board, Admin column item 1 (Abraham, Nov 29, 2026, 12:05 AM): Settings > Payment link: payShabbesNotice and
   payClosedNotice with Save, Undo last change, Reset to original, the {start}/{end} guard and this week's preview. */
const h = vi.hoisted(() => ({ redirects: [] as string[] }));
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/auth", async (orig) => ({ ...(await orig<typeof import("@/lib/auth")>()), requireOwner: async () => ({ userId: null, role: "owner", name: "Owner" }) }));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));
vi.mock("next/navigation", () => ({
  redirect: (u: string) => {
    h.redirects.push(decodeURIComponent(u));
    throw new Error("NEXT_REDIRECT");
  },
}));

import { getSettings, SETTING_DEFAULTS } from "@/lib/settings";
import { resetFieldAction, saveFieldAction, undoFieldAction } from "@/app/admin/(app)/owner-settings/field-actions";
import { paymentsClosed } from "@/lib/payments-closed";

const f = (o: Record<string, string>) => {
  const x = new FormData();
  for (const [k, v] of Object.entries({ back: "/admin/owner-settings/payment-link", ...o })) x.set(k, v);
  return x;
};
const act = async (fn: (x: FormData) => Promise<void>, o: Record<string, string>) => {
  await expect(fn(f(o))).rejects.toThrow("NEXT_REDIRECT");
  return h.redirects.at(-1)!;
};
const live = async (k: string) => String(((await getSettings()) as Record<string, unknown>)[k] ?? "");

describe("Settings > Payment link", () => {
  it("save, undo twice, reset; the Shabbes words keep {start} and {end}", async () => {
    expect(await act(saveFieldAction, { key: "payShabbesNotice", value: "Closed for Shabbes. Open again {start} to {end}." })).toMatch(/Saved/);
    expect(await live("payShabbesNotice")).toBe("Closed for Shabbes. Open again {start} to {end}.");
    await act(saveFieldAction, { key: "payShabbesNotice", value: "Shabbes: back at {start}, until {end}.\nA good Shabbes!" });
    expect(await act(saveFieldAction, { key: "payShabbesNotice", value: "Closed for Shabbes." })).toMatch(/Not saved: Keep \{start\} and \{end\}/);
    await act(undoFieldAction, { key: "payShabbesNotice" });
    expect(await live("payShabbesNotice")).toBe("Closed for Shabbes. Open again {start} to {end}.");
    await act(undoFieldAction, { key: "payShabbesNotice" });
    expect(await live("payShabbesNotice")).toBe(String(SETTING_DEFAULTS.payShabbesNotice));
    await act(saveFieldAction, { key: "payClosedNotice", value: "Payments are closed for Yom Tov." });
    await act(resetFieldAction, { key: "payClosedNotice" });
    expect(await live("payClosedNotice")).toBe(String(SETTING_DEFAULTS.payClosedNotice));
  });
  it("only settings that may be edited; the page is Owner only and shows this week's preview", async () => {
    expect(await act(saveFieldAction, { key: "calendarEnabled", value: "off" })).toMatch(/can't be changed here/);
    const page = readFileSync("src/app/admin/(app)/owner-settings/payment-link/page.tsx", "utf8");
    expect(page).toContain("await requireOwner();");
    expect(page).toContain("data-pay-preview");
    // the preview uses the page's own rule: Saturday noon is inside Shabbes, with the reopening times filled in
    const c = await paymentsClosed(new Date("2027-01-23T17:00:00Z"));
    expect(c?.reason).toBe("Shabbes");
    expect(c!.lines.join(" ")).toMatch(/Saturday night at \d{1,2}:\d{2} PM.*until \d{1,2}:\d{2} PM/);
  });
});
