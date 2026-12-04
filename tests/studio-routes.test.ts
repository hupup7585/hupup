import { beforeEach, describe, expect, it, vi } from "vitest";

/* Recording Studio downloads (Abraham, Dec 4, 2026): the Owner only, and nothing while the switch is off. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
const who = vi.hoisted(() => ({ staff: null as null | { userId: number | null; role: string } }));
vi.mock("@/lib/auth", () => ({ currentStaff: async () => who.staff }));
vi.mock("@/lib/reauth", () => ({ reauthRedirect: async () => null }));

import { clearSettingsCache, saveSetting } from "@/lib/settings";
import { clip, encodeWav } from "@/lib/studio/engine";
import { saveStudioFile } from "@/lib/studio/store";
import { GET as fileGET } from "@/app/api/admin/studio/file/[id]/route";
import { GET as listGET } from "@/app/api/admin/studio/list.csv/route";
import { GET as recGET } from "@/app/api/admin/studio/recording/[id]/route";

const wav = encodeWav(clip(8000, new Float32Array(800).fill(0.1)));
const params = (id: number | string) => ({ params: Promise.resolve({ id: String(id) }) });
const req = (u: string) => new Request(`http://x${u}`);

describe("Recording Studio routes", () => {
  beforeEach(() => clearSettingsCache());

  it("refuse no sign-in, a Secretary, and everyone while the switch is off", async () => {
    const f = await saveStudioFile({ name: "Test", source: "studio" }, wav, 1);
    who.staff = null;
    expect((await fileGET(req(`/api/admin/studio/file/${f.id}`), params(f.id))).status).toBe(401);
    who.staff = { userId: 2, role: "secretary" };
    expect((await fileGET(req(`/api/admin/studio/file/${f.id}`), params(f.id))).status).toBe(403);
    who.staff = { userId: null, role: "owner" };
    expect((await fileGET(req(`/api/admin/studio/file/${f.id}`), params(f.id))).status).toBe(404); // switch off
    expect((await listGET(req("/api/admin/studio/list.csv"))).status).toBe(404);
  });

  it("with the switch on, the Owner plays and downloads a file, and gets the list as CSV", async () => {
    await saveSetting("recordingStudio", true, null, "test");
    clearSettingsCache();
    who.staff = { userId: null, role: "owner" };
    const f = await saveStudioFile({ name: "Hold message", source: "studio" }, wav, 1);
    const play = await fileGET(req(`/api/admin/studio/file/${f.id}`), params(f.id));
    expect(play.status).toBe(200);
    expect(play.headers.get("Content-Type")).toBe("audio/wav");
    expect(new Uint8Array(await play.arrayBuffer())).toEqual(wav);
    const dl = await fileGET(req(`/api/admin/studio/file/${f.id}?download=1`), params(f.id));
    expect(dl.headers.get("Content-Disposition")).toBe('attachment; filename="Hold message.wav"');
    expect((await fileGET(req("/api/admin/studio/file/abc"), params("abc"))).status).toBe(404);
    expect((await recGET(req("/api/admin/studio/recording/999999"), params(999999))).status).toBe(404);
    const csv = await listGET(req("/api/admin/studio/list.csv?q=main_menu"));
    expect(csv.status).toBe(200);
    expect((await csv.text()).split("\n")[0]).toMatch(/^"Slot","Kind","Group"/);
  });
});
