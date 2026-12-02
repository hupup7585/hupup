import { describe, expect, it, vi } from "vitest";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";

/* Deep audit (Dec 1, 2026), the Z24 rule (deep check Nov 30 03:00) for every Admin server action: an id from the
   browser is checked (isDbId: a whole number the database can hold) before it reaches the database, so a crafted id
   (2147483648, 1e20, -1, 1.5) gets the action's normal "not found" answer instead of an error page. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));
vi.mock("next/navigation", () => ({ redirect: (u: string) => { throw new Error(`REDIRECT ${u}`); } }));
vi.mock("@/lib/auth", async (orig) => ({ ...(await orig<typeof import("@/lib/auth")>()), requireOwner: async () => ({ userId: null, role: "owner", name: "Owner" }), requireAdmin: async () => ({ userId: null, role: "owner", name: "Owner" }), requireStaff: async () => ({ userId: null, role: "owner", name: "Owner" }) }));

const files = (d: string): string[] => readdirSync(d).flatMap((f) => (statSync(join(d, f)).isDirectory() ? files(join(d, f)) : /\.ts$/.test(f) ? [join(d, f)] : []));
// widened Dec 1, 2026 (deep audit): any first argument named …Id (emailId, keepId, …)
const ID_ARG = /^export async function (\w+)\((\w*Id|id)\b[^)]*: number/;
// Phone Line's section (posted as a FOR line): the prompt version actions
const NOT_ADMIN = ["phone/prompts/actions.ts"];

describe("every Admin server action checks an id from the browser first", () => {
  it("no action takes a numeric id without a whole-number check", () => {
    const missing: string[] = [];
    for (const f of files("src/app/admin")) {
      const s = readFileSync(f, "utf8");
      if (!s.slice(0, 200).includes('"use server"') || NOT_ADMIN.some((n) => f.endsWith(n))) continue;
      for (const part of s.split(/(?=^export async function )/m).slice(1)) {
        const m = ID_ARG.exec(part);
        const body = part.slice(0, part.search(/^}/m) + 1);
        if (m && !/isDbId|Number\.isInteger|isInteger\(/.test(body)) missing.push(`${f}: ${m[1]}`);
      }
    }
    expect(missing, missing.join("\n")).toEqual([]);
  });
  it("a crafted id gets the normal answer, not an error", async () => {
    const { updateCatalogServiceAction } = await import("@/app/admin/(app)/services/actions");
    const { setActiveAction } = await import("@/app/admin/(app)/staff/actions");
    const { removeServiceAction } = await import("@/app/admin/(app)/orders/[id]/services-actions");
    for (const bad of [2147483648, 1e20, -1, 1.5]) {
      expect(await updateCatalogServiceAction(bad, { name: "X", price: "1", taxable: true, active: true })).toEqual({ ok: false, message: "Service not found." });
      expect(await setActiveAction(bad, false)).toEqual({ ok: false, message: "Staff member not found." });
      expect(await removeServiceAction(1, bad)).toEqual({ ok: false, message: "Service not found on this order." });
      const { sendReplyAction } = await import("@/app/admin/(app)/inbox/actions");
      expect(await sendReplyAction(bad, "Hi", [])).toEqual({ ok: false, message: "Email not found." });
      expect(await sendReplyAction(1, "Hi", [bad])).toEqual({ ok: false, message: "Email not found." });
      const { assignDriversAction } = await import("@/app/admin/(app)/orders/[id]/driver-actions");
      await expect(assignDriversAction(bad, new FormData())).rejects.toThrow("REDIRECT /admin/orders");
    }
  });
});

describe("ids read from a form are checked too (deep audit, Dec 1, 2026)", () => {
  it("every Number(form.get(\"…id\")) in an Admin action is checked, or inside a try that answers in words", () => {
    const missing: string[] = [];
    for (const f of files("src/app/admin")) {
      const s = readFileSync(f, "utf8");
      if (!s.slice(0, 200).includes('"use server"') || NOT_ADMIN.some((n) => f.endsWith(n))) continue;
      const lines = s.split("\n");
      lines.forEach((l, i) => {
        if (!/Number\((form|f|fd|formData)\.get\("(id|orderId|userId|taskId|unitId|boxId|categoryId)"\)\)/.test(l)) return;
        const near = lines.slice(Math.max(0, i - 2), i + 6).join("\n");
        const before = lines.slice(Math.max(0, i - 25), i).join("\n");
        // inside a try: the nearest "try {" above comes after the nearest "} catch" above
        const inTry = before.lastIndexOf("try {") > before.lastIndexOf("} catch");
        if (!/isDbId|isInteger/.test(near) && !inTry) missing.push(`${f}:${i + 1}`);
      });
    }
    expect(missing, missing.join("\n")).toEqual([]);
  });
});
