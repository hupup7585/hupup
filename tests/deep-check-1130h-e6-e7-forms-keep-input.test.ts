import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";

/* Deep check Nov 30, 2026 21:00 E6 / E7 (website): React 19 resets a <form action> after every run, so an error
   answer ("Please check at least one box to sign up.") wiped the phone, name and boxes, and the catalog consent box
   showed unticked while the page still counted it ticked. The forms now send through onSubmit (no reset). */
const transitions: Array<() => void> = [];
vi.mock("react", async (orig) => ({ ...(await orig<typeof import("react")>()), startTransition: (fn: () => void) => (transitions.push(fn), fn()) }));

import { keepFormSubmit } from "@/lib/keep-form-submit";

describe("E6 / E7 website forms keep what the customer typed", () => {
  it("the handler stops the browser's own submit and runs the action with the form's data, inside a transition", () => {
    const dispatch = vi.fn();
    const fd = new FormData();
    fd.set("phone", "8457777585");
    const form = {} as HTMLFormElement;
    const preventDefault = vi.fn();
    keepFormSubmit(dispatch, (f) => (expect(f).toBe(form), fd))({ preventDefault, currentTarget: form } as never);
    expect(preventDefault).toHaveBeenCalledOnce();
    expect(dispatch).toHaveBeenCalledWith(fd);
    expect(transitions).toHaveLength(1);
  });

  it.each([
    ["src/app/text-alerts/SignUpForm.tsx", ["action"]],
    ["src/components/site/StayInformed.tsx", ["action"]],
    ["src/components/site/CatalogRequest.tsx", ["action", "tAction", "cAction"]], // + WB-36 code box
  ])("%s sends every form through keepFormSubmit", (file, actions) => {
    const src = readFileSync(file, "utf8");
    const forms = src.match(/<form [^>]*>/g) ?? [];
    expect(forms).toHaveLength(actions.length);
    actions.forEach((a, i) => expect(forms[i]).toContain(`onSubmit={keepFormSubmit(${a})}`));
  });
});
