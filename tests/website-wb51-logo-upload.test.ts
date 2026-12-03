import { describe, expect, it, vi } from "vitest";

/* WB-51 (deep check website, Dec 2, 2026): the logo by link (today), upload, or both; upload type and size limits;
   today's logo when nothing usable is set. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import { readFileSync } from "node:fs";
import { checkLogoUrl } from "@/lib/site-colors";
import { LOGO_MAX_BYTES, checkLogoFile, chosenLogo, uploadedLogo } from "@/lib/logo-upload";
import { saveSetting } from "@/lib/settings";
import { getSiteContent } from "@/lib/site-content";

const LINK = "https://cdn.example.com/logo.png";
const UP = "/api/catalog-photo/catalog/logo/0b6f2e1a-1111-4c2d-9e3f-123456789abc.png";
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0x0d, 0x49, 0x48, 0x44, 0x52]);

describe("WB-51: logo link or upload", () => {
  it("(a) url (default): the link, or today's logo", () => {
    expect(chosenLogo({}, checkLogoUrl)).toBeNull();
    expect(chosenLogo({ siteLogoUrl: LINK, siteLogoUploaded: UP }, checkLogoUrl)).toBe(LINK);
    expect(chosenLogo({ siteLogoUrl: "http://not-secure/logo.png" }, checkLogoUrl)).toBeNull();
  });
  it("(b) upload: the uploaded picture, or today's logo (never the link)", () => {
    expect(chosenLogo({ siteLogoSource: "upload", siteLogoUrl: LINK, siteLogoUploaded: UP }, checkLogoUrl)).toBe(UP);
    expect(chosenLogo({ siteLogoSource: "upload", siteLogoUrl: LINK }, checkLogoUrl)).toBeNull();
  });
  it("(c) both: upload first, then the link", () => {
    expect(chosenLogo({ siteLogoSource: "both", siteLogoUrl: LINK, siteLogoUploaded: UP }, checkLogoUrl)).toBe(UP);
    expect(chosenLogo({ siteLogoSource: "both", siteLogoUrl: LINK }, checkLogoUrl)).toBe(LINK);
  });
  it("only our own uploaded addresses count", () => {
    expect(uploadedLogo({ siteLogoUploaded: "https://evil.example/x.png" })).toBeNull();
    expect(uploadedLogo({ siteLogoUploaded: "/api/catalog-photo/catalog/products/1-abc.png" })).toBeNull();
    expect(uploadedLogo({ siteLogoUploaded: UP })).toBe(UP);
  });
  it("upload limits: a picture (PNG, JPG, WebP), at most 1 MB", async () => {
    expect(await checkLogoFile(new Uint8Array())).toEqual({ error: "Choose a picture to upload." });
    expect(await checkLogoFile(new TextEncoder().encode("<svg onload=alert(1)>"))).toMatchObject({ error: expect.stringMatching(/isn't a picture/) });
    expect(await checkLogoFile(PNG)).toEqual({ type: "image/png" });
    const big = new Uint8Array(LOGO_MAX_BYTES + 1);
    big.set(PNG);
    expect(await checkLogoFile(big)).toEqual({ error: "Keep the logo under 1 MB." });
  });
  it("the website shows the chosen logo; the photo route serves logo pictures; the action is Owner only", async () => {
    await saveSetting("siteLogoSource" as never, "upload" as never);
    await saveSetting("siteLogoUploaded" as never, UP as never);
    expect((await getSiteContent()).logoUrl).toBe(UP);
    await saveSetting("siteLogoSource" as never, "url" as never);
    expect((await getSiteContent()).logoUrl).not.toBe(UP);
    expect(readFileSync("src/app/api/catalog-photo/[...key]/route.ts", "utf8")).toContain("(products|categories|text|logo|photos)");
    const action = readFileSync("src/app/admin/(app)/website/logo-actions.ts", "utf8");
    expect(action).toContain("requireOwner(\"/admin/website\")");
    expect(action).toContain("checkLogoFile(data)");
  });
});
