import { beforeEach, describe, expect, it, vi } from "vitest";
import { inflateRawSync } from "node:zlib";

/* Admin idea #12 (Dec 4, 2026): all data as one Excel workbook. Owner only, switch excelBackupOn (Off). */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
const who = vi.hoisted(() => ({ staff: null as null | { userId: number | null; role: string } }));
vi.mock("@/lib/auth", () => ({ currentStaff: async () => who.staff }));
vi.mock("@/lib/reauth", () => ({ reauthRedirect: async () => null }));
const mail = vi.hoisted(() => ({ sent: [] as { to: string; files: string[] }[] }));
vi.mock("@/lib/notify", async (orig) => ({ ...(await orig<typeof import("@/lib/notify")>()), sendEmail: async (to: string, _s: string, _t: string, att: { filename: string }[] = []) => { mail.sent.push({ to, files: att.map((a) => a.filename) }); return { ok: true }; } }));

import { db, schema } from "@/lib/db";
import { SETTING_DEFAULTS, clearSettingsCache, saveSetting } from "@/lib/settings";
import { buildExcelBackup, excelTables } from "@/lib/backup";
import { GET } from "@/app/api/admin/backup/excel/route";

/** The text of a stored zip entry of the workbook (sheets are deflated). */
function entries(x: Buffer): Map<string, string> {
  const out = new Map<string, string>();
  let i = 0;
  while (x.readUInt32LE(i) === 0x04034b50) {
    const method = x.readUInt16LE(i + 8), size = x.readUInt32LE(i + 18), nameLen = x.readUInt16LE(i + 26), extra = x.readUInt16LE(i + 28);
    const name = x.subarray(i + 30, i + 30 + nameLen).toString();
    const data = x.subarray(i + 30 + nameLen + extra, i + 30 + nameLen + extra + size);
    out.set(name, (method === 8 ? inflateRawSync(data) : data).toString());
    i += 30 + nameLen + extra + size;
  }
  return out;
}
const set = async (k: string, v: unknown) => { await saveSetting(k as never, v as never); clearSettingsCache(); };

describe("Admin idea #12: Excel backup", () => {
  beforeEach(() => { who.staff = { userId: 1, role: "owner" }; });
  it("Off to start", () => {
    expect(SETTING_DEFAULTS.excelBackupOn).toBe(false);
    expect(SETTING_DEFAULTS.excelBackupVia).toBe("download");
  });
  it("one sheet per table; secrets, sign-in tables and file contents left out", async () => {
    await db.insert(schema.customers).values({ name: "Test Customer", phone: "+18455550111" } as never);
    await set("someApiToken" as never, "abc123-secret");
    const b = await buildExcelBackup("");
    expect(b.counts.customers).toBeGreaterThan(0);
    expect(b.counts).not.toHaveProperty("admin_sessions");
    expect(b.counts).not.toHaveProperty("login_codes");
    const all = [...entries(b.xlsx).values()].join("\n");
    expect(all).toContain("Test Customer");
    expect(all).not.toContain("abc123-secret");
    expect(all).not.toMatch(/password_hash|pin_hash/);
  });
  it("the full backup leaves the secret's history out too", async () => {
    const { gunzipSync } = await import("node:zlib");
    const { buildBackup } = await import("@/lib/backup");
    expect(gunzipSync((await buildBackup()).gz).toString()).not.toContain("abc123-secret");
  });
  it("only the tables chosen", async () => {
    const b = await buildExcelBackup("customers, orders, admin_sessions");
    expect(Object.keys(b.counts).sort()).toEqual(["customers", "orders"]);
    expect(excelTables("", ["a", "login_codes"])).toEqual(["a"]);
  });
  it("the route: 401, 403, 404 while Off; the Owner downloads; or it is emailed to the Owner", async () => {
    const req = new Request("http://x/api/admin/backup/excel");
    who.staff = null;
    expect((await GET(req)).status).toBe(401);
    who.staff = { userId: 2, role: "secretary" };
    expect((await GET(req)).status).toBe(403);
    who.staff = { userId: 1, role: "owner" };
    expect((await GET(req)).status).toBe(404);
    await set("excelBackupOn", true);
    const r = await GET(req);
    expect(r.status).toBe(200);
    expect(r.headers.get("Content-Disposition")).toMatch(/all-data-\d{4}-\d{2}-\d{2}\.xlsx/);
    process.env.ADMIN_EMAIL = "owner@example.com";
    await set("excelBackupVia", "email");
    expect((await GET(req)).status).toBe(200);
    expect(mail.sent).toEqual([{ to: "owner@example.com", files: [expect.stringMatching(/\.xlsx$/)] }]);
    await set("excelBackupOn", false);
  });
});
