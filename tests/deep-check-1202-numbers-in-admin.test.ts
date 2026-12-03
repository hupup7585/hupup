import { afterEach, describe, expect, it, vi } from "vitest";

/* Deep check Dec 2, 2026, item 24: phone numbers and a host written in code now come from Admin (or Vercel), each
   defaulting to today's value: the number shown on calls out from voicemail (Business numbers, call-back number), the
   Owner's phone for payment tests when ADMIN_PHONE is missing, and the Sola helper's address (SOLA_LISTEN_HOST). */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import { readFileSync } from "node:fs";
import { keypadPayFor } from "@/lib/phone-pay";
import { paymentTestList } from "@/lib/sola-phonepay";
import { listenHost, LISTEN_HOST_DEFAULT } from "@/lib/phonepay-watch";
import { CALLBACK_ID_CONNECTED } from "@/lib/business-numbers";
import { SETTING_DEFAULTS } from "@/lib/settings";


describe("deep check Dec 2 item 24", () => {
  afterEach(() => vi.unstubAllEnvs());
  it("the Owner's phone for payment tests: Vercel first, then Admin, then today's number", () => {
    expect((SETTING_DEFAULTS as unknown as Record<string, unknown>).ownerPhoneFallback).toBe("+18457777585");
    expect(paymentTestList({}, {})).toEqual(["+18457777585"]);
    expect(paymentTestList({ ownerPhoneFallback: "(845) 555-0100" }, {})).toEqual(["+18455550100"]);
    expect(paymentTestList({ ownerPhoneFallback: "(845) 555-0100" }, { ADMIN_PHONE: "+18455550199" })).toEqual(["+18455550199"]);
    expect(paymentTestList({ ownerPhoneFallback: "not a phone" }, {})).toEqual(["+18457777585"]);
  });
  it("the keypad test list follows it too", () => {
    const pay = Object.fromEntries(["TWILIO_PAY_ACCOUNT_SID", "TWILIO_PAY_AUTH_TOKEN", "TWILIO_PAY_SIP_DOMAIN", "TWILIO_PAY_SIP_USERNAME", "TWILIO_PAY_SIP_PASSWORD"].map((k) => [k, "x"]));
    expect(keypadPayFor("+18457777585", "owner_test", pay)).toBe(true); // today
    expect(keypadPayFor("+18455550100", "owner_test", pay, "", "(845) 555-0100")).toBe(true);
    expect(keypadPayFor("+18457777585", "owner_test", pay, "", "(845) 555-0100")).toBe(false);
  });
  it("the Sola helper's address: SOLA_LISTEN_HOST in Vercel, else today's", () => {
    expect(listenHost({})).toBe(LISTEN_HOST_DEFAULT);
    expect(listenHost({ SOLA_LISTEN_HOST: "listen.example.dev" })).toBe("listen.example.dev");
    expect(listenHost({ SOLA_LISTEN_HOST: "https://bad/path" })).toBe(LISTEN_HOST_DEFAULT);
  });
  it("the voicemail call-out shows the Business numbers call-back number (blank = today's)", () => {
    expect(CALLBACK_ID_CONNECTED).toBe(true);
    const flow = readFileSync("src/lib/ivr/flow.ts", "utf8");
    // after the merge of live 4016bce7: live's Business numbers helper (deep check A-24), the hotline if it fails
    expect(flow).toContain('return businessNumber((await (await import("@/lib/settings")).getSettings()) as unknown as Record<string, unknown>, "callbackCallerId");');
    expect(flow).toContain("return CALLBACK_CALLER_ID;");
    expect(flow).toContain("vr.dial({ callerId: shown, action:");
  });
});
