import { describe, expect, it, vi } from "vitest";

/* New plan 9B item 16 (Abraham, Dec 2, 2026): music places: rename, turn on or off, add and remove (added ones only);
   added places show "Needs Claude to Connect". Rule R6: Owner only, every save in the history, Undo on the page. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));
vi.mock("next/navigation", () => ({ redirect: (u: string) => { throw new Error(`REDIRECT ${decodeURIComponent(u)}`); } }));
vi.mock("@/lib/auth", async (orig) => ({ ...(await orig<typeof import("@/lib/auth")>()), requireOwner: async () => ({ userId: null, role: "owner", name: "Owner" }) }));

import { readFileSync } from "node:fs";
import { db, schema } from "@/lib/db";
import { getSettings, saveSetting } from "@/lib/settings";
import { allPlaces, placeTracks } from "@/lib/music";
import { parsePlaceRules } from "@/lib/music-places";
import { addPlaceAction, removePlaceAction, savePlaceListAction, savePlacesAction, undoMusicAction } from "@/app/admin/(app)/phone/music/actions";

const form = (o: Record<string, string | string[]>) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(o)) for (const x of [v].flat()) f.append(k, x);
  return f;
};
const places = async () => allPlaces((await getSettings()) as Record<string, unknown>);

describe("9B item 16: music places", () => {
  it("default = today: the two built-in places, on and connected", async () => {
    expect((await places()).map((p) => [p.id, p.name, p.on, p.hooked])).toEqual([
      ["staff", "Waiting for staff to answer", true, true],
      ["pay", "Connecting to the payment line", true, true],
    ]);
  });
  it("add a place: it is listed as not connected (Needs Claude to Connect); its songs are saved with it", async () => {
    const [t] = await db.insert(schema.musicTracks).values({ name: "Song", pieces: 2, pieceSeconds: 8, complete: true }).returning({ id: schema.musicTracks.id });
    await expect(addPlaceAction(form({ name: "Waiting for the delivery desk" }))).rejects.toThrow(/Needs Claude|needs Claude/);
    const added = (await places()).find((p) => !p.builtIn)!;
    expect(added).toMatchObject({ name: "Waiting for the delivery desk", hooked: false, on: true });
    await expect(savePlacesAction(form({ staff: String(t.id), [added.id]: String(t.id) }))).rejects.toThrow(/Saved/);
    expect((await places()).find((p) => p.id === added.id)!.songs).toEqual([String(t.id)]);
    expect((await getSettings()).musicStaffWait).toBe(String(t.id));
    const page = readFileSync("src/app/admin/(app)/phone/music/page.tsx", "utf8");
    expect(page).toContain("Needs Claude to Connect");
  });
  it("rename and turn off: an off place has no music (staff rings, the payment line is dialed without music)", async () => {
    const list = await places();
    const f: Record<string, string> = {};
    for (const p of list) {
      f[`name-${p.id}`] = p.id === "staff" ? "Waiting for our team" : p.name;
      if (p.id !== "pay") f[`on-${p.id}`] = "1";
    }
    await expect(savePlaceListAction(form(f))).rejects.toThrow(/Saved/);
    const after = await places();
    expect(after.find((p) => p.id === "staff")!.name).toBe("Waiting for our team");
    expect(after.find((p) => p.id === "pay")!.on).toBe(false);
    expect(await placeTracks("pay")).toEqual([]);
    expect((await placeTracks("staff")).length).toBe(1);
    // the built-in name typed back is not stored
    const r = parsePlaceRules((await getSettings()).musicPlaceRules);
    expect(r.pay).toEqual({ off: true });
  });
  it("a place needs a name; built-in places cannot be removed; added ones can", async () => {
    const list = await places();
    await expect(savePlaceListAction(form(Object.fromEntries(list.map((p) => [`name-${p.id}`, ""]))))).rejects.toThrow(/needs a name/);
    await expect(removePlaceAction(form({ id: "staff" }))).rejects.toThrow(/cannot be removed/);
    const added = list.find((p) => !p.builtIn)!;
    await expect(removePlaceAction(form({ id: added.id }))).rejects.toThrow(/Removed/);
    expect((await places()).some((p) => p.id === added.id)).toBe(false);
  });
  it("Undo Last Change brings the removed place back (and can step back again)", async () => {
    await expect(undoMusicAction()).rejects.toThrow(/Undone: musicPlaceRules/);
    expect((await places()).some((p) => !p.builtIn)).toBe(true);
  });
  it("every Music page action is Owner only", () => {
    const src = readFileSync("src/app/admin/(app)/phone/music/actions.ts", "utf8");
    const fns = src.split(/export async function /).slice(1);
    expect(fns.length).toBeGreaterThanOrEqual(10);
    for (const f of fns) expect(f.slice(0, 400), f.slice(0, 40)).toMatch(/requireOwner\("[^"]+"\)|isDbId\(id\)\) return \{ ok: false \};[\s\S]*requireOwner\("[^"]+"\)/);
  });
  it("default staff wait with no rules still finds the default song when uploaded", async () => {
    await saveSetting("musicPlaceRules", "");
    await saveSetting("musicStaffWait", "");
    await db.insert(schema.musicTracks).values({ name: "2 Phone Holding Music", pieces: 1, pieceSeconds: 8, complete: true });
    expect((await placeTracks("staff")).length).toBe(1);
  });
});
