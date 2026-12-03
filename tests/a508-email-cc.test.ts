import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { SETTING_DEFAULTS } from "@/lib/settings";
import { copyList } from "@/lib/inbox";

/* A508 / CR-B95: CC and BCC on a new Admin email (emailCcOn, Off). */
describe("CC and BCC", () => {
  it("Off by default; the action checks the switch; the form shows the boxes only when on", () => {
    expect(SETTING_DEFAULTS.emailCcOn).toBe(false);
    expect(readFileSync("src/app/admin/(app)/inbox/actions.ts", "utf8")).toContain("emailCcOn !== true");
    expect(readFileSync("src/app/admin/(app)/inbox/[id]/ReplyForm.tsx", "utf8")).toContain("{props.ccOn && (");
  });
  it("addresses are checked, deduplicated and capped at 10", () => {
    expect(copyList("")).toEqual([]);
    expect(copyList("A@x.com, b@x.com; a@x.com")).toEqual(["a@x.com", "b@x.com"]);
    expect(copyList("not-an-address")).toBeNull();
    expect(copyList(Array.from({ length: 11 }, (_, i) => `p${i}@x.com`).join(","))).toBeNull();
  });
  it("copies never go while a test address is set", () => {
    const n = readFileSync("src/lib/notify.ts", "utf8");
    expect(n).toContain("...(route.to === to && opts.cc?.length ? { cc: opts.cc } : {})");
    expect(n).toContain("...(route.to === to && opts.bcc?.length ? { bcc: opts.bcc } : {})");
  });
});
