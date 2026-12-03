import { describe, expect, it, vi } from "vitest";

/* Long list C (Dec 3, 2026): the text sign-up code limits are Admin numbers (3 per phone, 10 per address, 5 tries). */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import { saveSetting } from "@/lib/settings";
import { checkSignUpCode, codeLimits, createSignUpCode } from "@/lib/signup-code";

const ask = (phone: string, ip: string) => createSignUpCode({ phone, ip, userAgent: "UA", orders: false, promo: true, firstName: "", pageUrl: "/" });

describe("sign-up code limits", () => {
  it("today's numbers by default", async () => {
    expect(await codeLimits()).toEqual({ perPhone: 3, perIp: 10, tries: 5 });
  });
  it("the per-phone limit follows the Owner's number", async () => {
    await saveSetting("signupCodesPerPhoneHour" as never, "1" as never);
    expect(await ask("+18455550401", "203.0.113.201")).not.toBe("limit");
    expect(await ask("+18455550401", "203.0.113.202")).toBe("limit");
    await saveSetting("signupCodesPerPhoneHour" as never, "3" as never);
  });
  it("the per-address limit follows the Owner's number", async () => {
    await saveSetting("signupCodesPerIpHour" as never, "2" as never);
    expect(await ask("+18455550411", "203.0.113.210")).not.toBe("limit");
    expect(await ask("+18455550412", "203.0.113.210")).not.toBe("limit");
    expect(await ask("+18455550413", "203.0.113.210")).toBe("limit");
    await saveSetting("signupCodesPerIpHour" as never, "10" as never);
  });
  it("wrong tries follow the Owner's number", async () => {
    await saveSetting("signupCodeWrongTries" as never, "2" as never);
    const made = await ask("+18455550421", "203.0.113.220");
    expect(made).not.toBe("limit");
    const bad = (made as { code: string }).code === "000000" ? "111111" : "000000";
    expect(await checkSignUpCode("+18455550421", bad)).toMatchObject({ reason: "wrong" });
    expect(await checkSignUpCode("+18455550421", bad)).toMatchObject({ reason: "too_many_tries" });
    expect(await checkSignUpCode("+18455550421", (made as { code: string }).code)).toMatchObject({ ok: false });
    await saveSetting("signupCodeWrongTries" as never, "5" as never);
  });
});
