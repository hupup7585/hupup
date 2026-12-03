import { describe, expect, it, vi } from "vitest";

/* Q11 (built behind a Books Options choice; today stays): phone and text costs from Twilio's usage report, read only. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import { saveSetting } from "@/lib/settings";
import { twilioUsage, twilioUsageOn } from "@/lib/books-more-reports";

const env = { TWILIO_ACCOUNT_SID: "AC123", TWILIO_AUTH_TOKEN: "tok" };
const records: Record<string, { category: string; start_date: string; price: string }[]> = {
  calls: [{ category: "calls", start_date: "2026-11-01", price: "12.34" }],
  sms: [{ category: "sms", start_date: "2026-11-01", price: "5.00" }, { category: "sms", start_date: "2026-12-01", price: "1.10" }],
  mms: [{ category: "mms", start_date: "2026-11-01", price: "0.50" }],
  phonenumbers: [{ category: "phonenumbers", start_date: "2026-11-01", price: "2.30" }],
  totalprice: [{ category: "totalprice", start_date: "2026-11-01", price: "20.14" }],
};

describe("Q11: Twilio usage report", () => {
  it("off to start", async () => {
    expect(await twilioUsageOn()).toBe(false);
    await saveSetting("booksTelecomTwilio", "also");
    expect(await twilioUsageOn()).toBe(true);
  });
  it("reads only (GET), sums per month; null when not set up or Twilio does not answer", async () => {
    const calls: { url: string; method?: string }[] = [];
    const fetcher = (async (url: string, init?: RequestInit) => {
      calls.push({ url, method: init?.method });
      const cat = new URL(url).searchParams.get("Category")!;
      return new Response(JSON.stringify({ usage_records: records[cat] }), { status: 200 });
    }) as unknown as typeof fetch;
    const r = await twilioUsage("2026-11-01", "2026-12-31", fetcher, env);
    expect(r).toEqual([
      { month: "2026-11", callsCents: 1234, textsCents: 550, numbersCents: 230, totalCents: 2014 },
      { month: "2026-12", callsCents: 0, textsCents: 110, numbersCents: 0, totalCents: 0 },
    ]);
    expect(calls.every((c) => !c.method || c.method === "GET")).toBe(true);
    expect(calls.every((c) => c.url.includes("/Usage/Records/Monthly.json"))).toBe(true);
    expect(await twilioUsage("2026-11-01", "2026-12-31", fetcher, {})).toBeNull();
    expect(await twilioUsage("2026-11-01", "2026-12-31", (async () => new Response("", { status: 500 })) as unknown as typeof fetch, env)).toBeNull();
    expect(await twilioUsage("2026-11-01", "2026-12-31", (async () => { throw new Error("down"); }) as unknown as typeof fetch, env)).toBeNull();
  });
});
