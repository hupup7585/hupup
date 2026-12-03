import { beforeEach, describe, expect, it, vi } from "vitest";

/* Runtime error on /api/sms/status (Nov 27, 2026; relayed by Main, Dec 2): a request that is not a form (a wrong
   Content-Type) made the route throw. Twilio always posts a form, so such a request is refused cleanly (403), and
   nothing is recorded. A real Twilio form post still works. */
const h = vi.hoisted(() => ({ calls: 0 }));
vi.mock("@/lib/sms-inbound", () => ({ handleSmsStatus: async () => void h.calls++ }));

import { POST } from "@/app/api/sms/status/route";
import { readTwilioRequest } from "@/lib/http/twilio-request";

beforeEach(() => {
  h.calls = 0;
  delete process.env.TWILIO_AUTH_TOKEN; // test mode: no signature check, as for local development
});

describe("/api/sms/status with a body that is not a form", () => {
  it("JSON, plain text or no body: refused with 403, never throws, nothing recorded", async () => {
    for (const [type, body] of [["application/json", '{"MessageStatus":"delivered"}'], ["text/plain", "hello"], ["", ""]] as const) {
      const res = await POST(new Request("https://hupup.example/api/sms/status?m=5", { method: "POST", headers: type ? { "content-type": type } : {}, body: body || undefined }));
      expect(res.status, type || "no type").toBe(403);
    }
    expect(h.calls).toBe(0);
  });
  it("a form post (as Twilio sends) is still read", async () => {
    const r = await readTwilioRequest(new Request("https://hupup.example/api/sms/status?m=5", { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: "MessageSid=SM1&MessageStatus=delivered" }));
    expect(r.body).toEqual({ MessageSid: "SM1", MessageStatus: "delivered" });
    expect(r.query.get("m")).toBe("5");
  });
});
