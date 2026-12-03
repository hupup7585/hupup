import { describe, expect, it, vi } from "vitest";

/* Deep check Dec 2, 2026, item 11 (M): an error while handling an incoming text returned HTTP 500 (Twilio error 11200,
   no reply, nobody told). Now: 200 with an empty answer and one Owner alert an hour. */
const h = vi.hoisted(() => ({ alerts: [] as string[], fail: true }));
vi.mock("@/lib/http/twilio-request", async (orig) => ({
  ...(await orig<typeof import("@/lib/http/twilio-request")>()),
  readTwilioRequest: async () => ({ ok: true, body: { From: "+18455550786", Body: "hello" }, query: new URLSearchParams() }),
}));
vi.mock("@/lib/sms-inbound", () => ({
  handleInboundSms: async () => {
    if (h.fail) throw new Error("database down");
    return { reply: "Thanks" };
  },
}));
vi.mock("@/lib/ops-alerts", () => ({ alertOwner: async (s: string) => void h.alerts.push(s) }));

import { POST } from "@/app/api/sms/incoming/route";
import { _resetSmsAlertForTests } from "@/lib/sms-incoming-alert";

const post = () => POST(new Request("https://hupup.example/api/sms/incoming", { method: "POST" }));

describe("deep check Dec 2 item 11: incoming text errors", () => {
  it("an error: 200, an empty answer, one alert an hour", async () => {
    _resetSmsAlertForTests();
    const r = await post();
    expect(r.status).toBe(200);
    expect(await r.text()).toContain("<Response/>");
    await post();
    expect(h.alerts).toEqual(["A text message could not be handled"]);
  });
  it("no error: the reply as before", async () => {
    h.fail = false;
    expect(await (await post()).text()).toContain("<Message>Thanks</Message>");
  });
});
