import { describe, expect, it, vi } from "vitest";
import { gunzipSync } from "node:zlib";

/* Deep check Nov 29, 2026 S33: the weekly backup left out secret columns by name, but the API Keys page password hash and
 * the voicemail access PIN hash are kept as settings (column "value"), so they went into every backup. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
import { db, schema } from "@/lib/db";
import { buildBackup, SECRET_SETTING } from "@/lib/backup";
import { SETTING_DEFAULTS } from "@/lib/settings";

describe("deep check Nov 29 S33: secrets kept as settings are not in the backup", () => {
  it("the two hash settings are left out; an ordinary setting is kept", async () => {
    await db.insert(schema.appSettings).values([
      { key: "api_keys_page_password", value: "$2a$12$abcdefghijklmnopqrstuv" },
      { key: "vm_access_pin_hash", value: "$2a$12$zyxwvutsrqponmlkjihgfe" },
      { key: "phoneCutoffMinutes", value: 15 },
    ] as never);
    const b = await buildBackup();
    const json = JSON.parse(gunzipSync(b.gz).toString("utf8"));
    const rows = json.tables.app_settings as { key: string; value?: unknown }[];
    expect(rows.find((r) => r.key === "api_keys_page_password")?.value).toBeUndefined();
    expect(rows.find((r) => r.key === "vm_access_pin_hash")?.value).toBeUndefined();
    expect(rows.find((r) => r.key === "phoneCutoffMinutes")?.value).toBe(15);
    expect(JSON.stringify(json)).not.toContain("$2a$12$");
  });
  it("no ordinary setting is taken for a secret", () => {
    // decided item A35: authAppSecrets holds the encrypted authenticator keys, a real secret kept out of the backup
    // Recording Studio item 36 (Dec 4, 2026): studioPhonePin is the Record by Phone PIN, a real secret kept out too
    const REAL = ["authAppSecrets", "studioPhonePin"];
    expect(Object.keys(SETTING_DEFAULTS).filter((k) => SECRET_SETTING.test(k) && !REAL.includes(k))).toEqual([]);
    for (const k of REAL) expect(SECRET_SETTING.test(k), k).toBe(true);
  });
});
