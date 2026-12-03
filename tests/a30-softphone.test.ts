import { describe, expect, it } from "vitest";

/* A30 / CR-B87 (Complete Rental System checklist p.24 and p.11, Abraham's approved list Dec 3, 2026): the in-Admin
   phone bar. Off (costs money per minute). Outgoing calls only, from a staff browser, showing the business number. */
import { readFileSync } from "node:fs";
import twilio from "twilio";
import { SETTING_DEFAULTS } from "@/lib/settings";
import { SOFTPHONE_IDENTITY_PREFIX, makeSoftphoneToken, softphoneEnvReady, softphoneIdentity, softphoneOn, softphoneOutTwiml } from "@/lib/softphone";

const on = { softphoneOn: true, callbackCallerId: "+18457777585" };
const staff = `client:${softphoneIdentity(7)}`;
const env = { TWILIO_ACCOUNT_SID: "AC" + "1".repeat(32), TWILIO_API_KEY_SID: "SK" + "2".repeat(32), TWILIO_API_KEY_SECRET: "secret-for-test", TWILIO_TWIML_APP_SID: "AP" + "3".repeat(32) };

describe("A30: the phone bar", () => {
  it("Off to start; it needs all three Twilio values", async () => {
    expect(SETTING_DEFAULTS.softphoneOn).toBe(false);
    expect(softphoneOn(SETTING_DEFAULTS as never)).toBe(false);
    expect(softphoneEnvReady({})).toBe(false);
    expect(softphoneEnvReady({ ...env, TWILIO_TWIML_APP_SID: undefined })).toBe(false);
    expect(await makeSoftphoneToken("x", {})).toBeNull();
  });

  it("the token lets this browser call out only (no incoming calls), for one hour", async () => {
    const jwt = (await makeSoftphoneToken(softphoneIdentity(7), env))!;
    const payload = JSON.parse(Buffer.from(jwt.split(".")[1], "base64url").toString());
    expect(payload.grants.identity).toBe(`${SOFTPHONE_IDENTITY_PREFIX}7`);
    expect(payload.grants.voice.outgoing.application_sid).toBe(env.TWILIO_TWIML_APP_SID);
    expect(payload.grants.voice.incoming?.allow ?? false).toBe(false);
    expect(payload.exp - payload.iat).toBe(3600);
    expect(twilio.jwt.AccessToken).toBeDefined();
  });

  it("CR-B87: a call from the phone bar shows the business number, never a staff phone; no words played", () => {
    const r = softphoneOutTwiml({ from: staff, to: "(845) 555-0199" }, on, false);
    expect(r.ok).toBe(true);
    expect(r.xml).toContain('<Dial callerId="+18457777585" timeout="30"><Number>+18455550199</Number></Dial>');
    expect(r.xml).not.toMatch(/<Say|<Play/);
  });

  it("refused (Reject) when Off, not from a staff browser, a hidden or foreign number, or on Shabbos and Yom Tov", () => {
    expect(softphoneOutTwiml({ from: staff, to: "8455550199" }, SETTING_DEFAULTS as never, false)).toMatchObject({ ok: false, reason: "off" });
    expect(softphoneOutTwiml({ from: "+18455550100", to: "8455550199" }, on, false)).toMatchObject({ ok: false, reason: "not_staff" });
    expect(softphoneOutTwiml({ from: "client:someone-else", to: "8455550199" }, on, false)).toMatchObject({ ok: false, reason: "not_staff" });
    expect(softphoneOutTwiml({ from: staff, to: "+442071234567" }, on, false)).toMatchObject({ ok: false, reason: "bad_number" });
    expect(softphoneOutTwiml({ from: staff, to: "8455550199" }, on, true)).toMatchObject({ ok: false, reason: "rest" });
    expect(softphoneOutTwiml({ from: staff, to: "8455550199" }, on, true).xml).toContain("<Reject/>");
  });

  it("the routes: signature-checked voice address; token only for who may call, with the switch on", () => {
    const voice = readFileSync("src/app/api/voice-softphone/route.ts", "utf8");
    expect(voice).toContain("readTwilioRequest(req)");
    expect(voice).toContain('status: 403');
    expect(voice).toContain("previewRefuses(");
    const tok = readFileSync("src/app/api/admin/softphone-token/route.ts", "utf8");
    expect(tok).toContain("softphoneOn(st)");
    expect(tok).toContain("mayClickToCall(st, me.role)");
    expect(readFileSync("src/app/admin/(app)/phone/live/page.tsx", "utf8")).toContain("data-phone-bar");
  });
});
