import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { createElement } from "react";

/* Deep check Nov 30, 11:58 AM ET, B22: the add-time button compared the hold's end with the phone's own clock, so a
   phone 10 minutes fast never showed it. It uses the server's clock (the difference taken when the page loads). */
vi.mock("@/app/pay/[orderId]/actions", () => ({ addTimeAction: async () => ({ ok: false }) }));

describe("deep check 11:58 B22", () => {
  it("a phone clock 10 minutes fast still shows the button 30 seconds before the end", async () => {
    const { default: AddTimeButton } = await import("@/app/pay/[orderId]/AddTimeButton");
    const server = Date.now() - 10 * 60_000; // the server's time; this machine plays a phone 10 minutes fast
    const props = { orderId: 1, token: "t", until: new Date(server + 30_000).toISOString(), warnMs: 60_000, usesLeft: 2, label: "Need More Time? Add 3 Minutes", serverNow: new Date(server).toISOString() };
    expect(renderToStaticMarkup(createElement(AddTimeButton, props))).toContain("data-add-time");
    // the hold really over on the server: no button
    expect(renderToStaticMarkup(createElement(AddTimeButton, { ...props, until: new Date(server - 1000).toISOString() }))).toBe("");
  });
});
