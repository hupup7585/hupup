import { afterEach, describe, expect, it, vi } from "vitest";
import { readTwilioRequest } from "@/lib/http/twilio-request";

/* Deep check Dec 2, 2026, item 13 (M): with no Twilio token, unsigned requests were accepted on any server not built
   in production mode, including a Vercel preview. Now only off Vercel (local development and the simulate-call script). */
const req = () => new Request("https://hupup.example/api/voice/incoming", { method: "POST", body: new URLSearchParams({ From: "+18455550786" }) });

describe("deep check Dec 2 item 13: no token", () => {
  afterEach(() => vi.unstubAllEnvs());
  it("local development: allowed as before", async () => {
    vi.stubEnv("VERCEL", "");
    expect((await readTwilioRequest(req(), "")).ok).toBe(true);
  });
  it("on a Vercel server: refused", async () => {
    vi.stubEnv("VERCEL", "1");
    expect((await readTwilioRequest(req(), "")).ok).toBe(false);
  });
  it("with a token and no signature: refused as before", async () => {
    vi.stubEnv("VERCEL", "");
    expect((await readTwilioRequest(req(), "secret")).ok).toBe(false);
  });
});
