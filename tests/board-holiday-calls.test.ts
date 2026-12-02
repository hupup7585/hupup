import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

/*
 * Whole simulated calls for holiday weeks (Admin session, Nov 29, 2026, phone only, tests only): a Sukkos Chol Hamoed Friday before Shemini Atzeres, a Shabbes in Chanukah booked as a closed day (two days), and Shabbes running into Yom Tov (Shavuos, Sat May 19, 2029) (deep check Nov 29, 2026, phone only, Hark for Abraham). Each call is
 * played the way Twilio plays it (tests/helpers/call-driver.ts): every Redirect followed, every menu answered with the
 * scripted key (null = no key), every Dial and Record answered. A call must never crash (tech_error), never dead-end
 * (a step with no way on), never loop, and must end with a hang-up or with the caller still on a menu.
 * The clock is an ordinary open weekday: Tuesday, January 12, 2027, 12:00 PM New York time.
 */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/ivr/prompts", async (orig) => ({ ...(await orig<typeof import("@/lib/ivr/prompts")>()), loadPromptOverrides: async () => ({}) }));
vi.mock("@/lib/notify", () => ({ sendSms: async () => ({ sent: true }), sendEmail: async () => ({ sent: true }), sendMessage: async () => ({ sent: true }), sendOrderText: async () => ({ texted: true }) }));
vi.mock("@/lib/twilio-client", () => ({ getTwilio: () => null }));

import { mkdirSync, writeFileSync } from "node:fs";
import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { simulateCall, transcript, type CallResult } from "./helpers/call-driver";
import { seedPhoneCatalog } from "./helpers/phone-catalog";

const OUT = process.env.PHONE_CALLS_OUT; // optional: write every transcript there (for review)
let n = 0;
const run = async (name: string, keys: (string | null)[], extra: Partial<Parameters<typeof simulateCall>[0]> = {}): Promise<CallResult> => {
  // each step takes a few seconds of the caller's time (the no-key and silence rules count real seconds)
  const t0 = Date.now();
  const r = await simulateCall({ sid: `CAfull${++n}`, from: `+184555${String(60000 + n).padStart(5, "0")}`, keys, before: () => { vi.setSystemTime(new Date(Date.now() + 8000)); process.env.HUP_CALENDAR_NOW = new Date().toISOString(); }, ...extra });
  vi.setSystemTime(new Date(t0));
  process.env.HUP_CALENDAR_NOW = new Date(t0).toISOString();
  if (OUT) writeFileSync(`${OUT}/${String(n).padStart(3, "0")}-${name.replace(/[^a-z0-9]+/gi, "-")}.txt`, `${r.ended}\n${r.problems.join("\n")}\n${transcript(r)}\n`);
  return r;
};
const ok = (r: CallResult) => {
  expect(r.problems, transcript(r)).toEqual([]);
  expect(["hangup", "script_done"], transcript(r)).toContain(r.ended);
};
const visited = (r: CallResult) => r.steps.map((s) => s.action);
const heard = (r: CallResult) => r.steps.flatMap((s) => s.said).join(" ");

// up to the cart with one item: book (1), category, item, date, confirm
const SOFT_HOP = ["1", "1", "1", null, "1", "0119", "1"];
// checkout: name, house, zip, street, no unit, address correct, no instructions, text updates, terms
const CHECKOUT = ["0", "1", "say:Yossi Friedman", "1", "12", "1", "1", "say:Forest Road", "1", "2", "1", "#", "1", "#"];

beforeAll(async () => {
  process.env.PUBLIC_BASE_URL = "https://hupup.example";
  process.env.AUTH_SECRET = "test-secret";
  if (OUT) mkdirSync(OUT, { recursive: true });
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2027-01-12T17:00:00Z"));
  process.env.HUP_CALENDAR_NOW = "2027-01-12T17:00:00Z"; // the business calendar follows the call's clock
  await seedPhoneCatalog();
});
afterAll(() => {
  vi.useRealTimers();
  process.env.HUP_CALENDAR_NOW = "2026-11-17T17:00:00Z";
});


const at = (iso: string) => { vi.setSystemTime(new Date(iso)); process.env.HUP_CALENDAR_NOW = iso; };
afterAll(() => at("2027-01-12T17:00:00Z"));
const steps = (r: CallResult, re: RegExp) => transcript(r).split("\n").filter((l) => re.test(l)).join("\n");
import { erevCandleLighting, bookingLock } from "@/lib/jewish-calendar";
const CHECK = ["0", "1", "say:Yossi Friedman", "1", "12", "1", "1", "say:Forest Road", "1", "2", "1", "#", "1", "#"];

describe("holiday weeks: whole calls", () => {
  it("Sukkos Chol Hamoed Friday (Oct 22, 2027; Sunday is Shemini Atzeres): no 'keep it for Mutze Shabbes' choice; key 1 books the Friday", async () => {
    at("2027-10-18T15:00:00Z");
    const r = await run("h-sukkos-fri", ["1", "1", "1", null, "1", "1022", "1", null, null]);
    ok(r);
    const ask = r.steps.find((x) => x.action === "date-ask")!;
    expect(ask.said.join(" ")).not.toMatch(/Mutze Shabbes/);
    expect(visited(r)).toContain("add");
  });
  it("Shabbes in Chanukah (Dec 25, 2027): decision 38, no Friday to Sunday offer; the Saturday is Mutze Shabbes (Abraham, Nov 30, 2026, 1:04 AM); the Friday books as a one-day Chanukah Friday", async () => {
    at("2027-12-20T15:00:00Z");
    const sat = await run("h-chan-sat", ["1", "1", "1", null, "1", "1225"]);
    ok(sat);
    expect(heard(sat)).toMatch(/We are closed on Shabbes\. We will deliver your rental on Mutze Shabbes, about two and a half hours after the zman, at \d{1,2}:\d{2} PM\./);
    expect(heard(sat)).not.toMatch(/You can get it the day before|one and a half days|Let us pick another date/);
    const r = await run("h-chan-fri", ["1", "1", "1", null, "1", "1224", "1", ...CHECK, "1", "1", null]);
    ok(r);
    expect(heard(r)).toContain("We just sent you your payment link");
    const [o] = await db.select().from(schema.orders).where(eq(schema.orders.eventDate, "2027-12-24"));
    expect(o.pickupDate).toBe("2027-12-25"); // the Chanukah Friday rule: picked up Saturday night, one day
  });
  it("Shabbes into Yom Tov (Shavuos, Sat May 19, 2029): a Friday booking crossing the cut-off is saved; Saturday night is still closed; the pay link stays closed until Yom Tov ends", async () => {
    const candles = erevCandleLighting("2029-05-18")!;
    // the closing line (Abraham, Dec 1, 2026): the cut-off is 1 minute before candle lighting; the call crosses it
    at(new Date(candles.getTime() - 4 * 60_000).toISOString()); // the item is added before it, checkout crosses it
    const r = await run("h-shabbes-yt", ["1", "1", "1", null, "1", "0522", "1", ...CHECK, null, null], { sid: "CAshabbesYT", from: "+18455551529" });
    ok(r);
    expect(r.ended).toBe("hangup");
    const [o] = await db.select().from(schema.orders).where(eq(schema.orders.callSid, "CAshabbesYT"));
    expect(o).toBeDefined();
    expect(o.paidCents).toBe(0);
    // Saturday night 10:30 PM: still Yom Tov, closed
    at("2029-05-20T02:30:00Z");
    const night = await run("h-shabbes-yt-night", [null, "1", null, null]);
    ok(night);
    expect(visited(night)).not.toContain("book");
    // the pay link's closed window runs until Yom Tov ends (Monday night), never "Saturday night"
    const { paymentsClosed } = await import("@/lib/payments-closed");
    const c = await paymentsClosed(new Date("2029-05-20T02:30:00Z"));
    expect(c).not.toBeNull();
    expect(c!.lines.join(" ")).not.toMatch(/Saturday night/);
    const ends = bookingLock(new Date(candles.getTime() + 60_000)).opensAt!;
    // Q21 (Abraham, Dec 1, 2026, 11:01 PM ET): back to back, only after the last day: right when Yom Tov ends Monday
    // night (Rabbeinu Tam; the phone opens 2 minutes later), for two hours
    const rt = new Date(ends.getTime() - 2 * 60_000);
    expect(await paymentsClosed(new Date(rt.getTime() - 60_000))).not.toBeNull();
    // closing line (Abraham, Dec 1, 2026): the link opens 1 minute after the zman (Admin closingLinkOpenAfterMinutes)
    expect(c!.reopens!.getTime()).toBe(rt.getTime() + 60_000);
    expect(c!.reopens!.toLocaleDateString("en-CA", { timeZone: "America/New_York" })).toBe("2029-05-21");
    expect(await paymentsClosed(c!.reopens!)).toBeNull();
  });
});
