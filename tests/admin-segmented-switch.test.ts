import { describe, expect, it } from "vitest";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import Segmented from "@/components/Segmented";

/* Abraham, Nov 29, 2026, 8:09 PM: "I need all switches in Admin to be like this type of switch" (Claude's Chat / Code
   switch): one shared segmented two-button switch, "On | Off" or the two choice names; chosen side white with the dark
   blue text; a radio group for keyboards and screen readers; in a form it sends what the old checkbox sent. */
const html = (p: Parameters<typeof Segmented>[0]) => renderToStaticMarkup(createElement(Segmented, p));

describe("the shared Admin switch", () => {
  it("On: a radio group of two, On chosen (white, dark blue), and the form gets name=on like a ticked checkbox", () => {
    const h = html({ name: "offerThuSunOn", defaultOn: true, ariaLabel: "Thursday to Sunday" });
    expect(h).toContain('role="radiogroup"');
    expect(h).toContain('aria-label="Thursday to Sunday"');
    expect(h.match(/role="radio"/g)).toHaveLength(2);
    expect(h).toMatch(/aria-checked="true"[^>]*data-side="on"[^>]*>On</);
    expect(h).toMatch(/aria-checked="false"[^>]*data-side="off"[^>]*>Off</);
    expect(h).toMatch(/class="[^"]*bg-white text-navy[^"]*"[^>]*data-side="on"/);
    expect(h).toContain('<input type="hidden" name="offerThuSunOn" value="on"/>');
  });
  it("Off: nothing is sent (an unticked checkbox), Off chosen; the chosen side is the one Tab reaches", () => {
    const h = html({ name: "offerThuSunOn", defaultOn: false });
    expect(h).not.toContain('name="offerThuSunOn"');
    expect(h).toMatch(/aria-checked="true" tabindex="0"[^>]*data-side="off"/);
    expect(h).toMatch(/aria-checked="false" tabindex="-1"[^>]*data-side="on"/);
  });
  it("a two-way choice shows its two names; a value is sent as given", () => {
    const h = html({ name: "how", defaultOn: true, labels: ["Email", "Text"], value: "email" });
    expect(h).toContain(">Email<");
    expect(h).toContain(">Text<");
    expect(h).toContain('<input type="hidden" name="how" value="email"/>');
  });
});

describe("every on/off switch in Admin uses it", () => {
  const files: string[] = [];
  const walk = (d: string) => {
    for (const f of readdirSync(d)) {
      const p = join(d, f);
      if (statSync(p).isDirectory()) walk(p);
      else if (p.endsWith(".tsx")) files.push(p);
    }
  };
  walk("src/app/admin");
  const SWITCHES = ["ownerOnly", "listenOn", "paidPromoSkipOptedIn", "active", "liveRefundsOn", "invoiceEmailOn", "on", "closedShushanPurim", "season", "laserThirdSetHalfOn", "offerThuSunOn", "offerFourthSundayOn", "holidayPerDayChanukah", "holidayPerDayCholHamoed", "holidayNoPromos", "phoneMutzeRegularWeeks", "deliveryExtraBoatOn", "deliveryExtraItemOn", "promoOn", "geoBackupCensusOn", "geoBackupOsmOn", "afterHours", "accept", "callRecording", "customerTexts", "forwardOn", "keepSignedInOwner", "keepSignedInOffice", "keepSignedInDriver", "newDeviceAlertOn", "auto", "enabled", "transcribe", "missedCallAlerts", "incomingTextEmail", "voicemailMms", "showNoteOnReceipt", "taxable"];
  it("no setting switch is a plain checkbox any more", () => {
    for (const f of files) {
      const s = readFileSync(f, "utf8");
      for (const m of s.matchAll(/<input type="checkbox"[^>]*name="([^"]+)"/g)) expect(SWITCHES, `${f}: ${m[1]}`).not.toContain(m[1]);
    }
  });
  // Long list item 8 (Abraham, Dec 2, 2026, 8:20 PM): every On/Off in Admin is the shared pill, also the controlled
  // ones in lists (item types, statuses, reports, pronunciation, services, hold music) and New Booking's directory switch
  it("no checkbox in Admin is labelled On (or Use the Directory): those are the shared On | Off pill", () => {
    for (const f of files) {
      const s = readFileSync(f, "utf8");
      expect(s, f).not.toMatch(/<input type="checkbox"[^>]*\/>\s*On\s*<\/label>/);
      expect(s, f).not.toMatch(/<input type="checkbox"[^>]*\/>\s*Offers Cover It/);
      expect(s, f).not.toMatch(/<input type="checkbox"[^>]*data-dir-switch/);
    }
  });
  it("the switches use the shared component (Settings, offers, hours, delivery, voicemail, staff, phone, bookkeeping)", () => {
    const n = files.reduce((t, f) => t + (readFileSync(f, "utf8").match(/<Segmented\b/g) ?? []).length, 0);
    expect(n).toBeGreaterThanOrEqual(42);
  });
});
