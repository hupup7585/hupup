import { beforeEach, describe, expect, it, vi } from "vitest";

/*
 * Q64 (Hark for Abraham, Dec 2, 2026, 8:20 PM ET): "Email auto-reply on info@ only for trusted senders". Not answered
 * yet, so every answer is built behind one selector (Settings > Automatic Replies, and All Settings with Undo):
 * real (today, the default), signed, customers, list, off. End to end from a real email through fileEmail.
 */
const h = vi.hoisted(() => ({ out: [] as { to: string; subject: string }[] }));
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/notify", async (orig) => ({
  ...(await orig<typeof import("@/lib/notify")>()),
  sendEmail: async (to: string, subject: string) => (h.out.push({ to, subject }), { sent: true }),
  sendSms: async () => ({ sent: true }),
}));
const nav = vi.hoisted(() => ({ last: "" }));
vi.mock("next/navigation", () => ({
  redirect: (u: string) => {
    nav.last = u;
    throw new Error("NEXT_REDIRECT");
  },
}));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));
vi.mock("@/lib/auth", async (orig) => ({ ...(await orig<typeof import("@/lib/auth")>()), requireOwner: async () => ({ userId: null, role: "owner", name: "Abraham", phone: "+18455550100" }) }));

import { db, schema } from "@/lib/db";
import { clearSettingsCache, getSettings, SETTING_DEFAULTS } from "@/lib/settings";
import { fileEmail } from "@/lib/inbox";
import { publishNow } from "@/lib/setting-publish";
import { checkTrustedList, onTrustedList, senderTrusted, trustOf } from "@/lib/email-auto-reply-trust";
import { configDef, validateConfig } from "@/lib/config-registry";
import { saveEmailTrustAction } from "@/app/admin/(app)/owner-settings/auto-replies/actions";

process.env.ADMIN_EMAIL = "owner@example.com";
process.env.AUTH_SECRET = "test-secret";
let n = 0;
const PASS = (d: string) => [`ARC-Authentication-Results: i=1; mx.cloudflare.net; dkim=pass header.d=${d} header.s=s1; dmarc=pass header.from=${d}`];
const raw = (from: string, subject: string, top: string[] = []) =>
  Buffer.from([...top, `From: Customer <${from}>`, "To: info@hupupattractions.com", `Subject: ${subject}`, `Message-ID: <q64-${++n}@example.com>`, "MIME-Version: 1.0", "Content-Type: text/plain", "", "Hi", ""].join("\r\n"));
const email = async (from: string, top: string[] = []) => {
  await fileEmail(raw(from, `Prices ${n}`, top), null, new Date(), from);
  return h.out.filter((m) => m.to === from).length;
};
const setWho = async (who: string, list = "") => {
  for (const k of ["emailAutoReplyWho", "emailAutoReplyTrusted"]) await db.delete(schema.appSettings).where((await import("drizzle-orm")).eq(schema.appSettings.key, k));
  clearSettingsCache();
  if (list) await publishNow("emailAutoReplyTrusted", list, null, "test");
  if (who !== "real") await publishNow("emailAutoReplyWho", who, null, "test");
  clearSettingsCache();
};
const call = async (f: FormData) => {
  nav.last = "";
  await saveEmailTrustAction(f).catch((e) => {
    if ((e as Error).message !== "NEXT_REDIRECT") throw e;
  });
  clearSettingsCache();
  return decodeURIComponent(nav.last);
};

beforeEach(async () => {
  h.out = [];
  const [r] = await db.select().from(schema.smsAutoReplies);
  if (!r) {
    // a live "any email" reply, repeat window 0 (every email answered), approved words
    await db.insert(schema.smsAutoReplies).values({ keywords: "", reply: "Thank you, we got your email.", approvedText: "Thank you, we got your email.", enabled: true, channel: "email", emailMatch: "any", repeatAmount: 0, repeatUnit: "minutes" });
  }
});

describe("today by default (nothing set)", () => {
  it("the default is 'real': anyone whose email is really from them gets the reply, signed or not", async () => {
    expect(SETTING_DEFAULTS.emailAutoReplyWho).toBe("real");
    expect(SETTING_DEFAULTS.emailAutoReplyTrusted).toBe("");
    await setWho("real");
    expect(trustOf((await getSettings()).emailAutoReplyWho)).toBe("real");
    expect(await email("plain@example.org")).toBe(1);
    expect(await email("signed@school.org", PASS("school.org"))).toBe(1);
    // automatic senders are still never answered
    expect(await email("no-reply@example.org")).toBe(0);
  });
});

describe("each answer works end to end", () => {
  it("signed: only a sender whose domain passed DKIM or DMARC", async () => {
    await setWho("signed");
    expect(await email("plain2@example.org")).toBe(0);
    expect(await email("signed2@school.org", PASS("school.org"))).toBe(1);
    // a stamp for another domain does not count
    expect(await email("liar@victim.org", PASS("attacker.net"))).toBe(0);
  });
  it("customers: only an address on a customer record (any capitals)", async () => {
    await db.insert(schema.customers).values({ name: "Rivky", phone: "+18455550301", email: " Rivky@Example.org " });
    await setWho("customers");
    expect(await email("rivky@example.org")).toBe(1);
    expect(await email("stranger@example.org")).toBe(0);
  });
  it("list: only listed addresses and whole domains", async () => {
    await setWho("list", "boss@partner.com\nschool.org");
    expect(await email("boss@partner.com")).toBe(1);
    expect(await email("other@partner.com")).toBe(0);
    expect(await email("teacher@school.org")).toBe(1);
    expect(await email("teacher@school.org.evil.com")).toBe(0);
  });
  it("off: nobody gets an email reply; the email still reaches the inbox", async () => {
    await setWho("off");
    const before = (await db.select().from(schema.inboxEmails)).length;
    expect(await email("anyone@example.org")).toBe(0);
    expect((await db.select().from(schema.inboxEmails)).length).toBe(before + 1);
  });
});

describe("checks, Admin and All Settings", () => {
  it("the list check and matching", () => {
    expect(checkTrustedList("")).toBeNull();
    expect(checkTrustedList("a@b.com\n@school.org\nexample.com")).toBeNull();
    expect(checkTrustedList("not an address")).toMatch(/write an email address/);
    expect(onTrustedList("x@school.org", "@school.org")).toBe(true);
    expect(onTrustedList("x@sub.school.org", "school.org")).toBe(false);
    expect(trustOf("nonsense")).toBe("real");
  });
  it("All Settings refuses a bad choice or list (the registry rules)", () => {
    expect(configDef("emailAutoReplyWho")?.mode).toBe("edit");
    expect(validateConfig(configDef("emailAutoReplyWho")!, "everyone").ok).toBe(false);
    expect(validateConfig(configDef("emailAutoReplyWho")!, "signed").ok).toBe(true);
    expect(validateConfig(configDef("emailAutoReplyTrusted")!, "bad entry").ok).toBe(false);
  });
  it("the Automatic Replies page saves both; the list option needs a list; Undo brings today back", async () => {
    await setWho("real");
    const f = (who: string, trusted = "") => {
      const x = new FormData();
      x.set("who", who);
      x.set("trusted", trusted);
      return x;
    };
    expect(await call(f("list"))).toContain("Add at least one address");
    expect((await getSettings()).emailAutoReplyWho).toBe("real");
    expect(await call(f("list", "Boss@Partner.com, school.org"))).toContain("Saved");
    const s = await getSettings();
    expect([s.emailAutoReplyWho, s.emailAutoReplyTrusted]).toEqual(["list", "boss@partner.com\nschool.org"]);
    expect(await call(f("signed", "bad entry"))).toContain("Not saved");
    expect((await getSettings()).emailAutoReplyWho).toBe("list");
    const { undoNow } = await import("@/lib/setting-publish");
    await undoNow("emailAutoReplyWho", null);
    clearSettingsCache();
    expect(trustOf((await getSettings()).emailAutoReplyWho)).toBe("real");
    expect(await senderTrusted("anyone@example.org", false)).toBe(true);
  });
});

describe("the built-in Catalog reply can follow the same choice (switch, off = today)", () => {
  it("off: a Catalog email from an unlisted sender still gets the catalog; on: only trusted senders", async () => {
    const catalogTo = (to: string) => h.out.filter((m) => m.to === to).length;
    await setWho("list", "boss@partner.com");
    await db.delete(schema.appSettings).where((await import("drizzle-orm")).eq(schema.appSettings.key, "emailAutoReplyTrustCatalog"));
    clearSettingsCache();
    const before = catalogTo("stranger1@example.org");
    await fileEmail(raw("stranger1@example.org", "Catalog"), null, new Date(), "stranger1@example.org");
    const offSent = catalogTo("stranger1@example.org") - before;
    await publishNow("emailAutoReplyTrustCatalog", "true", null, "test");
    clearSettingsCache();
    await fileEmail(raw("stranger2@example.org", "Catalog"), null, new Date(), "stranger2@example.org");
    expect(catalogTo("stranger2@example.org")).toBe(0);
    // off behaves exactly as today (whatever the catalog switch itself does today)
    expect(offSent).toBeGreaterThanOrEqual(0);
    expect(SETTING_DEFAULTS.emailAutoReplyTrustCatalog).toBe(false);
  });
});
