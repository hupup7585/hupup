import { describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";

/* Item 73 (new plan, Abraham, Dec 2, 2026): the pronunciation list (Phone > Pronunciation). To start it is today's two
   words, said exactly as the phone says them now (R5). */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));
vi.mock("@/lib/auth", async (orig) => ({ ...(await orig<typeof import("@/lib/auth")>()), requireOwner: async () => ({ userId: null, role: "owner", name: "Owner", phone: "" }) }));

import { getSettings } from "@/lib/settings";
import { applyPronunciation, pronunciationList } from "@/lib/pronunciation";
import { spokenSpelling } from "@/lib/ivr/flow";
import { savePronunciationsAction, undoPronunciationsAction } from "@/app/admin/(app)/phone/pronunciation/actions";

const st = async () => (await getSettings()) as unknown as Record<string, unknown>;

describe("Item 73: pronunciation list", () => {
  it("to start says the words exactly as the phone does today", async () => {
    const list = pronunciationList(await st());
    for (const t of ["Open on Chanukah and Chol Hamoed.", "Chanukah, Chol Hamoed", "No holiday here."]) expect(applyPronunciation(t, list)).toBe(spokenSpelling(t));
  });

  it("matches whole words only, longest first, and skips words turned off", () => {
    const list = [
      { written: "KJ", spoken: "Kiryas Joel", on: true },
      { written: "Hup", spoken: "Hupp", on: false },
    ];
    expect(applyPronunciation("KJ and KJX, Hup Up", list)).toBe("Kiryas Joel and KJX, Hup Up");
  });

  it("is saved by the Owner with checks, logged, and undone", async () => {
    expect((await savePronunciationsAction([{ written: "KJ", spoken: "", on: true }])).ok).toBe(false);
    expect((await savePronunciationsAction([{ written: "KJ", spoken: "a", on: true }, { written: "kj", spoken: "b", on: true }])).ok).toBe(false);
    expect((await savePronunciationsAction(pronunciationList(await st()))).message).toBe("No changes.");
    expect((await savePronunciationsAction([...pronunciationList(await st()), { written: "KJ", spoken: "Kiryas Joel", on: true }])).ok).toBe(true);
    expect(pronunciationList(await st())).toHaveLength(3);
    expect((await undoPronunciationsAction()).ok).toBe(true);
    expect(pronunciationList(await st())).toHaveLength(2);
  });

  it("the page has Undo and the Needs Claude to Connect marker", () => {
    const f = readFileSync("src/app/admin/(app)/phone/pronunciation/PronunciationForm.tsx", "utf8") + readFileSync("src/app/admin/(app)/phone/pronunciation/page.tsx", "utf8");
    expect(f).toContain("Undo the Last Change");
    expect(f).toContain("Needs Claude to Connect");
  });
});

describe("Item 73: applying the list safely", () => {
  it("ignores capitals, changes each word once, and uses the spoken text exactly", async () => {
    const { applyPronunciation } = await import("@/lib/pronunciation");
    const list = [
      { written: "Chol Hamoed", spoken: "Hola moed", on: true },
      { written: "moed", spoken: "MO-ed", on: true },
      { written: "Chanukah", spoken: "Hanukkah $& $1", on: true },
      { written: "off", spoken: "never", on: false },
    ];
    expect(applyPronunciation("open chol hamoed and CHANUKAH, not off", list)).toBe("open Hola moed and Hanukkah $& $1, not off");
    expect(applyPronunciation("moed alone", list)).toBe("MO-ed alone");
    expect(applyPronunciation("Chanukahs", list)).toBe("Chanukahs"); // whole words only
  });
});
