import { describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({ s: {} as Record<string, unknown> }));
vi.mock("@/lib/settings", async (orig) => ({ ...(await orig<typeof import("@/lib/settings")>()), getSettings: async () => h.s }));

describe("long list A: the accessibility page's title and description come from its own words (editable in Admin)", () => {
  it("description = the first paragraph of the Owner's words, no fixed sentence in code", async () => {
    h.s = { siteA11yStatementOn: true, siteA11yStatement: "We want everyone to use our website easily.\n\nCall us for help." };
    const { generateMetadata } = await import("@/app/accessibility/page");
    const m = await generateMetadata();
    expect(m.title).toBe("Accessibility | Hup Up Attractions");
    expect(m.description).toBe("We want everyone to use our website easily.");
    expect(m.robots).toBeUndefined();
  });
  it("off: the title says Page Unavailable, as every page that is not there", async () => {
    h.s = {};
    const { generateMetadata } = await import("@/app/accessibility/page");
    const m = await generateMetadata();
    expect(m.title).toBe("Page Unavailable | Hup Up Attractions");
    expect(m.robots).toEqual({ index: false, follow: true });
  });
});
