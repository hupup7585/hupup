import { describe, expect, it, vi } from "vitest";

/* Website-First p9, p11, p12 (Books plan B5, N6, N7; Dec 3, 2026): the vendor accounts in use today, added once, Owner only. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import { addCurrentVendors, listPaidServices, CURRENT_VENDORS, PaidServiceError } from "@/lib/paid-services";

const owner = { role: "owner", userId: null };

describe("Books plan B5: vendor accounts in the paid services list", () => {
  it("only the Owner can add them", async () => {
    await expect(addCurrentVendors({ role: "secretary", userId: null })).rejects.toBeInstanceOf(PaidServiceError);
  });
  it("adds each once, as listed and not approved, with no price", async () => {
    const before = (await listPaidServices()).length;
    const added = await addCurrentVendors(owner);
    const names = (await listPaidServices()).map((r) => r.name);
    for (const v of ["Vercel", "Neon", "Twilio", "Resend", "Sola Payments", "Cloudflare", "Google Maps", "Domain renewal", "Xero", "TaxCloud"]) expect(names).toContain(v);
    expect(added.length).toBe(CURRENT_VENDORS.length);
    const rows = (await listPaidServices()).slice(before);
    expect(rows.every((r) => r.status === "listed" && r.price === "" && r.monthlyCents == null)).toBe(true);
    expect(await addCurrentVendors(owner)).toEqual([]);
    expect((await listPaidServices()).length).toBe(before + CURRENT_VENDORS.length);
  });
});
