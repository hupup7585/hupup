import { describe, expect, it, vi } from "vitest";

/* Deep check Nov 30 W: odd values sent to Admin actions give a plain answer, never a crash. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/auth", async (orig) => ({ ...(await orig<typeof import("@/lib/auth")>()), requireAdmin: async () => ({ userId: null, role: "owner" }), requireOwner: async () => ({ userId: null, role: "owner" }) }));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));

import { cardPaymentStatusAction, uploadExemptFileAction } from "@/app/admin/(app)/orders/actions";
import { resolveBilling } from "@/lib/billing-address";

describe("Deep check Nov 30 W: Admin odd values", () => {
  it("certificate upload with orderId 1e11", async () => {
    const f = new FormData();
    f.set("orderId", "1e11");
    f.set("file", new File([new Uint8Array([1, 2, 3])], "c.pdf", { type: "application/pdf" }));
    expect((await uploadExemptFileAction(f)).ok).toBe(false);
  });
  it("card status with a huge id", async () => {
    expect((await cardPaymentStatusAction(1e11)).paid).toBe(false);
  });
  it("a typed billing address with fields that are not text", () => {
    const r = resolveBilling({ choice: "typed", street: 5, city: {}, state: "NY", zip: 10950 } as never, null, null);
    expect("problem" in r).toBe(true);
  });
});
