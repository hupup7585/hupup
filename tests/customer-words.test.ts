import { describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";

/* Abraham, Nov 28, 2026, 11:40 and 11:41 PM: every invoice and receipt line editable by the Owner, the blank guard,
   Reset to original and Undo last change (step by step), history, totals unchanged. */
const h = vi.hoisted(() => ({ redirects: [] as string[] }));
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/auth", async (orig) => ({ ...(await orig<typeof import("@/lib/auth")>()), requireOwner: async () => ({ userId: null, role: "owner", name: "Owner" }) }));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));
vi.mock("next/navigation", () => ({
  redirect: (u: string) => {
    h.redirects.push(decodeURIComponent(u));
    throw new Error("NEXT_REDIRECT");
  },
}));

import { db, schema } from "@/lib/db";
import { WORD_DEFS, checkWords, clearWordsCache, loadWords, word } from "@/lib/customer-words";
import { payBreakdown } from "@/lib/pay-breakdown";
import { resetWordsAction, saveWordsAction, undoWordsAction } from "@/app/admin/(app)/owner-settings/words/actions";

const form = (o: Record<string, string>) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(o)) f.set(k, v);
  return f;
};
const act = async (fn: (f: FormData) => Promise<void>, o: Record<string, string>) => {
  await expect(fn(form({ section: "receipt", ...o }))).rejects.toThrow("NEXT_REDIRECT");
  clearWordsCache();
  await loadWords();
  return h.redirects.at(-1)!;
};

describe("customer words", () => {
  it("the originals are today's exact words", () => {
    expect(word("receipt.secondDay")).toBe("Second day (50% off)");
    expect(word("receipt.salesTax", { percent: "8.125" })).toBe("Sales tax (8.125%)");
    expect(word("invoice.date", { date: "2026-11-29" })).toBe("Date: 2026-11-29");
    for (const d of WORD_DEFS) expect(checkWords(d.id, d.text), d.id).toBeNull();
  });
  it("the blank guard: a needed blank can't be left out, an unknown one can't be added", () => {
    expect(checkWords("receipt.salesTax", "Tax")).toMatch(/Keep \{percent\}/);
    expect(checkWords("receipt.delivery", "Delivery {amount}")).toMatch(/cannot be filled in/);
    expect(checkWords("receipt.delivery", "  ")).toMatch(/Write the words/);
    expect(checkWords("receipt.salesTax", "NY tax ({percent}%)")).toBeNull();
  });
  it("edit, then Undo last change twice steps back, then Reset to original", async () => {
    expect(await act(saveWordsAction, { id: "receipt.secondDay", text: "Extra half day" })).toMatch(/Saved/);
    expect(word("receipt.secondDay")).toBe("Extra half day");
    await act(saveWordsAction, { id: "receipt.secondDay", text: "Half day more" });
    expect(word("receipt.secondDay")).toBe("Half day more");
    await act(undoWordsAction, { id: "receipt.secondDay" });
    expect(word("receipt.secondDay")).toBe("Extra half day");
    await act(undoWordsAction, { id: "receipt.secondDay" });
    expect(word("receipt.secondDay")).toBe("Second day (50% off)");
    await act(saveWordsAction, { id: "receipt.secondDay", text: "Second half day" });
    await act(resetWordsAction, { id: "receipt.secondDay" });
    expect(word("receipt.secondDay")).toBe("Second day (50% off)");
    const versions = await db.select().from(schema.configVersions);
    expect(versions.filter((v) => v.key === "words.receipt.secondDay").length).toBeGreaterThanOrEqual(5);
    const audit = await db.select().from(schema.auditLog);
    expect(audit.some((a) => a.action === "config.words_approved_published" && a.entityId === "words.receipt.secondDay")).toBe(true);
  });
  it("a refused text changes nothing", async () => {
    expect(await act(saveWordsAction, { id: "receipt.salesTax", text: "Tax" })).toMatch(/Not saved: Keep \{percent\}/);
    expect(word("receipt.salesTax", { percent: "8.125" })).toBe("Sales tax (8.125%)");
  });
  it("the receipt uses the Owner's words and the totals stay the same", async () => {
    await act(saveWordsAction, { id: "receipt.secondDay", text: "Extra half day" });
    await act(saveWordsAction, { id: "receipt.totalDue", text: "Amount to pay" });
    const b = payBreakdown([{ order: { id: 1, status: "PENDING_PAYMENT", eventDate: "2027-01-21", pickupDate: "2027-01-25", subtotalCents: 30000, totalCents: 32000, paidCents: 0, deliveryFeeCents: 2000, taxCents: 0, taxPercent: "0", offerDiscountCents: -10000, offerNote: "Thursday to Sunday: 1.5 times the rental" }, items: [{ qty: 1, name: "Castle", unitPriceCents: 20000 }] }] as never);
    expect(b.days[0].lines).toContainEqual({ label: "Extra half day", cents: 10000 });
    expect(b.totalDueCents).toBe(32000);
    const { BREAKDOWN_LABELS } = await import("@/lib/pay-breakdown");
    expect(BREAKDOWN_LABELS.totalDue).toBe("Amount to pay");
    await act(resetWordsAction, { id: "receipt.secondDay" });
    await act(resetWordsAction, { id: "receipt.totalDue" });
  });
  it("the invoice and its preview use the words; the page is Owner only", () => {
    const inv = readFileSync("src/components/InvoiceDocument.tsx", "utf8");
    for (const id of ["invoice.billTo", "invoice.subtotal", "invoice.balanceDue", "invoice.colDescription"]) expect(inv).toContain(`word("${id}")`);
    const page = readFileSync("src/app/admin/(app)/owner-settings/words/page.tsx", "utf8");
    expect(page).toContain("await requireOwner();");
    expect(page).toContain("data-words-preview");
  });
});
