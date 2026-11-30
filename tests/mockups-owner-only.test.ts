import { describe, expect, it, vi } from "vitest";

/*
 * Abraham, Nov 30, 2026, 12:46 AM ET: the sample pages are off the public site and behind the Owner sign-in at
 * /admin/mockups; signed out, or signed in without the Owner role, they are the normal not-found page; never indexed,
 * never in the sitemap; nothing deleted.
 */
const h = vi.hoisted(() => ({ staff: null as null | { role: string } }));
vi.mock("@/lib/auth", () => ({ currentStaff: async () => h.staff }));
vi.mock("next/navigation", () => ({
  notFound: () => {
    throw new Error("NEXT_NOT_FOUND");
  },
}));

import { existsSync, readFileSync } from "node:fs";
import { NextRequest } from "next/server";
import { middleware } from "@/middleware";
import MockupsLayout, { metadata } from "@/app/admin/mockups/layout";

const PAGES = ["logo", "service-area", "admin-export"];

describe("sample pages: Owner only (Abraham, Nov 30, 12:46 AM)", () => {
  it("moved, not deleted: the three pages are under /admin/mockups; the public /mockups addresses no longer exist", () => {
    for (const p of PAGES) {
      expect(existsSync(`src/app/admin/mockups/${p}/page.tsx`), p).toBe(true);
      expect(existsSync(`src/app/mockups/${p}/page.tsx`), p).toBe(false);
    }
    expect(existsSync("src/app/mockups")).toBe(false);
  });

  it("signed out: /admin/mockups/... is the not-found page (not the sign-in page)", async () => {
    for (const p of ["/admin/mockups", ...PAGES.map((x) => `/admin/mockups/${x}`)]) {
      const r = await middleware(new NextRequest(`https://hupup.example${p}`));
      expect(r.headers.get("x-middleware-rewrite"), p).toContain("/admin/mockups-not-found");
      expect(r.headers.get("location"), p).toBeNull();
    }
    // other Admin pages still go to sign-in
    expect((await middleware(new NextRequest("https://hupup.example/admin/orders"))).headers.get("location")).toContain("/admin/login");
  });

  it("signed in without the Owner role: not found; the Owner: the page opens", async () => {
    for (const role of ["office", "staff", "driver"]) {
      h.staff = { role };
      await expect(MockupsLayout({ children: "page" }), role).rejects.toThrow("NEXT_NOT_FOUND");
    }
    h.staff = null;
    await expect(MockupsLayout({ children: "page" })).rejects.toThrow("NEXT_NOT_FOUND");
    h.staff = { role: "owner" };
    expect(await MockupsLayout({ children: "page" })).toBe("page");
  });

  it("never indexed and never in the sitemap", () => {
    expect(metadata.robots).toMatchObject({ index: false, follow: false });
    expect(readFileSync("src/app/sitemap.ts", "utf8")).not.toContain("mockups");
    expect(readFileSync("src/app/robots.ts", "utf8")).toContain('"/admin"');
  });
});
