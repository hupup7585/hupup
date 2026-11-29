import { beforeAll, describe, expect, it, vi } from "vitest";

/*
 * Decision 36 (Abraham, Sun Nov 29, 2026, 3:26 PM ET, his own build rule): a guns-only laser item ("Only 6 laser
 * guns" / "Only 4 laser guns") read with a count is the number, then one recorded phrase: 1 "set of 6 laser guns",
 * 2 or more "sets of 6 laser guns" (the same for 4). Never "2 6 Laser Guns". Four recording slots: set_of_6_laser_guns,
 * set_of_4_laser_guns, sets_of_6_laser_guns, sets_of_4_laser_guns; the number uses the number clips.
 */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/ivr/prompts", async (orig) => ({ ...(await orig<typeof import("@/lib/ivr/prompts")>()), loadPromptOverrides: async () => ({}) }));
vi.mock("@/lib/notify", () => ({ sendSms: async () => ({ sent: true }), sendEmail: async () => ({ sent: true }), sendMessage: async () => ({ sent: true }), sendOrderText: async () => ({ texted: true }) }));
vi.mock("@/lib/twilio-client", () => ({ getTwilio: () => null }));

import { countedName, laserSetName, wordSlotsFor } from "@/lib/spoken-words";
import { addedVars } from "@/lib/ivr/flow";
import { simulateCall, transcript } from "./helpers/call-driver";
import { seedPhoneCatalog } from "./helpers/phone-catalog";

beforeAll(async () => {
  process.env.PUBLIC_BASE_URL = "https://hupup.example";
  process.env.AUTH_SECRET = "test-secret";
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2027-01-12T17:00:00Z")); // Tuesday noon, New York
  process.env.HUP_CALENDAR_NOW = "2027-01-12T17:00:00Z";
  await seedPhoneCatalog();
});

const CASES = [
  [1, "set of"],
  [2, "sets of"],
  [5, "sets of"],
] as const;

describe("decision 36: the words for each count", () => {
  for (const guns of [6, 4] as const)
    for (const name of [`Only ${guns} laser guns`, `${guns} Laser Guns`])
      for (const [n, words] of CASES)
        it(`${name}, count ${n}: "${n} ${words} ${guns} laser guns", never "${n} ${guns} Laser Guns"`, () => {
          expect(countedName(n, name)).toBe(`${words} ${guns} laser guns`);
          // the "Successfully added to your cart: {qty} {item}." parts
          expect(addedVars({ name, qty: n, date: "2027-02-01" })).toEqual({ qty: n, item: `${words} ${guns} laser guns` });
          // the recordings: the number clip, then the one phrase recording
          const phraseKey = `${words.replace(" ", "_")}_${guns}_laser_guns`;
          expect(wordSlotsFor(`${words} ${guns} laser guns`)).toEqual([phraseKey]);
          expect(wordSlotsFor(`${n} ${words} ${guns} laser guns`)).toEqual([`word:${["", "one", "two", "", "", "five"][n]}`, phraseKey]);
        });
  it("only the guns-only items: a maze item and other rentals keep their names", () => {
    expect(laserSetName("Maze with 6 laser guns", 2)).toBeNull();
    expect(countedName(2, "Maze with 6 laser guns")).toBe("Maze with 6 laser guns"); // already plural, as before
    expect(countedName(2, "Paddle Boat")).toBe("Paddle Boats");
    expect(countedName(1, "Soft Hop")).toBe("Soft Hop");
  });
  it("inside a list (the cart and the read-back): '1 Soft Hop, and 2 sets of 4 laser guns'", () => {
    const keys = wordSlotsFor("1 Soft Hop, and 2 sets of 4 laser guns", [{ id: 7, name: "Soft Hop" }]);
    expect(keys).toEqual(["word:one", "item:7", "word:and", "word:two", "sets_of_4_laser_guns"]);
  });
  it("Admin > Hotline prompts > Recording text list: the four slots with their words", async () => {
    const { allSlots } = await import("@/lib/recording-slots");
    const slots = allSlots();
    const want = { set_of_6_laser_guns: "set of 6 laser guns", set_of_4_laser_guns: "set of 4 laser guns", sets_of_6_laser_guns: "sets of 6 laser guns", sets_of_4_laser_guns: "sets of 4 laser guns" };
    for (const [key, text] of Object.entries(want)) expect(slots.find((s) => s.key === key), key).toMatchObject({ text });
  });
});

describe("decision 36: whole simulated calls (laser tag, key 2)", () => {
  const call = (sid: string, keys: (string | null)[]) => simulateCall({ sid, from: `+1845558${sid.slice(-4)}`, keys, endCall: false, maxSteps: 60 });
  for (const [key, guns, date, mmdd] of [["3", 6, "February first", "0201"], ["4", 4, "February second", "0202"]] as const) {
    it(`the ${guns} laser guns (key ${key}): added "1 set of ${guns} laser guns"; a second set: the cart says "2 sets of ${guns} laser guns"`, async () => {
      const r = await call(`CA36${guns}00`, ["1", "2", key, null, "1", mmdd, "1", "9", null, "0"]);
      expect(r.problems, transcript(r)).toEqual([]);
      const heard = r.steps.flatMap((s) => s.said).join(" ");
      expect(heard, transcript(r)).toContain(`Successfully added to your cart: 1 set of ${guns} laser guns.`);
      expect(heard).toContain(`For Monday, ${date}, 2 sets of ${guns} laser guns.`.replace("Monday, February second", "Tuesday, February second"));
      expect(heard).not.toMatch(new RegExp(`\\d ${guns} Laser Guns`, "i"));
    });
  }
});
