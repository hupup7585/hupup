import { beforeEach, describe, expect, it, vi } from "vitest";

/* Audit Dec 3: the inquiry photo route itself (staff only, the photo key checked, never another file from storage). */
const state = { staff: null as null | { role: string }, allowed: false, got: [] as string[] };
vi.mock("@/lib/auth", () => ({ currentStaff: async () => state.staff }));
vi.mock("@/lib/staff-perms", () => ({ canAny: async () => state.allowed }));
vi.mock("@/lib/r2", () => ({
  r2Get: async (k: string) => {
    state.got.push(k);
    return { ok: true, body: new Uint8Array([1, 2, 3]) };
  },
}));

import { GET } from "@/app/api/admin/inquiry-photo/route";

const KEY = "inquiries/12/123e4567-e89b-12d3-a456-426614174000.png";
const get = (k: string) => GET(new Request(`http://x/api/admin/inquiry-photo?k=${encodeURIComponent(k)}`));

describe("inquiry photo route", () => {
  beforeEach(() => {
    state.staff = null;
    state.allowed = false;
    state.got = [];
  });
  it("signed out: 401; staff without Website Inquiries: 403; storage never read", async () => {
    expect((await get(KEY)).status).toBe(401);
    state.staff = { role: "delivery" };
    expect((await get(KEY)).status).toBe(403);
    expect(state.got).toEqual([]);
  });
  it("only an inquiry photo key opens: other storage files are refused", async () => {
    state.staff = { role: "secretary" };
    state.allowed = true;
    for (const bad of ["orders/1/x.png", "inquiries/12/../../secret.png", "inquiries/12/abc.png", `${KEY}.exe`, ""]) expect((await get(bad)).status, bad).toBe(404);
    expect(state.got).toEqual([]);
    const r = await get(KEY);
    expect(r.status).toBe(200);
    expect(r.headers.get("content-type")).toBe("image/png");
    expect(r.headers.get("cache-control")).toContain("private");
    expect(state.got).toEqual([KEY]);
  });
});
