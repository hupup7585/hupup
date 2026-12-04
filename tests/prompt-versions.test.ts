import { describe, expect, it, vi } from "vitest";

/* Every phone line editable in Admin (Abraham, Nov 13, 2026). In-memory database. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import { readFileSync } from "node:fs";
import { PROMPTS, RETIRED_PROMPTS, loadPromptOverrides, promptArea, promptAudio, promptText, type PromptDef, type PromptKey } from "@/lib/ivr/prompts";
import { approveDraft, discardDraft, liveText, restoreVersion, saveDraft, validateWording, versionsFor } from "@/lib/prompt-versions";
import { lineStatus } from "@/lib/prompt-status";
import { staffAnnouncement } from "@/lib/ivr/routing";
import { storeGoogleRecording } from "@/lib/prompt-recordings";

describe("every line is on the page", () => {
  it("every line has an extension area (new lines appear automatically) and a status", async () => {
    const o = await loadPromptOverrides();
    for (const [k, d] of Object.entries(PROMPTS) as [PromptKey, PromptDef][]) {
      expect(promptArea(d.group), k).not.toBe("Other");
      expect(["Live", "Waiting for approval", "Not active yet", "Not used"]).toContain(lineStatus(k, o).status);
    }
    expect(lineStatus("greeting", o).status).toBe("Live");
    expect(lineStatus("instr_balloons", o).status).toBe("Waiting for approval");
    expect(lineStatus("promo_ask", o).status).toBe("Not active yet");
    expect(lineStatus("spoken_readback", o).status).toBe("Not active yet"); // wording approved Nov 15; speech to text still waits for his OK
    expect(lineStatus("voicemail_thanks", o).status).toBe("Not used");
    expect(RETIRED_PROMPTS.size).toBe(86); // - item_taken (item taken menu v2 Screen 1, Abraham, Dec 3, 2026, 10:50 PM) // - addr_saved (PH-22 option "the approved address saved line" can play it, Dec 3, 2026) // - whole_hours (key 7 combined recording, new plan 3I, Dec 2, 2026) // + mutze_delivery_lead (the phone says saturday_mutze_notice, Abraham, Dec 1, 2026, 12:58 AM) // - second_laser (still played, Hotline Deep Check A item 60, Dec 2026) // + taken_size_down, taken_size_up (item taken key 1 wording, Abraham, Nov 30, 2026, 1:19 PM) // + catalog_main_star (catalog_back_to_menu, Nov 30, 2026, 12:29 AM ET) // + whole_ocean_200 (its prices change with the booking, decision 29, Nov 29, 2026) // + catalog_keypad_help, address_keypad_help (phone audit 13, Nov 27, 2026: no step plays them) // + item_taken (item_not_available, Nov 27, 2026) // - cart_cleared (cart key 4 plays it again, Abraham, Nov 26, 2026, 11:32 PM) // + whole_pay_approved_text, whole_pay_approved_optin (they held the removed Line 6, Nov 26, 2026) // + whole_hours (key 7 plays key7_cs_hours, Nov 26, 2026) // + laser_second_set, second_laser, laser_third_set, laser_packs (the key 9 laser offer, Nov 26, 2026) // + nearest_date (item taken offers, Nov 25, 2026, 8:08 PM) // + automated_only (Nov 25, 2026, item 1) // + instr_laser (three parts instead, Nov 25, 2026, 1:28 PM) // + ocean_balls, cart_add_balls (ocean balls v2, Nov 25, 2026, 14:08) // + phonepay_back (Nov 25, 2026, 12:27) // + phonepay_approved_join (replaced by pay_approved_optin, Nov 25, 2026, 12:22) // + address_outside_area (Batch 2, Nov 25, 2026) // + the owner charge amount lines (Nov 24, 2026) // + ask_directions, directions_saved, addr_price, addr_saved (Box 34 and Menu 2, Nov 25, 2026) // phone_heard is box 48 again; + addr_unit_skip (Nov 25, 2026) // + cart_expired (box 30, Nov 24, 2026) // + 17 lines no step plays (Hark audit 12 and 14, Nov 24, 2026)
  });
  it("the page reads the prompt list itself, and is Owner only", () => {
    const page = readFileSync("src/app/admin/(app)/phone/prompts/page.tsx", "utf8");
    expect(page).toContain("Object.entries(PROMPTS)");
    // M1 alternative (Dec 3, 2026): Owner only unless the Owner's switch lets a Secretary save drafts (off by default)
    expect(page).toContain("await promptsAccess()");
    expect(readFileSync("src/lib/prompt-drafters.ts", "utf8")).toContain('return { s: await requireOwner("/admin/phone/prompts"), draftOnly: false }');
    const actions = readFileSync("src/app/admin/(app)/phone/prompts/actions.ts", "utf8");
    for (const fn of actions.match(/export async function \w+/g)!) expect(actions.slice(actions.indexOf(fn)).slice(0, 400), fn).toMatch(fn.endsWith("savePromptAction") ? /promptsAccess\(\)/ : /requireOwner\("/);
  });
  it("the staff announcement and the texts and emails are lines too", () => {
    expect(staffAnnouncement("4", "Customer Service", null, { withNumber: PROMPTS.staff_whisper.text, noNumber: PROMPTS.staff_whisper_no_number.text })).toBe("Call from Hup Up Attractions, extension 3, Customer Service. Press 1 to accept, or press 2 to reject.");
    expect(staffAnnouncement("8", "Schools and Corporate Orders", null, { withNumber: "x", noNumber: "Call {name} now." })).toBe("Call Schools and Corporate Orders now.");
    for (const k of ["msg_catalog_text", "msg_catalog_email_subject", "msg_payment_link", "msg_receipt_body", "msg_payment_received"] as const) expect(PROMPTS[k].group).toBe("Texts and emails");
  });
});

describe("edit, approve, go back", () => {
  it("an edit is a draft; the live line keeps playing until it's approved", async () => {
    const before = await liveText("greeting");
    const d = await saveDraft("greeting", "Thank you for choosing Hup Up Attractions, have a great day.", 1);
    expect(d.status).toBe("draft");
    expect(await liveText("greeting")).toBe(before);
    expect(promptText(await loadPromptOverrides(), "greeting")).toBe(before);
    await approveDraft(d.id, 1);
    expect(await liveText("greeting")).toBe("Thank you for choosing Hup Up Attractions, have a great day.");
    const v = await versionsFor("greeting");
    expect(v.map((x) => x.status)).toEqual(["live", "replaced"]);
    expect(v[1].text).toBe(PROMPTS.greeting.text); // the original wording is kept
    expect(v[1].note).toBe("Original wording");
  });
  it("go back to an older version: it's live again, and the history keeps everything", async () => {
    const [, original] = await versionsFor("greeting");
    await restoreVersion(original.id, 1);
    expect(await liveText("greeting")).toBe(PROMPTS.greeting.text);
    expect((await versionsFor("greeting")).map((x) => x.status)).toEqual(["live", "replaced", "replaced"]);
  });
  it("a draft can be set aside (kept); changing parts must stay; spoken lines are one paragraph; texts can have new lines", async () => {
    const d = await saveDraft("catalog_offer", "For feedback, press 9.", 1);
    await discardDraft(d.id, 1);
    expect((await versionsFor("catalog_offer"))[0].status).toBe("discarded");
    expect(() => validateWording("catalog_final", "Your email is ready.")).toThrow("{email}");
    expect(() => validateWording("catalog_offer", "line one\nline two")).toThrow("one paragraph");
    // the main menu is one prompt of several lines (Abraham, Nov 16, 2026): new lines are kept
    expect(validateWording("main_menu", PROMPTS.main_menu.text)).toBe(PROMPTS.main_menu.text);
    expect(validateWording("msg_catalog_email_top", "Hi!\n\nHere it is:")).toBe("Hi!\n\nHere it is:");
  });
  it("approving a line waiting for approval (a Key 2 script) makes it play", async () => {
    const d = await saveDraft("instr_balloons", "Here is how to enjoy your jumping balloon safely. Keep shoes off.", 1);
    await approveDraft(d.id, 1);
    expect(lineStatus("instr_balloons", await loadPromptOverrides()).status).not.toBe("Waiting for approval");
  });
  it("the Google recording of the live wording plays; an edit falls back to the live voice until it's recorded again", async () => {
    const rec = await storeGoogleRecording("catalog_offer", "catalog_offer-google.mp3", PROMPTS.catalog_offer.text, Buffer.from("ID3x"), 1);
    expect(promptAudio(await loadPromptOverrides(), "catalog_offer")).toContain(`/prompt/${rec.id}?`);
    const d = await saveDraft("catalog_offer", "To hear this menu again, press star.", 1);
    await approveDraft(d.id, 1);
    expect(promptAudio(await loadPromptOverrides(), "catalog_offer")).toBeNull();
  });
});
