import { describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";

/* Q60 (Abraham, Dec 1, 2026, 10:32 PM ET): the JOIN invite text, exact approved wording, editable in Admin. */
const nav = vi.hoisted(() => ({ to: "" }));
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));
vi.mock("next/navigation", () => ({ redirect: (u: string) => { nav.to = decodeURIComponent(u); throw new Error("REDIRECT"); } }));
vi.mock("@/lib/auth", async (orig) => ({ ...(await orig<typeof import("@/lib/auth")>()), requireOwner: async () => ({ userId: null, role: "owner", name: "Owner" }) }));

import { JOIN_INVITE_APPROVED, joinInviteTemplate } from "@/lib/join-invite";
import { SETTING_DEFAULTS } from "@/lib/settings";

const APPROVED = "Hup Up Attractions: You will receive text notifications and updates about your order. To also receive our special offers and new rentals, reply JOIN.";
const save = async (text: string) => {
  const { saveJoinInviteAction } = await import("@/app/admin/(app)/campaigns/actions");
  const fd = new FormData();
  fd.set("joinInviteText", text);
  await expect(saveJoinInviteAction(fd)).rejects.toThrow("REDIRECT");
  return nav.to;
};

describe("the JOIN invite text", () => {
  it("starts as the exact approved wording", async () => {
    expect(JOIN_INVITE_APPROVED).toBe(APPROVED);
    expect(SETTING_DEFAULTS.joinInviteText).toBe(APPROVED);
    expect(await joinInviteTemplate()).toBe(APPROVED);
  });
  it("the Owner can change it in Admin > Campaigns, and change it back", async () => {
    expect(await save("Hup Up Attractions: Test invite, reply JOIN.")).toContain("JOIN invite text saved.");
    expect(await joinInviteTemplate()).toBe("Hup Up Attractions: Test invite, reply JOIN.");
    await save(APPROVED);
    expect(await joinInviteTemplate()).toBe(APPROVED);
  });
  it("must keep the business name and JOIN", async () => {
    expect(await save("Reply JOIN for offers")).toContain('must start with "Hup Up Attractions"');
    expect(await save("Hup Up Attractions: offers")).toContain("ask to reply JOIN");
    expect(await joinInviteTemplate()).toBe(APPROVED);
  });
  it("the box is on the Campaigns page", () => {
    expect(readFileSync("src/app/admin/(app)/campaigns/page.tsx", "utf8")).toContain('name="joinInviteText"');
  });
});
