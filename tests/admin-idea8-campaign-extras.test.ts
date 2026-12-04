import { beforeAll, describe, expect, it, vi } from "vitest";

/* Admin idea #8 (Dec 4, 2026): bulk text templates and tag targeting. campaignTemplatesOn and campaignTargetingOn Off
   (today: the offer is typed, the campaign goes to everyone signed up). Targeting only narrows; consent still rules. */
const h = vi.hoisted(() => ({ sent: [] as string[] }));
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/twilio-client", () => ({ getTwilio: () => ({ messages: { create: async (p: { to: string }) => (h.sent.push(p.to), { sid: `SM${h.sent.length}`, status: "queued" }) } }) }));

import { readFileSync } from "node:fs";
import { db, schema } from "@/lib/db";
import { getSettings, saveSetting, SETTING_DEFAULTS } from "@/lib/settings";
import { configDef } from "@/lib/config-registry";
import { CONFIG_EXPLANATIONS } from "@/lib/config-explanations";
import { approveCampaign, createCampaign, sendCampaign } from "@/lib/campaigns";
import { narrowToTarget, parseTargets, parseTemplates, saveTarget, tagsFromText, targetOf, templatesRule } from "@/lib/campaign-extras";

const D = SETTING_DEFAULTS as Record<string, unknown>;
const ids: number[] = [];
const phones = ["+18455550911", "+18455550912", "+18455550913"];
vi.useFakeTimers({ toFake: ["Date"] });
vi.setSystemTime(new Date("2027-01-12T17:00:00Z")); // Tue noon ET, inside promo hours

beforeAll(async () => {
  process.env.TWILIO_PHONE_NUMBER = "+18454157585";
  for (const phone of phones) {
    const [c] = await db.insert(schema.customers).values({ name: `Promo ${phone}`, phone, marketingOptIn: true, marketingOptInAt: new Date("2026-11-10T17:00:00Z"), timeZone: "America/New_York" }).returning();
    await db.insert(schema.smsConsents).values({ customerId: c.id, phone, scope: "marketing", action: "opt_in", source: "web", method: "checkbox", wording: "x" });
    ids.push(c.id);
  }
  await db.insert(schema.customerProfiles).values({ customerId: ids[0], tags: ["School"] });
  await db.insert(schema.customerProfiles).values({ customerId: ids[1], tags: ["repeat"] });
  // a tagged customer who never signed up for promos: targeting must never add them
  const [x] = await db.insert(schema.customers).values({ name: "No promos", phone: "+18455550914", marketingOptIn: false }).returning();
  await db.insert(schema.customerProfiles).values({ customerId: x.id, tags: ["school"] });
});

describe("Admin idea #8: settings", () => {
  it("both switches Off, empty lists; in All Settings and explained", () => {
    expect(D.campaignTemplatesOn).toBe(false);
    expect(D.campaignTargetingOn).toBe(false);
    expect(D.campaignTemplates).toBe("");
    expect(D.campaignTargets).toBe("");
    for (const k of ["campaignTemplatesOn", "campaignTemplates", "campaignTargetingOn", "campaignTargets"]) {
      expect(configDef(k), k).toBeTruthy();
      expect(CONFIG_EXPLANATIONS[k as keyof typeof CONFIG_EXPLANATIONS], k).toBeTruthy();
    }
  });
  it("templates: Name | text per line; bad lines refused", () => {
    expect(parseTemplates("Summer | 15% off paddle boats\nnope\nWinter |  Laser tag   deal ")).toEqual([{ name: "Summer", body: "15% off paddle boats" }, { name: "Winter", body: "Laser tag deal" }]);
    expect(templatesRule("Summer | text")).toBeNull();
    expect(templatesRule("just text")).toMatch(/Name \| offer text/);
  });
  it("tags are trimmed, lower case, once each; bad JSON reads as none", () => {
    expect(tagsFromText(" School , school, Repeat ,")).toEqual(["school", "repeat"]);
    expect(parseTargets("{bad")).toEqual({});
    expect(parseTargets('{"5": ["A"], "x": ["b"]}')).toEqual({ "5": ["a"] });
  });
});

describe("Admin idea #8: tag targeting", () => {
  it("Off: tags saved for a campaign are ignored; everyone signed up is on the list", async () => {
    const st = { campaignTargets: '{"1": ["school"]}' };
    expect(targetOf(st, 1)).toEqual([]);
    const list = ids.map((customerId) => ({ customerId }));
    expect(await narrowToTarget(st, 1, list)).toHaveLength(3);
  });
  it("On: a send goes only to signed-up customers with a chosen tag (never to someone not signed up)", async () => {
    await saveSetting("campaignTargetingOn" as never, true as never);
    const c = await createCampaign({ name: "Schools", body: "School special! 10% off laser tag booked by Dec 31." }, 1);
    await approveCampaign(c.id, 1);
    await saveTarget((await getSettings()) as unknown as Record<string, unknown>, c.id, ["school"], 1);
    await sendCampaign(c.id, 1, new Date());
    expect(h.sent).toEqual([phones[0]]);
    // no tags = everyone signed up, as today
    const all = await createCampaign({ name: "All", body: "Winter special! 10% off laser tag booked by Dec 31." }, 1);
    await approveCampaign(all.id, 1);
    h.sent.length = 0;
    await sendCampaign(all.id, 1, new Date());
    expect([...h.sent].sort()).toEqual([...phones].sort());
    await saveSetting("campaignTargetingOn" as never, false as never);
  });
  it("the page shows templates and tags only by the switches; the tag action is Owner only and refuses while Off", () => {
    const page = readFileSync("src/app/admin/(app)/campaigns/page.tsx", "utf8");
    expect(page).toContain("const templates = ext.templatesOn(stx) ? ext.parseTemplates(stx.campaignTemplates) : [];");
    expect(page).toContain("owner && ext.targetingOn(stx) &&");
    const act = readFileSync("src/app/admin/(app)/campaigns/actions.ts", "utf8");
    const fn = act.slice(act.indexOf("export async function saveTargetAction"));
    expect(fn).toContain('requireOwner("/admin/campaigns")');
    expect(fn).toContain('if (!ext.targetingOn(st)) back("Tag targeting is turned off in Settings.", true);');
  });
});
