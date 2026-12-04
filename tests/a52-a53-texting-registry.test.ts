import { describe, expect, it } from "vitest";

/* A52 / A53 (Complete Rental System checklist p.24): the texting registration (10DLC) status, with a live check behind
   a switch (Off), and the carrier fees and fines note. Owner only, on Campaigns. Admin words only. */
import { readFileSync } from "node:fs";
import { SETTING_DEFAULTS } from "@/lib/settings";
import { TEXTING_FEES_NOTES, loadRegistryStatus, statusWords, textingRegistryCheckOn } from "@/lib/texting-registry";

const client = (rows: Record<string, string>[] | Error) => ({
  messaging: { v1: { services: () => ({ usAppToPerson: { list: async () => { if (rows instanceof Error) throw rows; return rows; } } }) } },
});

describe("A52 / A53: texting registration", () => {
  it("the live check is Off to start", () => {
    expect(SETTING_DEFAULTS.textingRegistryCheckOn).toBe(false);
    expect(textingRegistryCheckOn(SETTING_DEFAULTS as never)).toBe(false);
  });

  it("reads the campaign status in plain words; no service, nothing registered and errors are said plainly", async () => {
    expect(await loadRegistryStatus(client([]), undefined)).toEqual({ state: "no_service" });
    expect(await loadRegistryStatus(client([]), "MG1")).toEqual({ state: "none_registered" });
    expect(await loadRegistryStatus(client(new Error("x")), "MG1")).toEqual({ state: "error" });
    expect(await loadRegistryStatus(null, "MG1")).toEqual({ state: "error" });
    expect(await loadRegistryStatus(client([{ campaignStatus: "VERIFIED", usAppToPersonUsecase: "MIXED", campaignId: "CX1" }]), "MG1")).toEqual({ state: "ok", campaigns: [{ status: "VERIFIED", useCase: "MIXED", id: "CX1" }] });
    expect(statusWords("VERIFIED")).toBe("Approved: texts can be sent.");
    expect(statusWords("pending")).toMatch(/Waiting for approval/);
    expect(statusWords("ODD")).toBe("Twilio says: ODD.");
  });

  it("A53: the fees and fines note covers carrier fees, fines and consent", () => {
    const all = TEXTING_FEES_NOTES.join(" ");
    expect(all).toMatch(/carrier/i);
    expect(all).toMatch(/fine/i);
    expect(all).toMatch(/consent/i);
  });

  it("on Campaigns, for the Owner only", () => {
    const page = readFileSync("src/app/admin/(app)/campaigns/page.tsx", "utf8");
    expect(page).toContain("{owner && <TextingRegistryCard />}");
    const card = readFileSync("src/app/admin/(app)/campaigns/TextingRegistryCard.tsx", "utf8");
    expect(card).toContain("textingRegistryCheckOn(st) ?");
    expect(card).toContain("data-texting-fees");
  });
});
