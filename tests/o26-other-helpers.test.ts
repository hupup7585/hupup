import { beforeAll, describe, expect, it, vi } from "vitest";

/* O26 audit sweep, Other section (Dec 3, 2026): the helpers the sweep counts as recording really write the audit log,
 * and the two actions listed as "not a change" change nothing shared. */
const h = vi.hoisted(() => ({ cookies: new Map<string, string>() }));
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("next/headers", () => ({
  headers: async () => new Headers({ "x-forwarded-for": "1.2.3.4", "user-agent": "UA" }),
  cookies: async () => ({ set: (k: string, v: string) => h.cookies.set(k, v), get: (k: string) => (h.cookies.has(k) ? { value: h.cookies.get(k) } : undefined), delete: (k: string) => h.cookies.delete(k) }),
}));
vi.mock("next/navigation", () => ({ redirect: (u: string) => { throw new Error(`REDIRECT ${u}`); } }));
vi.mock("@/lib/notify", () => ({ sendEmail: async () => ({ sent: true }), sendSms: async () => ({ sent: true }) }));

import { readFileSync } from "node:fs";
import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { hashPassword, passwordLogin, sendLoginCode, sendLoginEmailCode, setOwnPassword } from "@/lib/auth";
import { taskAudit } from "@/lib/tasks";
import { NOT_A_CHANGE } from "../scripts/audit-sweep";

const PW = "correct horse battery";
const actions = async (a: string) => db.select().from(schema.auditLog).where(eq(schema.auditLog.action, a));
const body = (file: string, name: string) => {
  const src = readFileSync(file, "utf8");
  const i = src.indexOf(`export async function ${name}(`);
  expect(i, `${name} in ${file}`).toBeGreaterThan(-1);
  const j = src.indexOf("\nexport ", i + 10);
  return src.slice(i, j === -1 ? undefined : j);
};

beforeAll(async () => {
  process.env.ADMIN_PHONE = "+18457777585";
  process.env.AUTH_SECRET = "test-secret-that-is-long-enough-123";
  await db.insert(schema.adminUsers).values({ name: "Sweep Test", phone: "+18457770126", email: "sweep@example.com", role: "secretary", active: true, passwordHash: await hashPassword(PW) });
});

describe("O26: Other's recording helpers write the audit log", () => {
  it("taskAudit, with before and after; a project edit passes the values from before", async () => {
    await taskAudit(7, "project-3", "project_updated", { name: "New" }, { name: "Old" });
    expect((await actions("task.project_updated"))[0]).toMatchObject({ userId: 7, entityId: "project-3", after: { name: "New" }, before: { name: "Old" } });
    expect(body("src/app/admin/tasks/actions.ts", "saveProjectAction")).toMatch(/"project_updated", v, old \?/);
  });
  it("sending a sign-in code by text or email", async () => {
    await sendLoginCode("(845) 777-0126");
    expect(await actions("login.code_sent")).toHaveLength(1);
    await sendLoginEmailCode("(845) 777-0126");
    expect((await actions("login.email_code_sent")).length + (await actions("login.email_code_refused")).length).toBe(1);
  });
  it("changing your own password", async () => {
    expect((await passwordLogin("(845) 777-0126", PW, false)).ok).toBe(true);
    expect((await setOwnPassword(PW, "a brand new long password")).ok).toBe(true);
    expect(await actions("account.password_changed")).toHaveLength(1);
  });
  it("an old Sola sale recorded by hand", () => {
    expect(body("src/lib/sola-sweep.ts", "recordOldSolaSale")).toContain('action: "sola.old_sale_recorded"');
  });
  it("the two 'not a change' actions write nothing shared", () => {
    expect([...NOT_A_CHANGE].sort()).toEqual(["account/actions.ts setSignInWayAction", "pos/actions.ts directorySuggestAction"]);
    const way = body("src/app/admin/(app)/account/actions.ts", "setSignInWayAction");
    expect(way).toContain('cookies()).set("hup_signin_way"');
    expect(way).not.toMatch(/\.insert\(|\.update\(|\.delete\(|saveSetting/);
    expect(body("src/app/admin/(app)/pos/actions.ts", "directorySuggestAction")).not.toMatch(/\.insert\(|\.update\(|\.delete\(|saveSetting/);
  });
});
