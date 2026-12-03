import { describe, expect, it, vi } from "vitest";

/* Books audit (Dec 3, 2026): a Books receipt or record file is checked by its first bytes, not the type the browser
   says; a file that is not a PDF or photo is refused, and the real type is saved. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));
vi.mock("next/navigation", () => ({ redirect: (u: string) => { throw new Error(`REDIRECT ${decodeURIComponent(u)}`); } }));
const me = { userId: null as number | null, role: "owner", name: "Owner", phone: "" };
vi.mock("@/lib/auth", async (orig) => ({ ...(await orig<typeof import("@/lib/auth")>()), currentStaff: async () => me, requireOwner: async () => me, requireStaff: async () => me }));

import { db, schema } from "@/lib/db";
import { saveSetting } from "@/lib/settings";

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10, 0, 0, 0, 13]);
const send = async (bytes: Uint8Array, type: string) => {
  const { addRecordAction } = await import("@/app/admin/(app)/bookkeeping/actions");
  const f = new FormData();
  f.set("kind", "insurance");
  f.set("title", "Liability");
  f.set("file", new File([bytes as BlobPart], "receipt.png", { type }));
  try {
    await addRecordAction(f);
  } catch (e) {
    return String((e as Error).message);
  }
  return "";
};

describe("Books audit: uploads checked by their bytes", () => {
  it("a web page named .png and sent as a photo is refused; nothing is saved", async () => {
    await saveSetting("booksRecords", "on");
    expect(await send(new TextEncoder().encode("<html><script>x</script>"), "image/png")).toMatch(/PDF or a photo/);
    expect(await db.select().from(schema.bookFiles)).toEqual([]);
  });
  it("a real PNG is saved with its real type, whatever the browser said", async () => {
    expect(await send(PNG, "image/jpeg")).toMatch(/saved/);
    const [f] = await db.select().from(schema.bookFiles);
    expect(f.contentType).toBe("image/png");
  });
});
