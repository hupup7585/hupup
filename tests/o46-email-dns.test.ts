import { describe, expect, it } from "vitest";
import { checkEmailDns, emailDomain } from "@/lib/email-dns";
import { SETTING_DEFAULTS } from "@/lib/settings";
import { configDef } from "@/lib/config-registry";

/* O46 (Phase 1): SPF, DKIM and DMARC check of the email domain, read from public DNS. Off = today. */
const fake = (map: Record<string, string[]>) => async (h: string) => {
  if (!map[h]) throw Object.assign(new Error("ENODATA"), { code: "ENODATA" });
  return map[h].map((r) => [r]);
};

describe("O46 email domain check", () => {
  it("off by default; the domain comes from EMAIL_FROM", () => {
    expect(SETTING_DEFAULTS.emailDnsCheckOn).toBe(false);
    expect(configDef("emailDnsCheckOn")).toMatchObject({ type: "bool" });
    expect(emailDomain("Hup Up Attractions <info@HupUpAttractions.com>")).toBe("hupupattractions.com");
    expect(emailDomain("")).toBe("hupupattractions.com");
  });
  it("all three set", async () => {
    const r = await checkEmailDns("x.com", fake({ "x.com": ["v=spf1 include:amazonses.com ~all", "google-site-verification=1"], "_dmarc.x.com": ["v=DMARC1; p=quarantine"], "resend._domainkey.x.com": ["p=MIGf"] }));
    expect(r.map((c) => c.ok)).toEqual([true, true, true]);
    expect(r[2].detail).toContain("quarantine");
  });
  it("missing records and two SPF records are flagged", async () => {
    expect((await checkEmailDns("y.com", fake({}))).map((c) => c.ok)).toEqual([false, false, false]);
    const two = await checkEmailDns("z.com", fake({ "z.com": ["v=spf1 a ~all", "v=spf1 mx ~all"] }));
    expect(two[0]).toMatchObject({ ok: false, detail: expect.stringContaining("More than one") });
  });
});
