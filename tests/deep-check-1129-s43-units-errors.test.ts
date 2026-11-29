import { describe, expect, it, vi } from "vitest";

/* Deep check Nov 29, 2026 S43: Units actions show the units code's own messages as written, but a database error never
 * shows its raw text on the screen. */
const h = vi.hoisted(() => ({ to: "", fail: "" }));
vi.mock("@/lib/auth", () => ({ requireAdmin: async () => ({ userId: 1, role: "owner" }) }));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));
vi.mock("next/navigation", () => ({ redirect: (to: string) => { h.to = to; throw new Error("NEXT_REDIRECT"); } }));
vi.mock("@/lib/units", async (orig) => ({
  ...(await orig<typeof import("@/lib/units")>()),
  setUnitStatus: async () => { throw new Error(h.fail); },
}));
import { unitStatusAction } from "@/app/admin/(app)/units/actions";

const fd = () => {
  const f = new FormData();
  f.set("status", "maintenance");
  f.set("unitId", "1");
  f.set("reason", "x");
  return f;
};
const shown = () => decodeURIComponent(new URLSearchParams(h.to.split("?")[1]).get("msg") ?? h.to);

describe("deep check Nov 29 S43: Units error messages", () => {
  it("a database error: a plain message, never the raw query", async () => {
    h.fail = 'Failed query: update "equipment_units" set "status" = $1 where "id" = $2';
    await expect(unitStatusAction(fd())).rejects.toThrow("NEXT_REDIRECT");
    expect(h.to).not.toContain("equipment_units");
    expect(h.to).not.toContain("Failed");
  });
  it("the units code's own message shows as written", async () => {
    h.fail = "Please give a reason.";
    await expect(unitStatusAction(fd())).rejects.toThrow("NEXT_REDIRECT");
    expect(shown() + h.to).toMatch(/Please(\+|%20| )give/);
  });
});
