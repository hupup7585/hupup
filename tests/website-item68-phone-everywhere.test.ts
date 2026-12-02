import { readFileSync } from "node:fs";
import { beforeAll, describe, expect, it, vi } from "vitest";

/*
 * Deep check Dec 2, 2026, 10:50 ET (website plan item 68): the phone and email the website shows come from Admin
 * everywhere on the website: the Privacy and Terms contact lines, the site's description, the home page's share
 * description, the share picture and the page-not-found screen. Kept on the hotline number, with the reason in Admin:
 * SMS Terms (the texting registration), the pay page and the page after paying (the pay line), and the crash screen
 * (it cannot read Admin). This test publishes a new phone and email and checks none of those places shows the old ones.
 */
const h = vi.hoisted(() => ({ og: null as unknown }));
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/app/fonts", () => ({ inter: { variable: "" }, poppins: { variable: "" } }));
vi.mock("next/og", () => ({ ImageResponse: class { constructor(el: unknown) { h.og = el; } } }));
vi.mock("next/navigation", () => ({ notFound: () => { throw new Error("NOT_FOUND"); }, redirect: () => undefined }));

import { createElement, isValidElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { saveSetting } from "@/lib/settings";

const OLD = "(845) 777-7585";
const NEW = "(845) 555-0199";
const NEW_EMAIL = "hello@example.com";

/** Every string under an element, without rendering async components (LegalPage). */
function text(n: ReactNode): string {
  if (n == null || typeof n === "boolean") return "";
  if (typeof n === "string" || typeof n === "number") return String(n);
  if (Array.isArray(n)) return n.map(text).join(" ");
  if (isValidElement(n)) return text((n.props as { children?: ReactNode }).children);
  return "";
}

beforeAll(async () => {
  process.env.PUBLIC_BASE_URL = "https://hupup.example";
  await saveSetting("siteBusinessPhone" as never, NEW as never);
  await saveSetting("siteBusinessEmail" as never, NEW_EMAIL as never);
});

describe("the website's phone and email follow Admin everywhere", () => {
  it("Privacy and Terms contact lines", async () => {
    for (const mod of ["@/app/privacy/page", "@/app/terms/page"]) {
      const el = await (await import(mod)).default();
      const t = text(el);
      expect(t, mod).toContain(NEW);
      expect(t, mod).toContain(NEW_EMAIL);
      expect(t, mod).not.toContain(OLD);
    }
  });

  it("the site's description and the home page's share description", async () => {
    const layout = await (await import("@/app/layout")).generateMetadata();
    expect(layout.description).toContain(NEW);
    expect(layout.description).not.toContain(OLD);
    const home = await (await import("@/app/page")).generateMetadata();
    const og = JSON.stringify(home.openGraph);
    expect(og).toContain(NEW);
    expect(og).not.toContain(OLD);
  });

  it("the share picture", async () => {
    await (await import("@/app/opengraph-image")).default();
    const html = renderToStaticMarkup(h.og as never);
    expect(html).toContain(`Call to Book ${NEW}`);
    expect(html).not.toContain(OLD);
  });

  it("the page-not-found screen (the crash screen keeps the hotline: it cannot read Admin)", async () => {
    const el = await (await import("@/app/not-found")).default();
    const html = renderToStaticMarkup(el);
    expect(html).toContain(NEW);
    expect(html).toContain("tel:+18455550199");
    expect(html).toContain(NEW_EMAIL);
    expect(html).not.toContain(OLD);
    const ErrorScreen = (await import("@/components/site/ErrorScreen")).default;
    expect(renderToStaticMarkup(createElement(ErrorScreen))).toContain(OLD); // error.tsx / global-error: hotline
  });

  it("no number is written into those pages any more; SMS Terms and the pay pages keep the hotline, as Admin says", async () => {
    for (const f of ["src/app/privacy/page.tsx", "src/app/terms/page.tsx", "src/app/page.tsx", "src/app/opengraph-image.tsx", "src/app/not-found.tsx"]) {
      expect(readFileSync(f, "utf8").replace(/\/\/[^\n]*|\/\*[\s\S]*?\*\//g, ""), f).not.toContain(OLD);
    }
    const { configExplanation } = await import("@/lib/config-explanations");
    expect(configExplanation("siteBusinessPhone")!.what).toMatch(/text message terms page \(it must match the texting registration\), the pay page and the page after paying/);
  });
});
