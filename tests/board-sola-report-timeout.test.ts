import { describe, expect, it } from "vitest";

/* Main session, Nov 29, 2026 (checking the order 1094 safety net before it goes live): Sola's report is now read before
   hold releases and when the Admin order pages open, besides the in-call payment checks. The report call had no time
   limit, so a Sola that never answers could hold a call's payment check (Twilio gives up at 15 s) or an Admin page.
   Now it fails after 5 s, like any lookup error. */
import { solaApprovedBetween } from "@/lib/sola-phonepay";

const ENV = { SOLA_API_KEY: "test-key" };
/** A Sola that never answers: the request only ends when it is aborted. */
const silent: typeof fetch = (_u, init) =>
  new Promise((_res, rej) => {
    init?.signal?.addEventListener("abort", () => rej(new DOMException("The operation timed out.", "TimeoutError")));
  });

describe("Sola's report has a time limit", () => {
  it("a Sola that never answers fails the lookup at the limit (5 s by default; 50 ms here), never hangs", async () => {
    const t = Date.now();
    await expect(solaApprovedBetween(new Date(Date.now() - 60_000), new Date(), silent, ENV, 50)).rejects.toThrow();
    expect(Date.now() - t).toBeLessThan(2_000);
  });
  it("every request carries the limit; a normal answer is read as before", async () => {
    let signal: AbortSignal | undefined;
    const ok: typeof fetch = async (_u, init) => {
      signal = init?.signal ?? undefined;
      return new Response(JSON.stringify({ xResult: "S", xReportData: [{ xRefNum: "123", xAmount: "10.00", xEnteredDate: "11/29/2026 2:19:00 PM", xInvoice: "HU-1094" }] }));
    };
    const txns = await solaApprovedBetween(new Date(Date.now() - 60_000), new Date(), ok, ENV);
    expect(signal).toBeInstanceOf(AbortSignal);
    expect(txns).toHaveLength(1);
    expect(txns[0]).toMatchObject({ refNum: "123", amountCents: 1000, invoice: "HU-1094" });
  });
});
