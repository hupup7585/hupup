import { describe, expect, it, vi } from "vitest";

/* Deep check Nov 30 W: an error on the card payment leg hangs up that leg (never a 500 = Twilio's "application error"). */
vi.mock("@/lib/http/twilio-request", async (orig) => ({ ...(await orig<typeof import("@/lib/http/twilio-request")>()), readTwilioRequest: async () => ({ ok: true, body: {}, query: new URLSearchParams() }) }));
vi.mock("@/lib/stripe-pay-voice", () => ({ handlePayVoice: async () => { throw new Error("database down"); } }));

import { POST } from "@/app/api/pay-voice/[action]/route";

describe("Deep check Nov 30 W: /api/pay-voice error", () => {
  it("answers 200 with a hang-up", async () => {
    process.env.TWILIO_PAY_AUTH_TOKEN = "t";
    const res = await POST(new Request("https://hupup.example/api/pay-voice/incoming", { method: "POST" }), { params: Promise.resolve({ action: "incoming" }) });
    expect(res.status).toBe(200);
    expect(await res.text()).toContain("<Hangup/>");
  });
});
