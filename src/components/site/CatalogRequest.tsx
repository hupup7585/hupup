"use client";

import { useActionState, useState } from "react";
import { keepFormSubmit } from "@/lib/keep-form-submit";
import { requestCatalogAction, textCatalogAction, verifyCatalogCodeAction } from "@/app/catalog-actions";
import { DRAFT_CODE_WORDS, type CodeWords } from "@/lib/signup-code-copy";
import { titleCase } from "@/lib/title-case";
import { CATALOG_EMAIL_BUTTON, CATALOG_FORM_DRAFT, CATALOG_TEXT_BUTTON, CATALOG_TEXT_CONSENT, CATALOG_TEXT_FINE_PRINT } from "@/lib/catalog-request-copy";

/* Balanced look (Abraham, Nov 18, 2026): between the first and the formal version. White inputs with a light-blue border,
   yellow email button and light-blue text button with navy text, medium corners; both rows lined up (same input width,
   same button width and height); on phones each box above its button, full width. */
const INPUT = "h-11 w-full min-w-0 rounded-xl border border-[#9FCFF7] bg-white px-4 text-[17px] text-hu-deep outline-none placeholder:text-[#B8C2CF] focus:border-hu-deep focus:ring-1 focus:ring-hu-deep sm:h-12 sm:w-auto sm:flex-1";
const BUTTON = "h-11 w-full shrink-0 whitespace-nowrap rounded-xl px-5 text-base font-bold text-hu-deep transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-hu-deep disabled:opacity-60 sm:h-12 sm:w-60 sm:text-[17px]";

/** Website Phase W8 (Nov 30, 2026): the buttons and box hints come from Admin; these are the starting words. */
const CATALOG_WORDS_DEFAULT = { email: CATALOG_EMAIL_BUTTON, text: CATALOG_TEXT_BUTTON, emailHint: CATALOG_FORM_DRAFT.placeholder, phoneHint: CATALOG_FORM_DRAFT.phonePlaceholder };

/** The "Email me the catalog" box (Abraham, Nov 18, 2026). The text-CATALOG line was removed (Abraham, Nov 24, 2026). */
export default function CatalogRequest({ words = CATALOG_WORDS_DEFAULT, textMode = "today", codeWords: SIGNUP_CODE_WORDS = DRAFT_CODE_WORDS }: { codeWords?: CodeWords; words?: { email: string; text: string; emailHint: string; phoneHint: string }; textMode?: "today" | "code" | "email" | "reply" }) {
  const [state, action, pending] = useActionState(requestCatalogAction, null);
  const [tState, tAction, tPending] = useActionState(textCatalogAction, null);
  // WB-36 code: the code box after the code was texted
  const [cState, cAction, cPending] = useActionState(verifyCatalogCodeAction, null);
  const codeFor = cState?.codeSent ? cState.phone : cState ? null : tState?.codeSent ? tState.phone : null;
  // Plan A (Abraham, Nov 27, 2026): the box starts unticked; the text button stays off until it is ticked
  const [agreed, setAgreed] = useState(false);
  return (
    <div className="mt-2" data-catalog-request>
      <form action={action} onSubmit={keepFormSubmit(action)} className="mt-4 flex flex-col gap-2 sm:flex-row sm:gap-3" data-catalog-email-form>
        <label className="sr-only" htmlFor="catalog-email">Email Address</label>
        <input id="catalog-email" name="email" type="email" required autoComplete="email" placeholder={words.emailHint} className={INPUT} />
        {/* left empty by people; robots fill it */}
        <input name="website" tabIndex={-1} autoComplete="off" className="hidden" aria-hidden />
        <button disabled={pending} className={`${BUTTON} bg-[#8CCBFF] hover:bg-[#74BEF9]`}>
          {titleCase(words.email)}
        </button>
      </form>
      {state?.message && (
        <p role="status" className={`mt-2 text-sm font-semibold sm:text-base ${state.ok ? "text-[#13895C]" : "text-[#C83A2F]"}`}>
          {state.message}
        </p>
      )}
      {/* Text me the catalog (Abraham, Nov 18, 2026); WB-36: off in "email" mode */}
      {textMode !== "email" && !codeFor && (
      <form action={tAction} onSubmit={keepFormSubmit(tAction)} className="mt-3" data-catalog-text-form>
        <div className="flex flex-col gap-2 sm:flex-row sm:gap-3">
          <label className="sr-only" htmlFor="catalog-phone">Cell Phone Number</label>
          <input id="catalog-phone" name="phone" type="tel" required inputMode="tel" autoComplete="tel" placeholder={words.phoneHint} className={INPUT} />
          <input name="website" tabIndex={-1} autoComplete="off" className="hidden" aria-hidden />
          <button disabled={tPending || !agreed} className={`${BUTTON} bg-[#8CCBFF] hover:bg-[#74BEF9]`} data-catalog-text-button>
            {titleCase(words.text)}
          </button>
        </div>
        <label className="mt-2 flex items-start gap-2 text-[15px] text-hu-deep" data-catalog-consent>
          <input type="checkbox" name="consent" value="yes" checked={agreed} onChange={(e) => setAgreed(e.target.checked)} className="mt-1 h-4 w-4 shrink-0 accent-hu-deep" />
          <span>{CATALOG_TEXT_CONSENT}</span>
        </label>
        <p className="mt-1 text-xs text-[#5B6B7F] sm:text-sm" data-catalog-fine-print data-sms-grey-line>
          {CATALOG_TEXT_FINE_PRINT}
        </p>
      </form>
      )}
      {textMode === "code" && codeFor && (
        <form action={cAction} onSubmit={keepFormSubmit(cAction)} className="mt-3 flex flex-col gap-2 sm:flex-row sm:gap-3" data-catalog-code-form>
          <input type="hidden" name="phone" value={codeFor} />
          <input name="website" tabIndex={-1} autoComplete="off" className="hidden" aria-hidden />
          <label className="sr-only" htmlFor="catalog-code">{titleCase(SIGNUP_CODE_WORDS.label)}</label>
          <input id="catalog-code" name="code" required inputMode="numeric" autoComplete="one-time-code" maxLength={6} placeholder={titleCase(SIGNUP_CODE_WORDS.label)} className={INPUT} />
          <button disabled={cPending} className={`${BUTTON} bg-[#8CCBFF] hover:bg-[#74BEF9]`} data-catalog-code-button>
            {cPending ? SIGNUP_CODE_WORDS.buttonPending : titleCase(SIGNUP_CODE_WORDS.button)}
          </button>
        </form>
      )}
      {cState?.message && (
        <p role="status" className={`mt-2 text-sm font-semibold sm:text-base ${cState.ok ? "text-[#13895C]" : "text-[#C83A2F]"}`}>
          {cState.message}
        </p>
      )}
      {!cState && tState?.message && (
        <p role="status" className={`mt-2 text-sm font-semibold sm:text-base ${tState.ok ? "text-[#13895C]" : "text-[#C83A2F]"}`}>
          {tState.message}
        </p>
      )}
    </div>
  );
}
