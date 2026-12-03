import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { NextRequest } from "next/server";
import { middleware } from "@/middleware";
import { posBlockedReason } from "@/lib/pos-blocked";

/* Book It fix (Abraham, Dec 2, 2026, 9:35 AM ET): on a device kept signed in, New booking showed "updating…" over and
   over and Book It never became clickable. Cause: the middleware renewed the kept sign-in cookie on every request,
   also on the form's server actions; a cookie on a server action's answer makes Next.js reload the page's data, the
   form got new props, its live total ran again, and so on forever. */
const kept = (init: { method?: string; action?: boolean }) =>
  new NextRequest("https://hupup.test/admin/pos", {
    method: init.method ?? "GET",
    headers: { cookie: "hup_admin=t0ken; hup_keep=1", ...(init.action ? { "next-action": "abc123" } : {}) },
  });

describe("Book It fix", () => {
  it("a server action never gets the kept sign-in cookie again (no page reload loop)", () => {
    const res = middleware(kept({ method: "POST", action: true }));
    expect(res.headers.get("set-cookie")).toBeNull();
    expect(middleware(kept({ method: "POST" })).headers.get("set-cookie")).toBeNull();
  });

  it("a page visit still renews the kept sign-in cookie (Keep this device signed in works as before)", () => {
    const set = middleware(kept({})).headers.get("set-cookie") ?? "";
    expect(set).toContain("hup_admin=t0ken");
    expect(set).toContain("hup_keep=1");
  });

  it("says why Book It cannot be pressed, and never because the total is loading", () => {
    const ok = { date: "2026-12-10", itemCount: 15000, checkOk: true, addressProblem: false, termsMissing: false };
    expect(posBlockedReason(ok)).toBeNull();
    expect(posBlockedReason({ ...ok, date: "" })).toBe("Choose a date.");
    expect(posBlockedReason({ ...ok, itemCount: 0 })).toBe("Choose at least one item.");
    expect(posBlockedReason({ ...ok, checkOk: false })).toMatch(/cannot be booked/);
    expect(posBlockedReason({ ...ok, addressProblem: true })).toMatch(/address cannot be priced/);
    expect(posBlockedReason({ ...ok, termsMissing: true })).toMatch(/Terms/);
  });

  it("the form: Book It is not held back by the live total, and the effects follow values, not objects", () => {
    const f = readFileSync("src/app/admin/(app)/pos/PosForm.tsx", "utf8");
    const button = f.slice(f.indexOf("data-pos-submit") - 200, f.indexOf("data-pos-submit"));
    expect(button).toContain("disabled={pending || Boolean(blockedWhy)}");
    expect(button).not.toContain("quoting");
    expect(f).toContain("data-pos-blocked-why");
    expect(f).toMatch(/\[date, qtyKey, form\.address, form\.phone, thuSun, isThursday, total, exempt\.on, setupOn, setupKey(, discKey)?\]/);
    expect(f).toMatch(/\[date, result, editResult, thuSun, editId\]/);
    expect(f).not.toMatch(/setupOn, props\.setup\]/);
  });
});
