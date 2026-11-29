import { describe, expect, it, vi } from "vitest";

/* Deep check Nov 29, 2026 05:58 (S36 NOT FIXED in more places): letters or 11+ digit ids answer "not found" (never a
   database error / 500) in the Bookkeeping file and invoice pages, the promo picture original, the Inbox email and sent
   email pages, the voicemail actions, Record payment and the duplicates merge. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
const owner = vi.hoisted(() => async () => ({ userId: 1, role: "owner", name: "Owner", phone: "+18455550100", sessionId: 1 }));
vi.mock("@/lib/auth", async (orig) => ({ ...(await orig<typeof import("@/lib/auth")>()), currentStaff: owner, requireStaff: owner, requireAdmin: owner, requireOwner: owner }));
vi.mock("@/lib/books", async (orig) => ({ ...(await orig<typeof import("@/lib/books")>()), requireBooks: owner, canUseBooks: async () => true }));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));
vi.mock("next/navigation", () => ({ notFound: () => { throw new Error("NOT_FOUND"); }, redirect: (u: string) => { throw new Error(`REDIRECT ${u}`); } }));

import { GET as bookFile } from "@/app/admin/(app)/bookkeeping/files/[id]/route";
import { GET as promoOriginal } from "@/app/api/admin/promo-pictures/[id]/original/route";
import InvoicePage from "@/app/admin/(app)/bookkeeping/invoice/[id]/page";
import InboxEmailPage from "@/app/admin/(app)/inbox/[id]/page";
import SentEmailPage from "@/app/admin/(app)/inbox/sent/[id]/page";
import { recordPaymentAction } from "@/app/admin/(app)/orders/actions";
import { mergeGroupAction } from "@/app/admin/(app)/customers/duplicates/actions";

const bad = ["abc", "123456789012"];
const ctx = (id: string) => ({ params: Promise.resolve({ id }) });
const req = new Request("http://localhost/x");

describe("S36 rest: bad ids are 'not found'", () => {
  it("routes answer 404", async () => {
    for (const id of bad) {
      expect((await bookFile(req, ctx(id))).status).toBe(404);
      expect((await promoOriginal(req, ctx(id))).status).toBe(404);
    }
  });
  it("pages answer not found", async () => {
    for (const id of bad) {
      await expect(InvoicePage({ params: Promise.resolve({ id }), searchParams: Promise.resolve({}) } as never)).rejects.toThrow("NOT_FOUND");
      await expect(InboxEmailPage({ params: Promise.resolve({ id }) } as never)).rejects.toThrow("NOT_FOUND");
      await expect(SentEmailPage({ params: Promise.resolve({ id }) } as never)).rejects.toThrow("NOT_FOUND");
    }
  });
  it("actions refuse with a message", async () => {
    expect((await recordPaymentAction(123456789012, "10.00", "cash")).ok).toBe(false);
    expect((await mergeGroupAction(123456789012, [1])).ok).toBe(false);
  });
});
