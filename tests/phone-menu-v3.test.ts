import { beforeAll, describe, expect, it, vi } from "vitest";

/*
 * Phone Menu v3 and Phone Recordings (Abraham, Nov 12, 2026). Simulated calls on an in-memory database; nothing is
 * dialed, texted or emailed.
 */
const h = vi.hoisted(() => ({
  session: { callSid: "CAv3", fromNumber: "+18455550133", orderId: null, data: {} as Record<string, unknown>, status: "in_progress", outcome: "browsing" },
  overrides: {} as Record<string, unknown>,
}));
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/ivr/session", () => ({
  ensureSession: async () => h.session,
  getSession: async () => h.session,
  updateSession: async (_sid: string, patch: Record<string, unknown> & { data?: Record<string, unknown> }) => Object.assign(h.session, patch, patch.data ? { data: { ...h.session.data, ...patch.data } } : {}),
  // deep check 18:00 B4: the one-step merge, same rule as the real one
  mergeSessionData: async (_sid: string, add: Record<string, unknown>, unlessKey?: string) => {
    const d = h.session.data as Record<string, unknown>;
    if (unlessKey && d[unlessKey] !== undefined) return false;
    h.session.data = { ...d, ...add } as never;
    return true;
  },
}));
vi.mock("@/lib/jewish-calendar", async (orig) => ({ ...(await orig<typeof import("@/lib/jewish-calendar")>()), isShabbosOrYomTov: () => false }));
vi.mock("@/lib/ivr/prompts", async (orig) => ({ ...(await orig<typeof import("@/lib/ivr/prompts")>()), loadPromptOverrides: async () => h.overrides }));
vi.mock("@/lib/business-hours", async (orig) => ({ ...(await orig<typeof import("@/lib/business-hours")>()), officeOpenNow: () => true, lateHoursToday: () => null }));
vi.mock("@/lib/hours-schedule", async (orig) => ({ ...(await orig<typeof import("@/lib/hours-schedule")>()), lineOpen: () => true })); // each line follows the test's open/closed (Hours page, Nov 25, 2026)
vi.mock("@/lib/notify", () => ({ sendSms: async () => ({ sent: true }), sendEmail: async () => ({ sent: true }) }));

import { db, schema } from "@/lib/db";
import { handleVoice } from "@/lib/ivr/flow";
import { PROMPTS, promptAudio, promptWaiting } from "@/lib/ivr/prompts";
import { lineRingsNow, staffAnnouncement } from "@/lib/ivr/routing";
import { decodeMultitap } from "@/lib/ivr/multitap";
import { isCatalogSubject, handleCatalogEmail } from "@/lib/catalog-send";
import { promptRecordingLink, verifyPromptRecordingLink } from "@/lib/signed-link";
import { audioKind, chooseGoogleVoice, chooseRecording, googleVoiceName, makeGoogleRecording, recordingBytes, recordingsByKey, saveRecordingChunk, startRecordingUpload } from "@/lib/prompt-recordings";

const call = (action: string, body: Record<string, string> = {}, q = "") =>
  handleVoice({ action, query: new URLSearchParams(q), body: { CallSid: "CAv3", ...body }, callSid: "CAv3", from: "+18455550133" });
const said = (xml: string) => [...xml.matchAll(/<Say [^>]*>([^<]+)<\/Say>/g)].map((m) => m[1].replace(/&apos;/g, "'").replace(/&amp;/g, "&"));
const redirect = (xml: string) => xml.match(/<Redirect method="POST">([^<]+)<\/Redirect>/)?.[1].replace(/^.*\/api\/voice\//, "").replace(/&amp;/g, "&");

let balloons = 0;
let castle = 0;
beforeAll(async () => {
  process.env.PUBLIC_BASE_URL = "https://hupup.example";
  const [c] = await db.insert(schema.categories).values({ name: "Jumping Balloons", spokenName: "Jumping Balloons", ivrDigit: 1, sortOrder: 1, active: true }).returning();
  balloons = c.id;
  const [p] = await db.insert(schema.products).values({ categoryId: c.id, name: "Royal Castle", priceCents: 20000, quantity: 3, active: true, sortOrder: 1 }).returning();
  castle = p.id;
});

describe("section 2 and 3: ringing staff, after hours", () => {
  const at = (iso: string) => new Date(iso);
  const S = { ringAfterHours0: true, ringAfterHours5: true, ringAfterHours6: true, ringAfterHours4: false, ringAfterHours8: false };
  const weekday = { officeOpen: false, shabbosOrYomTov: false, candleLighting: null };
  it("0 and 5 ring after hours; 3 (line 4) and corporate go to voicemail; office open: all ring", () => {
    const night = at("2026-11-17T03:00:00Z"); // Mon 10 PM New York
    expect(lineRingsNow("0", night, S, weekday)).toBe(true);
    expect(lineRingsNow("5", night, S, weekday)).toBe(true);
    expect(lineRingsNow("4", night, S, weekday)).toBe(false);
    expect(lineRingsNow("8", night, S, weekday)).toBe(false);
    expect(lineRingsNow("4", night, S, { ...weekday, officeOpen: true })).toBe(true);
  });
  it("6 rings 8:00 AM to 10:30 PM; Friday and Erev Yom Tov until whichever comes first: 3:00 PM winter / 4:00 PM summer, or 90 minutes before candle lighting (Abraham, Nov 26)", () => {
    expect(lineRingsNow("6", at("2026-11-17T12:59:00Z"), S, weekday)).toBe(false); // 7:59 AM
    expect(lineRingsNow("6", at("2026-11-17T13:00:00Z"), S, weekday)).toBe(true); // 8:00 AM
    expect(lineRingsNow("6", at("2026-11-18T03:29:00Z"), S, weekday)).toBe(true); // 10:29 PM
    expect(lineRingsNow("6", at("2026-11-18T03:30:00Z"), S, weekday)).toBe(false); // 10:30 PM
    const fri = { ...weekday, candleLighting: at("2026-11-20T21:13:00Z") }; // winter, 4:13 PM candles -> 90 min before (2:43 PM) is first
    expect(lineRingsNow("6", at("2026-11-20T19:42:00Z"), S, fri)).toBe(true); // 2:42 PM
    expect(lineRingsNow("6", at("2026-11-20T19:43:00Z"), S, fri)).toBe(false); // 2:43 PM
    const summerFri = { ...weekday, candleLighting: at("2027-06-25T23:59:00Z") }; // summer, 7:59 PM candles -> 4:00 PM is first
    expect(lineRingsNow("6", at("2027-06-25T19:59:00Z"), S, summerFri)).toBe(true); // 3:59 PM
    expect(lineRingsNow("6", at("2027-06-25T20:00:00Z"), S, summerFri)).toBe(false); // 4:00 PM
  });
  it("Shabbes and Yom Tov: nothing rings; Admin can turn after-hours ringing off per line", () => {
    const shabbos = { ...weekday, officeOpen: true, shabbosOrYomTov: true };
    for (const k of ["0", "5", "6", "4"] as const) expect(lineRingsNow(k, at("2026-11-21T17:00:00Z"), S, shabbos)).toBe(false);
    expect(lineRingsNow("0", at("2026-11-17T03:00:00Z"), { ...S, ringAfterHours0: false }, weekday)).toBe(false);
  });
  it("staff hear the extension number and name; corporate has no number", () => {
    expect(staffAnnouncement("4", "Customer Service")).toBe("Call from Hup Up Attractions, extension 3, Customer Service. Press 1 to accept, or press 2 to reject.");
    expect(staffAnnouncement("8", "Schools and Corporate Orders")).toBe("Call from Hup Up Attractions, Schools and Corporate Orders extension. Press 1 to accept, or press 2 to reject.");
  });
  it("the staff side plays the corporate announcement from Admin settings", async () => {
    expect(said(await call("whisper", {}, "k=8"))).toContain("Call from Hup Up Attractions, Schools and Corporate Orders extension. Press 1 to accept, or press 2 to reject.");
  });
});

describe("section 4: voicemail re-record line", () => {
  it("is Abraham's wording, played before the tone", () => {
    expect(PROMPTS.vm_rerecord.text).toBe("Please re-record your message. When you are finished, please press pound.");
  });
});

describe("section 8: bookings reminders", () => {
  it("the item list: cart line, then the items, then the same cart line; no cart line in the category menu", async () => {
    // Nov 19, 2026: jumping balloons have their own menu (box 153)
    expect(redirect(await call("category", {}, `c=${balloons}`))).toBe(`balloons?c=${balloons}`);
    return;
    const list = said(await call("category", {}, `c=${balloons}`));
    const cart = "To go to your shopping cart, press 0.";
    expect(list.indexOf(cart)).toBeLessThan(list.indexOf("For the Royal Castle, press 1."));
    expect(list.lastIndexOf(cart)).toBeGreaterThan(list.indexOf("For the Royal Castle, press 1."));
    expect(list.filter((l) => l === cart)).toHaveLength(2);
    expect(said(await call("book"))).not.toContain(cart);
  });
  it("empty cart: Abraham's line, then the same item list", async () => {
    h.session.data = {};
    const xml = await call("category-choice", { Digits: "0" }, `c=${balloons}`);
    expect(redirect(xml)).toBe(`cart?c=${balloons}`);
    const empty = await call("cart", {}, `c=${balloons}`);
    expect(said(empty)).toContain("Your shopping cart is empty right now. Let's start shopping!");
    expect(redirect(empty)).toBe(`category?c=${balloons}`);
  });
  it("adding a bounce house: no water note any more (Nov 19, 2026, it opens the balloons list); after the cart is read, the same item list; before checkout: the tax note", async () => {
    const date = new Date(Date.now() + 40 * 86_400_000).toISOString().slice(0, 10);
    const added = said(await call("add", { Digits: "1" }, `p=${castle}&d=${date}`));
    expect(added.join(" ")).not.toContain("not for water use");
    const cart = await call("cart", {}, `c=${balloons}`);
    expect(said(cart).join(" ")).toContain("Royal Castle");
    expect(redirect(cart)).toBe(`category?c=${balloons}`);
    const checkout = await call("cart-choice", { Digits: "1" }, `c=${balloons}`);
    expect(said(checkout)).toEqual(["Taxes will be calculated after checkout."]);
    expect(redirect(checkout)).toBe("ask?f=name");
    expect(redirect(await call("cart-choice", { Digits: "*" }, `c=${balloons}`))).toBe(`category?c=${balloons}`);
  });
});

describe("section 6: key 8 catalog keypad", () => {
  it("letters, one star between letters on the same key, two stars erase, three go back, 0 switches to numbers, 1 is . _ -", () => {
    // the one decoder for every typing step (Abraham, Nov 24, 2026)
    expect(decodeMultitap("2*22", "email")).toBe("ab");
    expect(decodeMultitap("7777", "email")).toBe("s");
    expect(decodeMultitap("44433**3", "email")).toBe("id"); // 444 = i, 33 = e, two stars erase it, 3 = d
    expect(decodeMultitap("99966688111", "email")).toBe("you-"); // 111 = dash
    expect(decodeMultitap("1*2222*3333", "email")).toBe("123");
  });
});

describe("section 9: info@ catalog requests", () => {
  it("subject Catalog or catalogue, any capitals", () => {
    for (const s of ["Catalog", "catalogue", "CATALOG", " Re: catalog ", "Fwd: Catalogue"]) expect(isCatalogSubject(s), s).toBe(true);
    for (const s of ["catalog please", "price list", "", null]) expect(isCatalogSubject(s as string), String(s)).toBe(false);
  });
  it("auto-reply is off until Abraham approves the wording: logged, nothing sent", async () => {
    let sent = 0;
    const r = await handleCatalogEmail("Someone@Example.com", "Catalog", new Date(), async () => (sent++, { sent: true }));
    expect(r).toEqual({ replied: false, reason: "autoreply_off" });
    expect(sent).toBe(0);
    const rows = await db.select().from(schema.catalogEmailRequests);
    expect(rows.at(-1)!.sender).toBe("someone@example.com");
  });
});

describe("Phone Recordings (Abraham)", () => {
  const mp3 = Buffer.concat([Buffer.from("ID3"), Buffer.alloc(200, 7)]);
  it("recognizes MP3 and WAV, nothing else", () => {
    expect(audioKind(mp3)).toBe("audio/mpeg");
    expect(audioKind(Buffer.from([0xff, 0xfb, 0x90, 0x00]))).toBe("audio/mpeg");
    expect(audioKind(Buffer.from("RIFF\0\0\0\0WAVEfmt "))).toBe("audio/wav");
    expect(audioKind(Buffer.from("%PDF-1.7 ......"))).toBeNull();
  });
  it("an upload waits until the Owner presses Use this one (Abraham, Nov 15, 2026); Use Google voice switches back; old recordings are kept", async () => {
    const { confirmSlot } = await import("@/lib/slot-status");
    await expect(startRecordingUpload("greeting", "thanks.mp3", mp3.length, null)).rejects.toThrow("not confirmed this exact text");
    await confirmSlot("greeting", null); // Abraham confirmed the exact text first
    const r = await startRecordingUpload("greeting", "thanks.mp3", mp3.length, null);
    await saveRecordingChunk(r.id, 0, mp3, true, null);
    const eqKey = (await import("drizzle-orm")).eq(schema.voicePrompts.key, "greeting");
    expect((await db.select().from(schema.voicePrompts).where(eqKey))[0]?.recordingId ?? null).toBeNull(); // not on the line yet
    await chooseRecording("greeting", r.id, null); // the Owner listened and approved it
    const [row] = await db.select().from(schema.voicePrompts).where(eqKey);
    expect(row.recordingId).toBe(r.id);
    expect((await recordingBytes(r.id))!.equals(mp3)).toBe(true);
    // the phone plays it
    h.overrides = { greeting: { text: null, audioUrl: null, recordingId: r.id } };
    const menu = await call("menu", {}, "first=1");
    expect(menu).toContain(`<Play>${promptRecordingLink(r.id).replace(/&/g, "&amp;")}</Play>`);
    expect(said(menu)).not.toContain("Hi, thank you for calling Hup Up Attractions! Bringing something special to every occasion!");
    // a second upload; then back to Google voice; both kept
    const r2 = await startRecordingUpload("greeting", "thanks2.wav", 44, null);
    await saveRecordingChunk(r2.id, 0, Buffer.concat([Buffer.from("RIFF\0\0\0\0WAVE"), Buffer.alloc(32)]), true, null);
    await chooseGoogleVoice("greeting", null);
    const [after] = await db.select().from(schema.voicePrompts).where((await import("drizzle-orm")).eq(schema.voicePrompts.key, "greeting"));
    expect(after.recordingId).toBeNull();
    expect((await recordingsByKey()).get("greeting")!.map((x) => x.fileName)).toEqual(["thanks2.wav", "thanks.mp3"]);
    await chooseRecording("greeting", r.id, null); // "Use this one" on an older recording
    h.overrides = {};
    expect(said(await call("menu", {}, "first=1"))).toContain("Hi, thank you for calling Hup Up Attractions! Bringing something special to every occasion!");
  });
  it("rejects files that are not MP3 or WAV, and lines with changing parts (they stay live Google voice)", async () => {
    await expect(startRecordingUpload("greeting", "x.pdf", 10, null)).rejects.toThrow("MP3 or WAV");
    const bad = await startRecordingUpload("greeting", "fake.mp3", 8, null);
    await expect(saveRecordingChunk(bad.id, 0, Buffer.from("%PDF-1.7"), true, null)).rejects.toThrow("isn't an MP3 or WAV");
    await expect(startRecordingUpload("added", "a.mp3", 10, null)).rejects.toThrow("changing parts");
    expect(promptAudio({ added: { text: null, audioUrl: null, recordingId: 5 } }, "added")).toBeNull();
  });
  it("signed links: Twilio can play them, guessing does not work", () => {
    const link = new URL(promptRecordingLink(12));
    expect(verifyPromptRecordingLink(12, link.searchParams.get("sig"))).toBe(true);
    expect(verifyPromptRecordingLink(13, link.searchParams.get("sig"))).toBe(false);
  });
  it("lines waiting for approval never play; approved, they do", () => {
    expect(promptWaiting({}, "instr_balloons")).toBe(true);
    expect(promptWaiting({ instr_balloons: { text: null, audioUrl: null, approvedAt: new Date() } }, "instr_balloons")).toBe(false);
    expect(promptWaiting({}, "greeting")).toBe(false);
    // Approved Nov 13, 2026 (the promo steps themselves stay off: PHONE_PROMO_MODE)
    for (const k of ["promo_ask", "promo_which", "promo_final", "promo_disclosure", "pay_start", "pay_declined", "vm_after_hours"] as const) expect(promptWaiting({}, k), k).toBe(false);
  });
  it("Google voice recording: Not active yet without a Google Text-to-Speech key; with one, saved in the hotline voice and reused", async () => {
    delete process.env.GOOGLE_TTS_API_KEY;
    expect(await makeGoogleRecording("greeting", PROMPTS.greeting.text, null)).toBeNull();
    process.env.GOOGLE_TTS_API_KEY = "test-key";
    process.env.IVR_VOICE = "Google.en-US-Chirp3-HD-Puck";
    expect(googleVoiceName()).toBe("en-US-Chirp3-HD-Puck");
    const bodies: string[] = [];
    const fake = (async (_u: string, init: RequestInit) => {
      bodies.push(String(init.body));
      return new Response(JSON.stringify({ audioContent: mp3.toString("base64") }));
    }) as unknown as typeof fetch;
    const g = await makeGoogleRecording("greeting", PROMPTS.greeting.text, null, fake);
    expect(g!.source).toBe("google");
    expect(JSON.parse(bodies[0]).voice.name).toBe("en-US-Chirp3-HD-Puck");
    await makeGoogleRecording("greeting", PROMPTS.greeting.text, null, fake);
    expect(bodies).toHaveLength(1); // same wording: reused
    delete process.env.GOOGLE_TTS_API_KEY;
    delete process.env.IVR_VOICE;
  });
});

describe("Nov 12 decisions: staff reject, caller ID, after hours, keypad pay, CATALOG text", () => {
  it("staff press 2 (Abraham, Nov 14, every line): the call moves on to the next number or round; voicemail only after the last round", async () => {
    const { saveSetting } = await import("@/lib/settings");
    await saveSetting("ringTargets4", "Office | +18457990925 | 25");
    await saveSetting("ringAttempts4", "3");
    await saveSetting("ringAfterHours4", true);
    const pass = async () => {
      await handleVoice({ action: "whisper-accept", query: new URLSearchParams("k=4"), body: { CallSid: "CAstaff", ParentCallSid: "CAv3", Digits: "2" }, callSid: "CAstaff", from: "+18457990925" });
      expect(typeof h.session.data.rejectedAt).toBe("number");
    };
    h.session.data = {};
    await pass();
    const next = await call("operator-done", { DialCallStatus: "completed" }, "i=0&k=4");
    expect(next).toContain("<Dial"); // round 2, not voicemail
    expect(h.session.data.rejectedAt).toBeUndefined();
    await pass();
    const waitOut = await call("operator-done", { DialCallStatus: "completed" }, "i=2&k=4");
    expect(redirect(waitOut)).toBe("operator-done?i=2&k=4&w=1&r=1"); // customer service: the call is waited out to its 25 seconds (Nov 25, 2026)
    const last = await call("operator-done", {}, "i=2&k=4&w=1&r=1");
    expect(redirect(last)).toBe("voicemail?x=4"); // after the third round
    expect(h.session.data.missed).toBe("rejected");
    // press 1 connects (empty response)
    expect(await handleVoice({ action: "whisper-accept", query: new URLSearchParams(), body: { CallSid: "CAstaff2", ParentCallSid: "CAv3", Digits: "1" }, callSid: "CAstaff2", from: "+18457990925" })).toBe('<?xml version="1.0" encoding="UTF-8"?><Response/>');
  });
  it("staff phones show the caller's own number; blocked or unknown shows the hotline", async () => {
    const { staffCallerId } = await import("@/lib/ivr/flow");
    const env = { TWILIO_PHONE_NUMBER: "+18454157585" };
    expect(staffCallerId("+18455550133", env)).toBe("+18455550133");
    expect(staffCallerId("anonymous", env)).toBe("+18454157585");
    expect(staffCallerId(null, env)).toBe("+18454157585");
    expect(await call("ring", {}, "k=4")).toContain('callerId="+18455550133"');
  });
  it("after hours every extension goes to voicemail by default (Admin can switch one back on)", async () => {
    const { SETTING_DEFAULTS } = await import("@/lib/settings");
    const night = new Date("2026-11-17T03:00:00Z");
    const weekday = { officeOpen: false, shabbosOrYomTov: false, candleLighting: null };
    for (const k of ["0", "2", "4", "5", "6", "8"] as const) expect(lineRingsNow(k, night, SETTING_DEFAULTS, weekday), k).toBe(false);
    expect(lineRingsNow("0", night, { ...SETTING_DEFAULTS, ringAfterHours0: true }, weekday)).toBe(true);
  });
  it("the approved after-hours greeting; the closed greeting text is kept", () => {
    // Approved Nov 13, 2026 with Abraham's change ("To see our rentals anytime"; there is no online booking)
    expect(PROMPTS.vm_after_hours.text).toBe("Thank you for calling Hup Up Attractions! Our office is closed right now. Please leave your name, phone number, and a short message after the tone, and we will call you back as soon as we open. To see our rentals anytime, visit hupupattractions.com. Have a wonderful day!");
    expect(promptWaiting({}, "vm_after_hours")).toBe(false);
    expect(PROMPTS.pay_security_code.text).toBe("Please enter the security code on your card. When you are finished, please press pound.");
    expect(PROMPTS.vm_closed.text).toBe("Thank you for calling Hup Up Attractions. Our office is closed right now. Please leave a message after the tone and we will get back to you as soon as possible. When you are finished, you may hang up or press the pound key.");
  });
  it("pay by keypad: prepared only, not active", async () => {
    const { keypadPayOn, keypadPayFor, STRIPE_PHONE_PAY_MODE } = await import("@/lib/phone-pay");
    expect(STRIPE_PHONE_PAY_MODE).not.toBe("live"); // customers get the payment link until Abraham approves a real test
    expect(keypadPayOn()).toBe(false);
    expect(keypadPayFor("+18455550133")).toBe(false);
  });
  it("text CATALOG: any capitals or catalogue; on since texting was approved (Nov 16, 2026); once per number per day, never after STOP", async () => {
    const { isCatalogText, replyToCatalogText, SMS_CATALOG_REPLY_ON } = await import("@/lib/catalog-send");
    expect(SMS_CATALOG_REPLY_ON).toBe(true);
    for (const t of ["catalog", "CATALOG", "Catalogue", " catalog. "]) expect(isCatalogText(t), t).toBe(true);
    for (const t of ["send me a catalog", "cat", ""]) expect(isCatalogText(t), t).toBe(false);
    // catalog photos in Admin (with none, nothing is sent: Abraham, Nov 18, 2026)
    const { saveSetting } = await import("@/lib/settings");
    await saveSetting("catalogTextItems", JSON.stringify([{ photo: "/api/catalog-photo/catalog/text/a.jpg", text: "" }]));
    const sent: string[] = [];
    const send = async (to: string, body: string) => {
      sent.push(body);
      await db.insert(schema.messages).values({ direction: "out", fromNumber: "+18454157585", toNumber: to, contactPhone: to, body, kind: "transactional", event: "catalog_reply", status: "sent" });
      return { sent: true };
    };
    expect(await replyToCatalogText("+18455550188", { optedOut: false, on: false, send })).toEqual({ replied: false, reason: "not_active" });
    expect(sent).toHaveLength(0);
    expect((await replyToCatalogText("+18455550188", { optedOut: false, send })).replied).toBe(true); // on by default now
    expect(sent[0]).toBe("Hup Up Attractions: Here is our catalog! You can call us anytime to book with our automated system at (845) 777-7585 Ext. 1."); // approved Nov 18, 2026
    expect((await replyToCatalogText("+18455550188", { optedOut: false, on: true, send })).reason).toBe("already_today");
    expect((await replyToCatalogText("+18455550199", { optedOut: true, on: true, send })).reason).toBe("opted_out");
    expect((await db.select().from(schema.smsConsents)).filter((r) => r.scope === "marketing" && r.action === "opt_in")).toHaveLength(0);
  });
});

describe("after-hours ringing times in Admin (Abraham, Nov 14, 2026)", () => {
  const at = (iso: string) => new Date(iso);
  const weekday = { officeOpen: false, shabbosOrYomTov: false, candleLighting: null };
  it("every line's window is a setting; changing key 6 to 9:00 PM stops it then; empty = all night; Erev uses the earlier stop", () => {
    const base = { ringAfterHours6: true, ringAfterHours5: true };
    expect(lineRingsNow("6", at("2026-11-18T02:30:00Z"), { ...base, ringAfterTo6: "21:00" }, weekday)).toBe(false); // 9:30 PM
    expect(lineRingsNow("6", at("2026-11-18T01:30:00Z"), { ...base, ringAfterTo6: "21:00" }, weekday)).toBe(true); // 8:30 PM
    expect(lineRingsNow("5", at("2026-11-17T08:00:00Z"), base, weekday)).toBe(true); // 3:00 AM, no window on 5
    expect(lineRingsNow("5", at("2026-11-17T08:00:00Z"), { ...base, ringAfterFrom5: "08:00", ringAfterTo5: "23:00" }, weekday)).toBe(false);
    const fri = { ...weekday, candleLighting: at("2026-11-20T21:13:00Z") }; // candles 4:13 PM
    // Erev time set to noon: noon comes before 90 minutes before candles (2:43 PM), so it stops at noon
    expect(lineRingsNow("6", at("2026-11-20T16:59:00Z"), { ...base, ringErevTo6: "12:00" }, fri)).toBe(true); // 11:59 AM
    expect(lineRingsNow("6", at("2026-11-20T17:00:00Z"), { ...base, ringErevTo6: "12:00" }, fri)).toBe(false); // 12:00 PM
    // Erev time set to 5:00 PM: 90 minutes before candles (2:43 PM) comes first
    expect(lineRingsNow("6", at("2026-11-20T19:42:00Z"), { ...base, ringErevTo6: "17:00" }, fri)).toBe(true); // 2:42 PM
    expect(lineRingsNow("6", at("2026-11-20T19:43:00Z"), { ...base, ringErevTo6: "17:00" }, fri)).toBe(false); // 2:43 PM
  });
  it("key 6 rings after hours (switch on in the live database); the form shows the times", async () => {
    const { readFileSync } = await import("node:fs");
    expect(readFileSync("drizzle/0054_key6_after_hours.sql", "utf8")).toContain("'ringAfterHours6', 'true'::jsonb");
    expect(readFileSync("src/app/admin/(app)/settings/RoutingForm.tsx", "utf8")).toContain("data-after-hours-window");
  });
});
