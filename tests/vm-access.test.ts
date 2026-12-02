import { beforeEach, describe, expect, it, vi } from "vitest";

/* Staff voicemail access from any phone (Abraham, Nov 13, 2026): preview only, every line a draft. */

const h = vi.hoisted(() => ({
  session: { callSid: "CAvma", fromNumber: "+18455550199", orderId: null, data: {} as Record<string, unknown>, status: "in_progress", outcome: "browsing" },
  emails: [] as { to: string; subject: string; body: string }[],
}));
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/ivr/session", () => ({
  ensureSession: async () => h.session,
  getSession: async () => h.session,
  updateSession: async (_s: string, patch: Record<string, unknown> & { data?: Record<string, unknown> }) => Object.assign(h.session, { ...patch, data: { ...h.session.data, ...(patch.data ?? {}) } }),
}));
vi.mock("@/lib/ivr/prompts", async (orig) => ({ ...(await orig<typeof import("@/lib/ivr/prompts")>()), loadPromptOverrides: async () => ({}) }));
vi.mock("@/lib/notify", () => ({ sendSms: async () => ({ sent: true }), sendEmail: async (to: string, subject: string, body: string) => (h.emails.push({ to, subject, body }), { sent: true }) }));

import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { handleVoice } from "@/lib/ivr/flow";
import { PROMPTS } from "@/lib/ivr/prompts";
import { lineStatus } from "@/lib/prompt-status";
import { mainBox } from "@/lib/voicemail";
import { CALL_OUT_LIVE_APPROVED, VM_ACCESS_LIVE_APPROVED, callOutActive, callOutNumber, callbackNumber, setVmPin, vmAccessActive, vmLockedUntil } from "@/lib/vm-access";

const call = (action: string, body: Record<string, string> = {}, query = "") =>
  handleVoice({ action, query: new URLSearchParams(query), body: { CallSid: "CAvma", ...body }, callSid: "CAvma", from: "+18455550199" });
const redirect = (xml: string) => xml.match(/<Redirect method="POST">([^<]+)<\/Redirect>/)?.[1].replace("https://hupup.example/api/voice/", "").replace(/&amp;/g, "&");
const said = (xml: string) => [...xml.matchAll(/<Say [^>]*>([^<]+)<\/Say>/g)].map((m) => m[1].replace(/&apos;/g, "'"));
const log = async () => (await db.select().from(schema.vmAccessLog)).map((r) => r.result);

beforeEach(async () => {
  process.env.PUBLIC_BASE_URL = "https://hupup.example";
  process.env.ADMIN_EMAIL = "owner@example.com";
  h.session.data = {};
  h.emails = [];
  await db.delete(schema.vmAccessLog);
});

describe("where it runs, and the wording", () => {
  it("live (Abraham approved it, Nov 16, 2026); every line approved; calling out stays off on the live line", () => {
    expect(VM_ACCESS_LIVE_APPROVED).toBe(true);
    expect(vmAccessActive({ VERCEL_ENV: "production" })).toBe(true);
    expect(vmAccessActive({ VERCEL_ENV: "preview" })).toBe(true);
    expect(CALL_OUT_LIVE_APPROVED).toBe(false);
    expect(callOutActive({ VERCEL_ENV: "production" })).toBe(false);
    expect(callOutActive({ VERCEL_ENV: "preview" })).toBe(true);
    const keys = Object.keys(PROMPTS).filter((k) => k.startsWith("vma_")) as (keyof typeof PROMPTS)[];
    expect(keys.length).toBeGreaterThanOrEqual(10);
    for (const k of keys) expect(lineStatus(k, {}).status, k).not.toBe("Waiting for approval");
    expect(PROMPTS.vma_pin.text).toBe("Please enter your password.");
  });
  it("call-backs only to US and Canada numbers, never premium", () => {
    expect(callbackNumber("+18455550123")).toBe("+18455550123");
    expect(callbackNumber("+19005550123")).toBeNull();
    expect(callbackNumber("+442071234567")).toBeNull();
    expect(callbackNumber(null)).toBeNull();
  });
});

describe("getting in", () => {
  it("only the general voicemail (key 9): star 7 4 within 3 seconds per key asks for the password; never mentioned", async () => {
    const vm = await call("voicemail", {}, "x=9");
    expect(vm).toMatch(/<Gather [^>]*numDigits="3"[^>]*action="https:\/\/hupup\.example\/api\/voice\/vm-greeting-key\?x=9/);
    expect(vm).toMatch(/<Gather [^>]*timeout="3"/);
    expect(vm).toMatch(/<Gather [^>]*finishOnKey="#"/);
    expect(said(vm).join(" ")).not.toMatch(/PIN|password|7|seven/i);
    expect(redirect(await call("vm-greeting-key", { Digits: "*74" }, "x=9"))).toBe("vm-start") // Nov 23, 2026: the full voicemail;
    // other boxes: no staff access at all
    expect(await call("vm-greeting-key", { Digits: "*74" }, "x=5")).not.toContain("vma-pin");
  });
  it("Nov 19, 2026: pound (or the greeting ending) goes to the tone; any other key is not a choice: the greeting starts over, no wrong-key line", async () => {
    for (const x of ["9", "5"]) {
      expect(await call("vm-greeting-key", { Digits: "" }, `x=${x}`)).toContain("<Record");
      for (const d of ["*", "*7", "5", "74"]) {
        const xml = await call("vm-greeting-key", { Digits: d }, `x=${x}`);
        expect(said(xml).join(" "), d).not.toContain("not a valid selection");
        expect(xml, d).toMatch(/<Gather [^>]*vm-greeting-key\?x=\d&amp;n=1/);
        expect(xml, d).toContain("<Record"); // the tone follows when the greeting ends
      }
      // after 3 replays: the tone
      expect(await call("vm-greeting-key", { Digits: "5" }, `x=${x}&n=3`)).not.toContain("<Gather");
    }
  });
  it("Hotline A item 27 (Dec 1, 2026; cleanup Dec 2): the old staff-access steps are gone, their hand-offs too; the charge and call-out steps go straight back to the full voicemail", async () => {
    const prev = process.env.VERCEL_ENV;
    process.env.VERCEL_ENV = "production"; // calling out off: vma-out hands straight back
    try {
      h.session.data = {};
      expect(redirect(await call("vma-out"))).toBe("vm-start"); // not signed in on this call: the full voicemail's sign-in
      h.session.data = { vmaOk: 1 };
      expect(redirect(await call("vma-out"))).toBe("vm-start"); // signed in, no own box: the sign-in, as vma-box did
      h.session.data = { vmaOk: 1, vmMine: 1 };
      expect(redirect(await call("vma-out"))).toBe("vm-main?s=1"); // the own box menu, as vma-box did
    } finally {
      process.env.VERCEL_ENV = prev;
    }
    const { readFileSync } = await import("node:fs");
    const flow = readFileSync("src/lib/ivr/flow.ts", "utf8");
    for (const gone of ["vma-pin", "vma-box", "vma-pin-check", "vma-box-choice", "vma-play", "vma-options", "vma-choice", "vma-newpin", "vma-charge-amount", "vma-charge-confirm"]) {
      expect(flow).not.toMatch(new RegExp(`"${gone}"\\(ctx`));
      expect(flow).not.toContain(`back(vr, "${gone}"`);
      expect(flow).not.toContain(`url("${gone}"`);
    }
    expect(flow).not.toContain("checkVmPin"); // the shared password's 1234 default can never sign in by phone again
  });
  it("PIN stored hashed (the shared staff password kept for Admin)", async () => {
    await setVmPin("4821", null);
    const [row] = await db.select().from(schema.appSettings).where(eq(schema.appSettings.key, "vm_access_pin_hash"));
    expect(String(row.value)).not.toContain("4821");
  });
});

describe("on the live line (Abraham, Nov 16, 2026): calling out stays off until he approves the price", () => {
  it("key 0 (call out) is not offered on the live line: the call-out steps hand back without dialing", async () => {
    const prev = process.env.VERCEL_ENV;
    process.env.VERCEL_ENV = "production";
    try {
      h.session.data = { vmaOk: 1 };
      expect(redirect(await call("vma-out"))).toBe("vm-start"); // back to the full voicemail (no own box on this call)
      expect(await call("vma-out-dial", { Digits: "8455550123" })).not.toContain("<Dial");
    } finally {
      process.env.VERCEL_ENV = prev;
    }
  });
  it("custom charge (Abraham, Nov 24, 2026): no amount on our line and no hold line; the optional order number, then Sola", async () => {
    h.session.data = { vmaOk: 1 };
    const x = await call("vma-charge-go", { Digits: "" });
    expect(said(x).join(" ")).not.toMatch(/All card information|You entered|dollars and/);
    expect(x).toContain("<Dial");
    expect(x).toContain("vma-charge-done");
  });

});

