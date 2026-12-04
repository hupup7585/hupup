import { describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";

/* Addendum 2 and 3 (Abraham, Dec 2, 2026, 10:49-10:50 PM ET): every selector in Admin shows all its choices with a
   plain-English label and a one-line note, the one on now and the default marked; each choice saves. Every choice
   setting, old and new. A choice that is locked on purpose (it waits for Abraham) is refused at publish with a reason. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/notify", () => ({ sendEmail: async () => ({ sent: true }), sendSms: async () => ({ sent: true }) }));

import { configDefs } from "@/lib/config-registry";
import { CHOICE_INFO, choiceInfo } from "@/lib/choice-info";
import { titleCase } from "@/lib/title-case";
import { saveDraft, publishDraft, ConfigError } from "@/lib/config-versions";
import { SETTING_DEFAULTS } from "@/lib/settings";

const choiceDefs = configDefs().filter((d) => d.type === "choice" && d.choices?.length);
// Locked on purpose until Abraham approves the words or the replacement lines (each refusal says why)
const LOCKED_CHOICES: Record<string, string[]> = { payLinkReopenRule: ["next_working_day"], takenOldSlots: ["retire"], voiceSwitchMode: ["achird_everywhere"], newExtReach: ["menu_key", "typed"] }; // P33: wait for approved main-menu words

describe("addendum 2: every choice shows with a label and a note", () => {
  it("finds the choice settings", () => expect(choiceDefs.length).toBeGreaterThan(20));

  it.each(choiceDefs.map((d) => [d.key, d]))("%s: every choice has a Title Case label and a note", (_k, d) => {
    for (const c of d.choices!) {
      const info = CHOICE_INFO[d.key]?.[c];
      expect(info, `${d.key} = ${c} has no label`).toBeTruthy();
      expect(info!.label).toBe(titleCase(info!.label));
      expect(info!.note.length, `${d.key} = ${c} has no note`).toBeGreaterThan(5);
    }
    expect(d.choices).toContain(String((SETTING_DEFAULTS as Record<string, unknown>)[d.key]));
  });

  it("no label is left for a choice that no longer exists", () => {
    for (const [k, m] of Object.entries(CHOICE_INFO)) {
      const d = choiceDefs.find((x) => x.key === k);
      expect(d, `${k} is not a choice setting`).toBeTruthy();
      for (const c of Object.keys(m)) expect(d!.choices, `${k} = ${c}`).toContain(c);
    }
  });

  it("the All Settings page lists every choice with On Now and Default marks", () => {
    const page = readFileSync("src/app/admin/(app)/config/page.tsx", "utf8");
    for (const s of ["data-config-bool", "data-config-choices", "data-config-choice", "data-choice-now", "data-choice-default", "choiceInfo(d.key, c)", 'type="radio"']) expect(page).toContain(s);
    expect(page).not.toMatch(/<select name="value"/);
    expect(choiceInfo("key7HoursSource", "recording").label).toBe("Customer Service Hours Recording");
  });
});

describe("addendum 2: each choice saves", () => {
  const editable = choiceDefs.filter((d) => d.mode === "edit");
  it.each(editable.map((d) => [d.key, d]))("%s: each choice saves as a draft and publishes (or is refused on purpose)", async (key, d) => {
    const dflt = String((SETTING_DEFAULTS as Record<string, unknown>)[key as string]);
    for (const c of d.choices!) {
      if (c === dflt) continue;
      const draft = await saveDraft(key as string, c, null, "addendum 2 test");
      const locked = LOCKED_CHOICES[key as string]?.includes(c);
      if (locked) {
        await expect(publishDraft(key as string, draft.id, null)).rejects.toBeInstanceOf(ConfigError);
        continue;
      }
      await publishDraft(key as string, draft.id, null);
      const back = await saveDraft(key as string, dflt, null, "addendum 2 test: back to the default");
      await publishDraft(key as string, back.id, null);
    }
  });
});
