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

describe("9B item 14: volume per song and place", () => {
  it("100 keeps the same URL; another volume asks the music route with ?v=", async () => {
    const { pieceUrl } = await import("@/lib/music");
    expect(pieceUrl(5, 0)).toMatch(/\/api\/music\/music\/5\/0\.wav$/);
    expect(pieceUrl(5, 0, 50)).toMatch(/\/api\/music\/music\/5\/0\.wav\?v=50$/);
  });
  it("scaleWav halves and doubles the sound data (kept within 16 bits) and leaves the header alone", async () => {
    const { joinWav } = await import("@/lib/music");
    const { scaleWav } = await import("@/lib/music-places");
    const pcm = new Uint8Array(6);
    const dv = new DataView(pcm.buffer);
    dv.setInt16(0, 1000, true);
    dv.setInt16(2, -20000, true);
    dv.setInt16(4, 30000, true);
    const wav = new Uint8Array(joinWav([pcm]));
    const half = new DataView(scaleWav(wav, 50).buffer);
    expect([half.getInt16(44, true), half.getInt16(46, true), half.getInt16(48, true)]).toEqual([500, -10000, 15000]);
    const loud = new DataView(scaleWav(wav, 200).buffer);
    expect([loud.getInt16(44, true), loud.getInt16(46, true), loud.getInt16(48, true)]).toEqual([2000, -32768, 32767]);
    expect(Buffer.from(scaleWav(wav, 50).slice(0, 44)).equals(Buffer.from(wav.slice(0, 44)))).toBe(true);
    expect(scaleWav(wav, 100)).toBe(wav);
  });
  it("the Music page saves a song's volume per place; the radio plays it with that volume; a wrong number saves nothing", async () => {
    const ids = (await db.select({ id: schema.musicTracks.id }).from(schema.musicTracks)).map((r) => r.id);
    const fd = new FormData();
    fd.append("staff", String(ids[0]));
    fd.set(`staff-vol-${ids[0]}`, "60");
    fd.set(`pay-vol-${ids[0]}`, "100");
    await expect(savePlacesAction(fd)).rejects.toThrow(/REDIRECT/);
    expect(parsePlaceRules((await getSettings()).musicPlaceRules)).toEqual({ staff: { volumes: { [ids[0]]: 60 } } });
    const p = await nextPiece("staff", new Date("2026-12-03T10:00:00Z"));
    expect(p!.url).toMatch(/\?v=60$/);
    const bad = new FormData();
    bad.append("staff", String(ids[1]));
    bad.set(`staff-vol-${ids[1]}`, "500");
    await expect(savePlacesAction(bad)).rejects.toThrow(/Volume/);
    expect((await getSettings()).musicStaffWait).toBe(String(ids[0])); // unchanged
  });
  it("the music route only scales for a volume in range", async () => {
    const src = (await import("node:fs")).readFileSync("src/app/api/music/[...key]/route.ts", "utf8");
    expect(src).toContain("okVolume(v) && v !== 100");
  });
});
