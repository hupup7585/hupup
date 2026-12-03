import { afterEach, describe, expect, it, vi } from "vitest";

/* Long list A (Dec 3, 2026): when saving an inquiry fails, the form follows the Owner's form failure line (WB-46):
   today = the error page (the failure is passed on); a chosen line = shown on the form. */
const h = vi.hoisted(() => ({ fail: false }));
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("next/headers", () => ({ headers: async () => new Headers({ "x-forwarded-for": "198.51.100.90" }) }));
vi.mock("@/lib/inquiries", async (orig) => {
  const real = await orig<typeof import("@/lib/inquiries")>();
  return { ...real, submitInquiry: async (...a: Parameters<typeof real.submitInquiry>) => { if (h.fail) throw new Error("database down"); return real.submitInquiry(...a); } };
});

import { saveSetting } from "@/lib/settings";
import { sendContactInquiry } from "@/app/contact/actions";

const env = { ...process.env };
afterEach(() => {
  process.env = { ...env };
  h.fail = false;
});
const form = () => {
  const f = new FormData();
  for (const [k, v] of Object.entries({ name: "A", phone: "8455550501", interest: "Bounce house" })) f.set(k, v);
  return f;
};

describe("inquiry form failure", () => {
  it("today: the failure goes to the error page; with a chosen line, the form shows it", async () => {
    Object.assign(process.env, { VERCEL_ENV: "preview" });
    await saveSetting("siteInquiryFormOn" as never, true as never);
    h.fail = true;
    await expect(sendContactInquiry({}, form())).rejects.toThrow(/database down/);
    await saveSetting("siteFormDownLine" as never, "errorpage" as never);
    const r = await sendContactInquiry({}, form());
    expect(r.error).toMatch(/Please try again in a few minutes/);
    h.fail = false;
    expect(await sendContactInquiry({}, form())).toEqual({ done: true });
  });
});
