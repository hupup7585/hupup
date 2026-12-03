import { describe, expect, it, vi } from "vitest";

/* Addenda 2 and 3 (Abraham, Dec 2, 2026): every Books option shows all its choices on the screen, the default and the
   one on now marked, custom value boxes right there; and each choice saves. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));
vi.mock("@/lib/auth", async (orig) => ({ ...(await orig<typeof import("@/lib/auth")>()), requireOwner: async () => ({ userId: null, role: "owner" }) }));

import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { BOOKS_OPTIONS, booksOptionNow, optionsForForm, type BooksOptionKey } from "@/lib/books-options";
import BooksOptionsForm from "@/app/admin/(app)/bookkeeping/BooksOptionsForm";
import { saveBooksOptionsAction } from "@/app/admin/(app)/bookkeeping/books-options-actions";

const allOk = BOOKS_OPTIONS.filter((o) => o.accountant).map((o) => o.key);
const render = (initial: Record<string, string>) => renderToStaticMarkup(createElement(BooksOptionsForm, { options: optionsForForm(), initial, accountant: allOk }));

describe("Books Options: every choice shows", () => {
  it("each option and each of its choices is on the screen; the default is marked", () => {
    // the options shown only after another choice: turn those on so they show too
    const initial: Record<string, string> = {};
    for (const o of BOOKS_OPTIONS) if (o.showWhen) initial[o.showWhen[0]] = o.showWhen[1];
    const html = render(initial);
    for (const o of BOOKS_OPTIONS) {
      expect(html, o.key).toContain(`data-books-option="${o.key}"`);
      for (const c of o.choices ?? []) expect(html, `${o.key}:${c.value}`).toContain(`data-books-choice="${c.value}"`);
    }
    expect((html.match(/data-default-choice/g) ?? []).length).toBe(BOOKS_OPTIONS.filter((o) => o.choices?.length).length);
    expect((html.match(/data-text-now/g) ?? []).length).toBe(BOOKS_OPTIONS.filter((o) => o.text).length);
  });

  it("the choice on now is marked", () => {
    const o = BOOKS_OPTIONS.find((x) => x.key === "booksPhoneCardWord")!;
    const html = render({ booksPhoneCardWord: "cardPhone" });
    const part = html.slice(html.indexOf(`data-books-option="${o.key}"`));
    expect(part.slice(part.indexOf('data-books-choice="cardPhone"'), part.indexOf('data-books-choice="solaPhonePay"'))).toContain("data-on-now");
  });
});

describe("Books Options: every choice saves", () => {
  for (const o of BOOKS_OPTIONS) {
    const tries = o.choices ? o.choices.map((c) => c.value).filter(Boolean) : o.text && !o.text.check(o.text.placeholder ?? "") && o.text.placeholder ? [o.text.placeholder] : [];
    if (!tries.length) continue;
    it(o.key, async () => {
      for (const v of tries) {
        const r = await saveBooksOptionsAction({ [o.key]: v }, allOk);
        expect(r.ok, `${o.key}=${v}: ${r.message}`).toBe(true);
        const now = await booksOptionNow(o.key as BooksOptionKey);
        // a number may be saved in its short form (0.00 as 0)
        if (/^[\d.]+$/.test(v)) expect(Number(now)).toBe(Number(v));
        else expect(now).toBe(v);
      }
      expect((await saveBooksOptionsAction({ [o.key]: "" }, allOk)).ok).toBe(true);
    });
  }
});
