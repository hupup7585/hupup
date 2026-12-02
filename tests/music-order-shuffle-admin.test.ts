import { describe, expect, it, vi } from "vitest";

/* New plan 9B item 13 (Abraham, Dec 2, 2026): the song order per place and shuffle, on the Music page. Default: the
   order chosen, no shuffle (today). */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));
vi.mock("next/navigation", () => ({ redirect: (u: string) => { throw new Error(`REDIRECT ${u}`); } }));
vi.mock("@/lib/auth", async (orig) => ({ ...(await orig<typeof import("@/lib/auth")>()), requireOwner: async () => ({ userId: null, role: "owner", name: "Owner" }) }));

import { db, schema } from "@/lib/db";
import { getSettings, saveSetting } from "@/lib/settings";
import { nextPiece } from "@/lib/music";
import { nextSongPos, parsePlaceRules } from "@/lib/music-places";
import { savePlacesAction } from "@/app/admin/(app)/phone/music/actions";

describe("9B item 13: order and shuffle", () => {
  it("next song: in order by default; shuffle never repeats the song that just ended", () => {
    expect(nextSongPos(0, 3, false)).toBe(1);
    expect(nextSongPos(2, 3, false)).toBe(0);
    for (let r = 0; r < 1; r += 0.05) {
      const n = nextSongPos(1, 3, true, () => r);
      expect(n).not.toBe(1);
      expect(n).toBeGreaterThanOrEqual(0);
      expect(n).toBeLessThan(3);
    }
    expect(nextSongPos(0, 1, true)).toBe(0);
  });
  it("blank or broken rules = today's behavior", () => {
    expect(parsePlaceRules("")).toEqual({});
    expect(parsePlaceRules("{nope")).toEqual({});
    expect(parsePlaceRules('{"staff":{"shuffle":true},"BAD NAME":{"shuffle":true}}')).toEqual({ staff: { shuffle: true } });
  });
  it("the Music page saves the order numbers and shuffle per place", async () => {
    const ids: number[] = [];
    for (const name of ["A", "B", "C"]) {
      const [t] = await db.insert(schema.musicTracks).values({ name, pieces: 1, pieceSeconds: 8, complete: true }).returning({ id: schema.musicTracks.id });
      ids.push(t.id);
    }
    const fd = new FormData();
    for (const id of ids) fd.append("staff", String(id));
    fd.set(`staff-pos-${ids[0]}`, "3");
    fd.set(`staff-pos-${ids[1]}`, "1");
    fd.set(`staff-pos-${ids[2]}`, "2");
    fd.set("staff-shuffle", "1");
    fd.append("pay", String(ids[0]));
    await expect(savePlacesAction(fd)).rejects.toThrow(/REDIRECT/);
    const s = await getSettings();
    expect(s.musicStaffWait).toBe(`${ids[1]},${ids[2]},${ids[0]}`);
    expect(s.musicPayConnect).toBe(String(ids[0]));
    expect(parsePlaceRules(s.musicPlaceRules)).toEqual({ staff: { shuffle: true } });
    // shuffle off again: the rules go back to blank
    const off = new FormData();
    for (const id of ids) off.append("staff", String(id));
    await expect(savePlacesAction(off)).rejects.toThrow(/REDIRECT/);
    expect((await getSettings()).musicPlaceRules).toBe("");
  });
  it("the radio moves on in order without shuffle, and to another song with shuffle", async () => {
    const ids = (await db.select({ id: schema.musicTracks.id }).from(schema.musicTracks)).map((r) => r.id);
    await saveSetting("musicStaffWait", ids.join(","));
    await saveSetting("musicPlaceRules", "");
    const t0 = new Date("2026-12-02T10:00:00Z");
    const at = (s: number) => new Date(t0.getTime() + s * 1000);
    const order = [];
    for (let i = 0; i < 4; i++) order.push((await nextPiece("staff", at(i * 9)))!.trackId);
    expect(order).toEqual([ids[0], ids[1], ids[2], ids[0]]);
    await saveSetting("musicPlaceRules", JSON.stringify({ staff: { shuffle: true } }));
    let last = order[3];
    for (let i = 4; i < 14; i++) {
      const p = (await nextPiece("staff", at(i * 9)))!;
      expect(p.trackId).not.toBe(last);
      last = p.trackId;
    }
  });
});
