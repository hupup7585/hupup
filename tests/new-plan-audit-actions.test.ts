import { beforeEach, describe, expect, it, vi } from "vitest";

/* Audit of new plan items 37, 38 and 57 (Dec 2, 2026): the Admin save buttons themselves, run against a real
   (in-memory) database: what they save, what they refuse, and that Undo brings the last value back. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
const nav = vi.hoisted(() => ({ last: "" }));
vi.mock("next/navigation", () => ({
  redirect: (u: string) => {
    nav.last = u;
    throw new Error("NEXT_REDIRECT");
  },
}));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));
vi.mock("@/lib/auth", async (orig) => ({ ...(await orig<typeof import("@/lib/auth")>()), requireOwner: async () => ({ userId: null, role: "owner", name: "Abraham", phone: "+18455550100" }) }));

import { db, schema } from "@/lib/db";
import { clearSettingsCache, getSettings, saveSetting } from "@/lib/settings";
import { parseZoneList } from "@/lib/delivery-zone-list";
import { routeOf, loadAlerts } from "@/lib/owner-alert-routes";
import { EMAIL_LOOK_DEFAULT, emailLookOf } from "@/lib/email-look";
import { moveZoneAction, saveAreasAction, saveZoneMapAction, undoZoneAction } from "@/app/admin/(app)/delivery-settings/area-actions";
import { resetEmailLookAction, saveEmailLookAction, undoEmailLookAction } from "@/app/admin/(app)/settings/look-actions";
import { saveAlertAction, saveInfoPhoneAction, undoAlertsAction } from "@/app/admin/(app)/message-triggers/actions";

const call = async (fn: () => Promise<unknown>) => {
  nav.last = "";
  await fn().catch((e) => {
    if ((e as Error).message !== "NEXT_REDIRECT") throw e;
  });
  clearSettingsCache();
  return decodeURIComponent(nav.last);
};
const fd = (o: Record<string, string | string[]>) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(o)) for (const x of [v].flat()) f.append(k, x);
  return f;
};
const AREAS = [
  { id: "Local#0", mapName: "Local", name: "Kiryas Joel", priceCents: 1000, polygons: [[[0, 0], [1, 0], [1, 1], [0, 1]]] },
  { id: "Monroe#0", mapName: "Monroe", name: "Monroe", priceCents: 1500, polygons: [[[1, 0], [2, 0], [2, 1], [1, 1]]] },
  { id: "Chester#0", mapName: "Chester", name: "Chester", priceCents: 1500, polygons: [[[2, 0], [3, 0], [3, 1], [2, 1]]] },
];

beforeEach(async () => {
  await db.delete(schema.configVersions);
  for (const k of ["deliveryZoneList", "deliveryMapUrl", "zoneLineMeters", "deliveryCounties", "emailLook", "ownerAlertRoutes"]) await saveSetting(k as never, (k === "zoneLineMeters" ? "10" : "") as never);
  await saveSetting("deliveryAreas" as never, JSON.stringify(AREAS) as never);
  clearSettingsCache();
});

const zoneForm = (extra: Record<string, string> = {}) =>
  fd({ zone: AREAS.map((a) => a.id), ...Object.fromEntries(AREAS.flatMap((a) => [[`name:${a.id}`, a.name], [`group:${a.id}`, a.mapName === "Local" ? "kj" : "out"], [`on:${a.id}`, "on"]])), ...extra });

describe("item 57: delivery zones", () => {
  it("saving without changes keeps the setting empty (today)", async () => {
    await call(() => saveAreasAction(zoneForm()));
    expect((await getSettings()).deliveryZoneList).toBe("");
  });
  it("off, prices and rename are saved; Undo brings the zone back", async () => {
    const f = zoneForm({ "group:Chester#0": "kj", "name:Monroe#0": "Monroe Village" });
    f.delete("on:Monroe#0");
    await call(() => saveAreasAction(f));
    const s = await getSettings();
    const list = parseZoneList(String(s.deliveryZoneList));
    expect(list.ok && list.value.zones).toEqual({ "Monroe#0": { off: true }, "Chester#0": { group: "kj" } });
    expect(JSON.parse(String(s.deliveryAreas)).find((a: { id: string }) => a.id === "Monroe#0").name).toBe("Monroe Village");
    await call(() => undoZoneAction());
    expect((await getSettings()).deliveryZoneList).toBe("");
  });
  it("every zone off is refused, and nothing is saved", async () => {
    const f = zoneForm({ "name:Local#0": "Renamed" });
    for (const a of AREAS) f.delete(`on:${a.id}`);
    expect(await call(() => saveAreasAction(f))).toContain("at least one delivery zone must stay on");
    const s = await getSettings();
    expect(s.deliveryZoneList).toBe("");
    expect(JSON.parse(String(s.deliveryAreas))[0].name).toBe("Kiryas Joel");
  });
  it("every zone off is refused on every page (All Settings publishes through the same step)", async () => {
    const { publishNow } = await import("@/lib/setting-publish");
    const allOff = JSON.stringify({ zones: Object.fromEntries(AREAS.map((a) => [a.id, { off: true }])), order: [] });
    await expect(publishNow("deliveryZoneList", allOff, null, "All settings")).rejects.toThrow(/at least one delivery zone/i);
    const oneOff = JSON.stringify({ zones: { "Monroe#0": { off: true } }, order: [] });
    await publishNow("deliveryZoneList", oneOff, null, "All settings");
    clearSettingsCache();
    expect((await getSettings()).deliveryZoneList).toBe(oneOff);
  });
  it("a too-light email color is refused through All Settings too (same publish step); a good one is saved", async () => {
    const { publishNow } = await import("@/lib/setting-publish");
    const bad = JSON.stringify({ ...EMAIL_LOOK_DEFAULT, navy: "#FFFFFF" });
    await expect(publishNow("emailLook", bad, null, "All settings")).rejects.toThrow(/too light/);
    clearSettingsCache();
    expect((await getSettings()).emailLook).not.toBe(bad);
    const good = JSON.stringify({ ...EMAIL_LOOK_DEFAULT, navy: "#0A3355" });
    await publishNow("emailLook", good, null, "All settings");
    clearSettingsCache();
    expect(emailLookOf(String((await getSettings()).emailLook)).navy).toBe("#0A3355");
  });
  it("move up and down; the first one cannot move up", async () => {
    await call(() => moveZoneAction(fd({ move: "Chester#0|-1" })));
    const list = parseZoneList(String((await getSettings()).deliveryZoneList));
    expect(list.ok && list.value.order).toEqual(["Local#0", "Chester#0", "Monroe#0"]);
    expect(await call(() => moveZoneAction(fd({ move: "Local#0|-1" })))).toContain("cannot move further");
  });
  it("a new map link is read first: a map that cannot be read changes nothing; one that can is used at once; Undo reads the old map again", async () => {
    const url = "https://www.google.com/maps/d/viewer?mid=newmap1";
    const kml = `<kml><Document><Placemark><name>Local</name><Polygon><outerBoundaryIs><LinearRing><coordinates>-74.2,41.3,0 -74.1,41.3,0 -74.1,41.4,0 -74.2,41.4,0 -74.2,41.3,0</coordinates></LinearRing></outerBoundaryIs></Polygon></Placemark></Document></kml>`;
    const seen: string[] = [];
    vi.stubGlobal("fetch", async (u: string) => {
      seen.push(String(u));
      return String(u).includes("newmap1") ? new Response("", { status: 404 }) : new Response(kml);
    });
    expect(await call(() => saveZoneMapAction(fd({ mapUrl: url, lineMeters: "10", county: "36071" })))).toContain("The map link was not changed");
    expect((await getSettings()).deliveryMapUrl).toBe("");
    vi.stubGlobal("fetch", async (u: string) => {
      seen.push(String(u));
      return new Response(kml);
    });
    expect(await call(() => saveZoneMapAction(fd({ mapUrl: url, lineMeters: "10", county: "36071" })))).toContain("Saved");
    expect((await getSettings()).deliveryMapUrl).toBe(url);
    expect(seen.at(-1)).toContain("mid=newmap1");
    expect(await call(() => undoZoneAction())).toContain("read again from that map");
    expect((await getSettings()).deliveryMapUrl).toBe("");
    expect(seen.at(-1)).not.toContain("newmap1");
    // the same check on every page that saves the link (All Settings publishes through the same step)
    const { publishNow } = await import("@/lib/setting-publish");
    vi.stubGlobal("fetch", async () => new Response("", { status: 404 }));
    await expect(publishNow("deliveryMapUrl", url, null, "All settings")).rejects.toThrow(/The map link was not changed/);
    clearSettingsCache();
    expect((await getSettings()).deliveryMapUrl).toBe("");
    vi.unstubAllGlobals();
  });
  it("map link, line and counties: checked, saved, undone", async () => {
    expect(await call(() => saveZoneMapAction(fd({ mapUrl: "https://example.com/x", lineMeters: "10", county: "36071" })))).toContain("Not saved");
    expect(await call(() => saveZoneMapAction(fd({ mapUrl: "", lineMeters: "99", county: "36071" })))).toContain("Not saved");
    expect(await call(() => saveZoneMapAction(fd({ mapUrl: "", lineMeters: "10" })))).toContain("at least one county");
    await call(() => saveZoneMapAction(fd({ mapUrl: "", lineMeters: "20", county: ["36071", "36087"] })));
    const s = await getSettings();
    expect([String(s.zoneLineMeters), s.deliveryCounties]).toEqual(["20", "36071\n36087"]);
    // Orange County alone is today's value: saved as empty
    await call(() => saveZoneMapAction(fd({ mapUrl: "", lineMeters: "20", county: "36071" })));
    expect((await getSettings()).deliveryCounties).toBe("");
  });
});

describe("item 38: email look", () => {
  const look = (o: Record<string, string>) => fd({ navy: "#123D73", button: "#8CCBFF", topLine: "#FFD84D", page: "#F4F7FB", logoOn: "on", logoWidth: "140", fontSize: "16", ...o });
  it("saved, refused when unreadable, undone and reset", async () => {
    await call(() => saveEmailLookAction(look({ fontSize: "18" })));
    expect(emailLookOf(String((await getSettings()).emailLook)).fontSize).toBe(18);
    expect(await call(() => saveEmailLookAction(look({ navy: "#FFFFFF" })))).toContain("Not saved");
    await call(() => saveEmailLookAction(look({ fontSize: "20" })));
    await call(() => undoEmailLookAction());
    expect(emailLookOf(String((await getSettings()).emailLook)).fontSize).toBe(18);
    await call(() => resetEmailLookAction());
    expect((await getSettings()).emailLook).toBe("");
  });
  it("logo off is saved", async () => {
    const f = look({});
    f.delete("logoOn");
    await call(() => saveEmailLookAction(f));
    expect(emailLookOf(String((await getSettings()).emailLook)).logoOn).toBe(false);
  });
});

describe("item 37: Owner alerts", () => {
  it("an alert can go by text; a money alert cannot be turned off; undo", async () => {
    await call(() => saveAlertAction(fd({ id: "photo_storage", via: "text" })));
    expect(routeOf(await loadAlerts(), "photo_storage")).toEqual({ on: false, via: "text", staff: [] });
    expect(await call(() => saveAlertAction(fd({ id: "card_failed", via: "email" })))).toContain("always stays on");
    await call(() => undoAlertsAction());
    expect(routeOf(await loadAlerts(), "photo_storage")).toEqual({ on: true, via: "email", staff: [] });
  });
  it("the info@ number: a US cell only, typed any way", async () => {
    await call(() => saveInfoPhoneAction(fd({ phone: "(845) 555-0123" })));
    expect((await loadAlerts()).infoTextPhone).toBe("+18455550123");
    expect(await call(() => saveInfoPhoneAction(fd({ phone: "12" })))).toContain("Not saved");
  });
});
