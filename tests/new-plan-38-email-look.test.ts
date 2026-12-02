import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";

/* New plan item 38 (Abraham, Dec 2, 2026): General Settings > Email look. Colors, logo and text size of every email;
   empty = exactly today's look (R5); bad values refused; Owner only with history and Undo (R6). */
import { brandedEmail } from "@/lib/email-brand";
import { EMAIL_LOOK_DEFAULT, emailLookOf, parseEmailLook } from "@/lib/email-look";
import { SETTING_DEFAULTS } from "@/lib/settings";
import { configDef, validateConfig } from "@/lib/config-registry";

const base = { baseUrl: "https://example.com" };

describe("email look", () => {
  it("with nothing set the email is exactly as today (R5)", () => {
    expect(SETTING_DEFAULTS.emailLook).toBe("");
    const today = brandedEmail("Hello", base);
    expect(brandedEmail("Hello", { ...base, look: emailLookOf("") })).toEqual(today);
    expect(today.html).toContain("#123D73");
    expect(today.html).toContain("#FFD84D");
    expect(today.html).toContain("#F4F7FB");
    expect(today.html).toContain('width="140"');
    expect(today.html).toContain("font-size:16px;line-height:1.6");
  });
  it("the Owner's colors, logo and text size are used", () => {
    const look = emailLookOf(JSON.stringify({ navy: "#0a3355", button: "#ffcc00", topLine: "#00aa66", page: "#ffffff", logoOn: true, logoWidth: 100, fontSize: 18 }));
    const e = brandedEmail("Hello", { ...base, look, button: { label: "View the Catalog", url: "https://example.com" } });
    expect(e.html).toContain("#0A3355");
    expect(e.html).toContain("#FFCC00");
    expect(e.html).toContain("#00AA66");
    expect(e.html).toContain('width="100"');
    expect(e.html).toContain("font-size:18px;line-height:1.6");
    expect(e.html).not.toContain("#123D73");
  });
  it("the logo can be turned off; the business name stays", () => {
    const e = brandedEmail("Hello", { ...base, look: { ...EMAIL_LOOK_DEFAULT, logoOn: false } });
    expect(e.html).not.toContain("hupup-logo-320.png");
    expect(e.html).toContain("Hup Up Attractions Inc.");
  });
  it("unreadable colors and sizes are refused", () => {
    expect(parseEmailLook(JSON.stringify({ navy: "#FFFFFF" })).ok).toBe(false);
    expect(parseEmailLook(JSON.stringify({ page: "#000000" })).ok).toBe(false);
    expect(parseEmailLook(JSON.stringify({ fontSize: 40 })).ok).toBe(false);
    expect(parseEmailLook(JSON.stringify({ logoWidth: 10 })).ok).toBe(false);
    expect(parseEmailLook(JSON.stringify({ button: "red" })).ok).toBe(false);
    expect(validateConfig(configDef("emailLook")!, "{bad").ok).toBe(false);
    // a broken saved value never breaks an email: today's look
    expect(emailLookOf("{bad")).toEqual(EMAIL_LOOK_DEFAULT);
  });
  it("every email gets the saved look; Owner only, with Undo", () => {
    expect(readFileSync("src/lib/notify.ts", "utf8")).toContain("emailLookOf(s?.emailLook)");
    const actions = readFileSync("src/app/admin/(app)/settings/look-actions.ts", "utf8");
    expect(actions).toContain("requireOwner");
    expect(actions).toContain("undoNow(EMAIL_LOOK_KEY");
    expect(readFileSync("src/app/admin/(app)/settings/page.tsx", "utf8")).toContain("<EmailLookSection");
  });
});
