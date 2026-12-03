import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/* Other bug 1 (Hark for Abraham, Dec 1, 2026): a missing or mismatched info@ inbound secret fails loudly and shows in Admin. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import { readFileSync } from "node:fs";
import { db, schema } from "@/lib/db";
import { INBOUND_REFUSED_ACTION, inboundEmailHealth, resetInboundRefusalMemory, inboundSecretProblem, inboundSecretSource, recordInboundRefusal } from "@/lib/inbound-email-health";
import { inboundEmailSecret } from "@/lib/signed-link";
import { POST as inboundRaw } from "@/app/api/email/inbound-raw/route";
import { POST as inboundCatalog } from "@/app/api/email/inbound/route";
import { eq, sql } from "drizzle-orm";

const saved = { i: process.env.INBOUND_EMAIL_SECRET, a: process.env.AUTH_SECRET };
const restore = (k: "INBOUND_EMAIL_SECRET" | "AUTH_SECRET", v: string | undefined) => (v === undefined ? delete process.env[k] : (process.env[k] = v));
let errors: string[] = [];
beforeEach(async () => {
  errors = [];
  resetInboundRefusalMemory();
  vi.spyOn(console, "error").mockImplementation((...a: unknown[]) => void errors.push(a.join(" ")));
  await db.execute(sql`TRUNCATE audit_log`); // Books deep check B-19: the activity log refuses DELETE; this test DB is emptied instead
});
afterEach(() => {
  vi.restoreAllMocks();
  restore("INBOUND_EMAIL_SECRET", saved.i);
  restore("AUTH_SECRET", saved.a);
});
const refusals = () => db.select().from(schema.auditLog).where(eq(schema.auditLog.action, INBOUND_REFUSED_ACTION));

describe("where the inbound secret comes from", () => {
  it("set in Vercel, made from AUTH_SECRET, or missing", () => {
    expect(inboundSecretSource({ INBOUND_EMAIL_SECRET: "x", AUTH_SECRET: "y" })).toBe("set");
    expect(inboundSecretSource({ AUTH_SECRET: "y" })).toBe("derived");
    expect(inboundSecretSource({})).toBe("missing");
  });
  it("tells missing from mismatch", () => {
    expect(inboundSecretProblem("anything", {})).toBe("missing");
    expect(inboundSecretProblem(null, { INBOUND_EMAIL_SECRET: "s" })).toBe("mismatch");
    expect(inboundSecretProblem("wrong", { INBOUND_EMAIL_SECRET: "s" })).toBe("mismatch");
    expect(inboundSecretProblem("s", { INBOUND_EMAIL_SECRET: "s" })).toBeNull();
    const env = { AUTH_SECRET: "auth" };
    expect(inboundSecretProblem(inboundEmailSecret(env), env)).toBeNull();
  });
});

describe("a refused inbound request fails loudly", () => {
  it("both routes log an error, keep it in the activity log and return 403 on a wrong secret", async () => {
    process.env.INBOUND_EMAIL_SECRET = "worker-secret";
    const raw = await inboundRaw(new Request("https://hupup.example/api/email/inbound-raw?id=a&i=0&n=1", { method: "POST", body: "x", headers: { "x-inbound-secret": "nope" } }));
    expect(raw.status).toBe(403);
    const cat = await inboundCatalog(new Request("https://hupup.example/api/email/inbound", { method: "POST", body: "{}" }));
    expect(cat.status).toBe(403);
    expect(errors.some((e) => e.includes("REFUSED at /api/email/inbound-raw") && e.includes("wrong secret"))).toBe(true);
    expect(errors.some((e) => e.includes("REFUSED at /api/email/inbound:") && e.includes("no secret header sent"))).toBe(true);
    expect(errors.join("\n")).not.toContain("worker-secret"); // the secret itself is never logged
    const rows = await refusals();
    expect(rows).toHaveLength(1); // the same reason is kept once per 10 minutes
    expect(rows[0].after).toMatchObject({ reason: "mismatch" });
  });
  it("logs a missing site secret as missing", async () => {
    delete process.env.INBOUND_EMAIL_SECRET;
    delete process.env.AUTH_SECRET;
    const res = await inboundRaw(new Request("https://hupup.example/api/email/inbound-raw?id=a&i=0&n=1", { method: "POST", body: "x", headers: { "x-inbound-secret": "x" } }));
    expect(res.status).toBe(403);
    expect(errors.some((e) => e.includes("the site has no inbound secret"))).toBe(true);
    expect((await refusals())[0].after).toMatchObject({ reason: "missing" });
  });
  it("records a later refusal again after 10 minutes", async () => {
    const t = new Date("2026-12-01T15:00:00Z");
    await recordInboundRefusal("/api/email/inbound-raw", "mismatch", true, t);
    await recordInboundRefusal("/api/email/inbound-raw", "mismatch", true, new Date(t.getTime() + 11 * 60 * 1000));
    expect(await refusals()).toHaveLength(2);
  });
});

describe("a flood of refused requests does not wake the database each time", () => {
  it("within 10 minutes a repeat refusal is logged but never reads or writes the database", async () => {
    const t = new Date("2026-12-01T16:00:00Z");
    await recordInboundRefusal("/api/email/inbound-raw", "mismatch", true, t);
    const select = vi.spyOn(db, "select");
    const insert = vi.spyOn(db, "insert");
    for (let i = 1; i <= 50; i++) await recordInboundRefusal("/api/email/inbound-raw", "mismatch", true, new Date(t.getTime() + i * 1000));
    expect(select).not.toHaveBeenCalled();
    expect(insert).not.toHaveBeenCalled();
    expect(errors.filter((e) => e.includes("REFUSED"))).toHaveLength(51); // still logged loudly every time
    expect(await refusals()).toHaveLength(1);
  });
});

describe("Admin > Inbox shows it", () => {
  it("warns when the secret is missing", async () => {
    const h = await inboundEmailHealth({});
    expect(h.source).toBe("missing");
    expect(h.warning).toContain("inbound email secret is missing");
  });
  it("warns after a refusal with no email received since, and clears once mail gets through", async () => {
    const now = new Date();
    expect((await inboundEmailHealth({ AUTH_SECRET: "a" }, now)).warning).toBeNull();
    await recordInboundRefusal("/api/email/inbound-raw", "mismatch", true, new Date(now.getTime() - 60_000));
    const h = await inboundEmailHealth({ AUTH_SECRET: "a" }, now);
    expect(h.lastRefusedReason).toBe("mismatch");
    expect(h.warning).toContain("does not match");
    expect(h.warning).toContain("INBOUND_EMAIL_SECRET is not set in Vercel");
    await db.insert(schema.inboxEmails).values({ fromAddress: "a@example.com", receivedAt: now });
    expect((await inboundEmailHealth({ AUTH_SECRET: "a" }, now)).warning).toBeNull();
  });
  it("the Inbox page renders the warning", () => {
    const src = readFileSync("src/app/admin/(app)/inbox/page.tsx", "utf8");
    expect(src).toContain("inboundEmailHealth()");
    expect(src).toContain("health.warning &&");
  });
});

describe("Admin > System status shows the real info@ state", () => {
  it("not active with the reason until an email gets through; active once one did", async () => {
    const { blockers } = await import("@/lib/system-status");
    await db.delete(schema.inboxEmails);
    const env = { AUTH_SECRET: "a" };
    const before = (await blockers(env)).find((b) => b.key === "info-catalog")!;
    expect(before.active).toBe(false);
    expect(before.reason).toContain("Send to a Worker");
    expect(before.reason).toContain("INBOUND_EMAIL_SECRET is not set in Vercel");
    expect(before.reason).not.toContain("approve the reply wording");
    expect((await blockers({})).find((b) => b.key === "info-catalog")!.reason).toContain("inbound email secret is missing");
    await db.insert(schema.inboxEmails).values({ fromAddress: "a@example.com" });
    expect((await blockers(env)).find((b) => b.key === "info-catalog")!.active).toBe(true);
  });
});
