import { beforeAll, describe, expect, it, vi } from "vitest";

/*
 * Main menu check (Abraham W): every key, every sub-menu, star, replay and invalid-key paths. Simulated calls only
 * (in-memory database; nothing is dialed or texted).
 */
const h = vi.hoisted(() => ({ open: true, overrides: {} as Record<string, unknown> }));
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/jewish-calendar", async (orig) => ({ ...(await orig<typeof import("@/lib/jewish-calendar")>()), isShabbosOrYomTov: () => false })); // ringing rules: weekday (Phone Menu v3)
vi.mock("@/lib/ivr/prompts", async (orig) => ({ ...(await orig<typeof import("@/lib/ivr/prompts")>()), loadPromptOverrides: async () => h.overrides }));
vi.mock("@/lib/business-hours", async (orig) => ({ ...(await orig<typeof import("@/lib/business-hours")>()), officeOpenNow: () => h.open, lateHoursToday: () => null }));
vi.mock("@/lib/hours-schedule", async (orig) => ({ ...(await orig<typeof import("@/lib/hours-schedule")>()), lineOpen: () => h.open })); // each line follows the test's open/closed (Hours page, Nov 25, 2026)
vi.mock("@/lib/notify", () => ({ sendSms: async () => ({ sent: true }), sendEmail: async () => ({ sent: true }) }));

import { db, schema } from "@/lib/db";
import { handleVoice } from "@/lib/ivr/flow";
import { PROMPTS } from "@/lib/ivr/prompts";

const SID = "CAmenucheck";
const call = (action: string, body: Record<string, string> = {}, q: Record<string, string> = {}) =>
  handleVoice({ action, query: new URLSearchParams(q), body: { CallSid: SID, ...body }, callSid: SID, from: "+18455550142" });
const press = (d: string) => call("menu-choice", { Digits: d });
const redirect = (xml: string) => xml.match(/<Redirect method="POST">([^<]+)<\/Redirect>/)?.[1].replace(/^.*\/api\/voice\//, "").replace(/&amp;/g, "&");
const gatherTo = (xml: string) => xml.match(/<Gather [^>]*action="([^"]+)"/)?.[1].replace(/^.*\/api\/voice\//, "").replace(/&amp;/g, "&");
const text = (xml: string) => xml.replace(/&apos;/g, "'").replace(/&amp;/g, "&");
const ok = (xml: string) => expect(xml).not.toMatch(/something went wrong|went_wrong|Sorry, we're having trouble/i);
const P = (k: keyof typeof PROMPTS) => PROMPTS[k].text;

beforeAll(async () => {
  process.env.PUBLIC_BASE_URL = "https://hupup.example";
  process.env.ADMIN_PHONE = "+18457777585";
  const [b] = await db.insert(schema.categories).values({ name: "Jumping Balloons", spokenName: "Jumping Balloons", ivrDigit: 1, sortOrder: 1, active: true }).returning();
  const [l] = await db.insert(schema.categories).values({ name: "Laser Tag and Inflatable Mazes", spokenName: "Laser Tag and Inflatable Mazes", ivrDigit: 2, sortOrder: 2, active: true }).returning();
  await db.insert(schema.categories).values({ name: "Paddle Boats", spokenName: "Paddle Boats", ivrDigit: 3, sortOrder: 3, active: true });
  await db.insert(schema.products).values([
    { categoryId: b.id, name: "Royal Castle Combo", priceCents: 23000, quantity: 2, active: true, sortOrder: 1 },
    { categoryId: b.id, name: "Toddler Bounce", priceCents: 12000, quantity: 3, active: true, sortOrder: 2 },
    { categoryId: l.id, name: "Laser Tag Arena", priceCents: 30000, quantity: 1, active: true, sortOrder: 1 },
  ]);
  await call("incoming");
});

describe("main menu: every key goes through", () => {
  it("the menu plays every line and listens for one key (# is not a menu key)", async () => {
    const xml = text(await call("menu", {}, { first: "1" }));
    for (const k of ["greeting", "catalog_offer"] as const) expect(xml).toContain(P(k));
    for (const line of P("main_menu").split("\n")) expect(xml).toContain(line);
    expect(gatherTo(xml)).toMatch(/^menu-choice\?t0=\d+$/);
    expect(xml).toContain('finishOnKey=""');
  });

  const routes: [string, string][] = [
    ["1", "book"],
    ["2", "instructions"], // the key 2 menu always plays (Nov 25, 2026, 1:08 PM)
    ["3", "ring?k=4"],
    ["4", "ring?k=5"], // issues during your rental (Nov 19, 2026)
    ["5", "ring?k=6"], // delivery and pickup (Nov 19, 2026)
    ["6", "learn"],
    ["7", "hours"],
    ["8", "catalog"],
    ["9", "voicemail?x=9"],
    ["0", "ring?k=0"],
    ["*", "menu"],
  ];
  for (const [key, to] of routes) {
    it(`key ${key} -> ${to}, and that step answers without an error`, async () => {
      const xml = await press(key);
      expect(redirect(xml)).toBe(to);
      const [action, qs] = to.split("?");
      const next = await call(action, {}, Object.fromEntries(new URLSearchParams(qs ?? "")));
      ok(next);
      expect(next).toMatch(/<Gather|<Dial|<Record|<Redirect|<Say/);
    });
  }

  it("# and other non-menu keys say it's not a valid choice and replay the menu", async () => {
    for (const k of ["#"]) {
      const xml = text(await press(k));
      expect(xml).toContain(P("not_valid"));
      expect(redirect(xml)).toBe("menu");
    }
  });

  it("no key (Abraham, Nov 11): the menu replays; the call ends only after 3 plays AND at least 20 seconds", async () => {
    const t0 = Date.now();
    expect(redirect(await call("menu-choice", {}, { t0: String(t0) }))).toBe(`no-key?to=menu&np=1&t0=${t0}`);
    expect(redirect(await call("no-key", {}, { to: "menu", np: "1", t0: String(t0) }))).toBe(`menu?np=1&t0=${t0}`);
    // 3 plays done in under 20 seconds: keep going
    expect(redirect(await call("no-key", {}, { to: "menu", np: "3", t0: String(t0) }))).toBe(`menu?np=3&t0=${t0}`);
    // 3 plays and 20 seconds: goodbye
    const end = await call("no-key", {}, { to: "menu", np: "3", t0: String(t0 - 21_000) });
    expect(end).toContain(P("no_input_final").replace(/'/g, "&apos;").slice(0, 20));
    expect(end).toContain("<Hangup/>");
    // 20 seconds but only 2 plays: keep going
    expect(redirect(await call("no-key", {}, { to: "menu", np: "2", t0: String(t0 - 60_000) }))).toContain("menu?np=2");
  });
});

describe("key 2: instructions", () => {
  it("Abraham's key 2 menu (Phone Menu v3), word for word; star goes back", async () => {
    const xml = text(await call("instructions"));
    expect(xml).toContain("For jumping balloon instructions, press 1. For laser tag, press 2. For paddle boats, press 3.");
    expect(xml).toContain("To go back, press star.");
    expect(gatherTo(xml)).toBe("attraction-choice?m=i");
    expect(redirect(await call("attraction-choice", { Digits: "*" }, { m: "i" }))).toBe("menu");
  });
  it("Nov 25, 2026, 1:08 PM: an entry whose script is pending rings customer service (the key 3 line), never the key 2 menu again", async () => {
    h.overrides = {};
    const three = redirect(await press("3"));
    for (const t of ["1", "3"]) { // laser tag (2) is approved and plays (Nov 25, 2026, 1:28 PM)
      const xml = text(await call("attraction", {}, { m: "i", t }));
      expect(xml).not.toContain("Here is how to enjoy");
      expect(redirect(xml)).toBe(three);
      expect(redirect(xml)).toBe("ring?k=4");
    }
  });
  it("mixed: one script approved, two pending: each entry on its own", async () => {
    h.overrides = {};
    expect(text(await call("attraction", {}, { m: "i", t: "2" }))).toContain(P("instr_laser_1"));
    expect(redirect(text(await call("attraction", {}, { m: "i", t: "1" })))).toBe("ring?k=4");
    expect(redirect(text(await call("attraction", {}, { m: "i", t: "3" })))).toBe("ring?k=4");
    h.overrides = {};
  });
  for (const [t, key] of [["1", "instr_balloons"], ["2", "instr_laser_1"], ["3", "instr_paddle"]] as const) {
    it(`once approved in Admin, ${t} plays the ${key.replace("instr_", "")} instructions, then star again / 1 another / 2 main menu`, async () => {
      h.overrides = { [key]: { text: null, audioUrl: null, approvedAt: new Date() } };
      expect(redirect(await call("attraction-choice", { Digits: t }, { m: "i" }))).toBe(`attraction?m=i&t=${t}`);
      const xml = text(await call("attraction", {}, { m: "i", t }));
      expect(xml).toContain(P(key));
      expect(xml).toContain("To hear this again, press the star key. To choose another attraction, press 1. To go back to the main menu, press 2.");
      expect(gatherTo(xml)).toBe(`attraction-after?m=i&t=${t}`);
      expect(redirect(await call("attraction-after", { Digits: "*" }, { m: "i", t }))).toBe(`attraction?m=i&t=${t}`);
      expect(redirect(await call("attraction-after", { Digits: "1" }, { m: "i", t }))).toBe("instructions?again=1");
      expect(redirect(await call("attraction-after", { Digits: "2" }, { m: "i", t }))).toBe("menu");
    });
  }
  it("each set of instructions covers setup, safe use, supervision and age, weather, and getting ready for pickup", () => {
    for (const k of ["instr_balloons", "instr_paddle"] as const) { // laser tag: Abraham's own approved three parts (Nov 25, 2026)
      for (const part of ["Setup:", "Safe use:", "Supervision:", "Weather:", "Getting ready for pickup:"]) expect(P(k)).toContain(part);
      expect(P(k)).toMatch(/age/);
    }
  });
  it("star in the attraction menu returns to the main menu; # or 4 is invalid; no key asks again", async () => {
    expect(redirect(await call("attraction-choice", { Digits: "*" }, { m: "i" }))).toBe("menu");
    for (const k of ["#", "4"]) {
      const xml = text(await call("attraction-choice", { Digits: k }, { m: "i" }));
      expect(xml).toContain(P("not_valid"));
      expect(redirect(xml)).toBe("instructions?again=1");
    }
    expect(redirect(await call("attraction-choice", {}, { m: "i" }))).toBe("idle?to=instructions&q=again%3D1"); // Nov 22, 2026: the system-wide no-key rule
    const after = text(await call("attraction-after", { Digits: "#" }, { m: "i", t: "1" }));
    expect(after).toContain(P("not_valid"));
    expect(redirect(after)).toBe("attraction-options?m=i&t=1");
    expect(gatherTo(await call("attraction-options", {}, { m: "i", t: "1" }))).toBe("attraction-after?m=i&t=1&s=o");
  });
});

describe("key 4: learn about our rentals (was key 3)", () => {
  it("same choice of attractions; each description lists the items from Admin and says we deliver", async () => {
    const menu = text(await call("learn"));
    expect(menu).toContain(P("learn_intro"));
    expect(gatherTo(menu)).toBe("attraction-choice?m=l");
    const balloons = text(await call("attraction", {}, { m: "l", t: "1" }));
    expect(balloons).toContain(P("learn_balloons"));
    expect(balloons).toContain("Our Jumping Balloons include: Royal Castle Combo and Toddler Bounce.");
    expect(balloons).toContain(P("learn_deliver"));
    const laser = text(await call("attraction", {}, { m: "l", t: "2" }));
    expect(laser).toContain("Our Laser Tag and Inflatable Mazes include: Laser Tag Arena.");
    const paddle = text(await call("attraction", {}, { m: "l", t: "3" }));
    expect(paddle).toContain(P("learn_paddle"));
    expect(paddle).toContain(P("learn_none")); // no paddle boats set up in this test catalog
    expect(redirect(await call("attraction-after", { Digits: "1" }, { m: "l", t: "2" }))).toBe("learn?again=1");
  });
  it("each description says what it is, who it's for, indoor or outdoor, and the space needed", () => {
    for (const k of ["learn_balloons", "learn_laser", "learn_paddle"] as const) {
      expect(P(k)).toMatch(/outdoor/i);
      expect(P(k)).toMatch(/kids|children|teens|adults/i);
      expect(P(k)).toMatch(/space|area|room|hall|pool/i);
    }
    expect(P("learn_deliver")).toMatch(/We deliver/);
  });
  it("all key 2 and key 3 lines are editable on the Hotline prompts page", () => {
    for (const k of ["attraction_choice", "attraction_menu_back", "attraction_after", "instr_intro", "instr_balloons", "instr_laser_1", "instr_laser_2", "instr_laser_3", "instr_paddle", "learn_intro", "learn_balloons", "learn_laser", "learn_paddle", "learn_items", "learn_deliver", "learn_none"] as const) {
      expect(PROMPTS[k].group).toMatch(/^Key [26]:/); // key 3 is customer service; learn is key 6 (Nov 19, 2026)
      expect((PROMPTS[k] as { textOnly?: boolean }).textOnly).not.toBe(true);
    }
  });
  it("2 and 3 work when the office is closed too (recorded information, no one needs to answer)", async () => {
    h.open = false;
    expect(redirect(await press("2"))).toBe("instructions");
    expect(redirect(await press("6"))).toBe("learn");
    h.open = true;
  });
});
