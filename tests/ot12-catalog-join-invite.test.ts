import { beforeAll, describe, expect, it, vi } from "vitest";

/* OT-12 (deep check, Dec 3, 2026): where the JOIN invite goes with the catalog text (catalogJoinInvite, "none" by
   default). Once per number; never to STOP numbers. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import { db, schema } from "@/lib/db";
import { sendCatalogMessages } from "@/lib/catalog-send";
import { catalogInviteMode } from "@/lib/catalog-join-invite";
import { JOIN_INVITE_APPROVED } from "@/lib/join-invite";
import { SETTING_DEFAULTS, clearSettingsCache, saveSetting } from "@/lib/settings";
import { configDef, validateConfig } from "@/lib/config-registry";

const items = [1, 2].map((i) => ({ photo: `/api/catalog-photo/catalog/text/p${i}.jpg`, text: `Picture ${i}` }));
const mode = async (m: string) => (await saveSetting("catalogJoinInvite", m), clearSettingsCache());
const run = async (to: string) => {
  const sent: string[] = [];
  await sendCatalogMessages("Here is our catalog", async (body) => (sent.push(body), { sent: true }), { to });
  return sent;
};

beforeAll(async () => {
  process.env.PUBLIC_BASE_URL = "https://hupup.example";
  await saveSetting("catalogTextItems", JSON.stringify(items));
  clearSettingsCache();
});

describe("JOIN invite with the catalog", () => {
  it("none (default) = today: no invite", async () => {
    expect(SETTING_DEFAULTS.catalogJoinInvite).toBe("none");
    expect(await run("+18455550101")).toEqual(["Here is our catalog", "Picture 1", "Picture 2"]);
    expect(catalogInviteMode("other")).toBe("none");
  });
  it("appended: the approved words at the end of the first text, once per number", async () => {
    await mode("appended");
    const a = await run("+18455550102");
    expect(a[0]).toBe(`Here is our catalog\n\n${JOIN_INVITE_APPROVED}`);
    expect((await run("+18455550102"))[0]).toBe("Here is our catalog");
  });
  it("separate: its own text after the catalog, once per number", async () => {
    await mode("separate");
    expect(await run("+18455550103")).toEqual(["Here is our catalog", "Picture 1", "Picture 2", JOIN_INVITE_APPROVED]);
    expect(await run("+18455550103")).toHaveLength(3);
    expect(await run("(845) 555-0103")).toHaveLength(3); // the same number written another way
  });
  it("never to a number that sent STOP or already joined", async () => {
    await db.insert(schema.customers).values([{ name: "A", phone: "+18455550104", smsOptOut: true }, { name: "B", phone: "+18455550105", marketingOptIn: true }] as never);
    expect(await run("+18455550104")).toHaveLength(3);
    expect(await run("+18455550105")).toHaveLength(3);
  });
  it("after_order: nothing with the catalog; only the four choices are accepted", async () => {
    await mode("after_order");
    expect(await run("+18455550106")).toHaveLength(3);
    expect(validateConfig(configDef("catalogJoinInvite")!, "separate").ok).toBe(true);
    expect(validateConfig(configDef("catalogJoinInvite")!, "always").ok).toBe(false);
    await mode("none");
  });
});
