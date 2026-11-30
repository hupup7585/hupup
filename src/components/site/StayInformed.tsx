"use client";

import { useActionState } from "react";
import { signUpForTexts, type SignUpState } from "@/app/text-alerts/actions";
import ConsentText from "@/components/ConsentText";
import { SectionTitle } from "@/components/site/parts";
import { SAMPLE_PHONE_CLASS, SAMPLE_PHONE_PLACEHOLDER, SMS_GREY_LINE } from "@/lib/sms-grey-line";
import { ALREADY_PROMO_LINE, PROMOS_PER_YEAR } from "@/lib/sms-consent-copy";
import { SITE_WORD_DEFAULTS } from "@/lib/site-words";
import { titleCase } from "@/lib/title-case"; // 5 a year everywhere (Abraham, Nov 26, 2026, item 4)

/**
 * Homepage "Stay Informed" (Abraham, SMS v3): promo sign-up only. The box is never checked for the customer. Since
 * decision 17 (Nov 29, 2026) a website sign-up is enrolled right away with his confirmation text (no YES step), so after
 * signing up the box shows his approved lines (Nov 30, 2026, 12:29 AM ET; editable in Admin, the same as the text
 * updates page), or, for a number already signed up, his D18 line; never "Almost done ... reply YES".
 */
export default function StayInformed({ marketingText, smsNumber, notActive, disabledReason, done = { title: SITE_WORD_DEFAULTS.siteSignupDoneTitle, line: SITE_WORD_DEFAULTS.siteSignupDoneLine }, words = { kicker: SITE_WORD_DEFAULTS.siteStayKicker, title: SITE_WORD_DEFAULTS.siteStayTitle, intro: SITE_WORD_DEFAULTS.siteStayIntro } }: { words?: { kicker: string; title: string; intro: string }; marketingText: string; smsNumber: string; notActive: string | null; disabledReason: string | null; done?: { title: string; line: string } }) {
  const [state, action, pending] = useActionState<SignUpState, FormData>(signUpForTexts, {});
  return (
    <section id="stay-informed" data-stay-informed aria-label={titleCase(words.title)} className="scroll-mt-20 bg-hu-tint py-14 sm:py-20">
      {/* Abraham: same page width, small line and title size as the other homepage sections; the form stays narrower inside */}
      <div className="mx-auto max-w-6xl px-4 sm:px-6">
        <div data-stay-informed-body className="max-w-3xl">
        <SectionTitle kicker={words.kicker} title={titleCase(words.title)} />
        <p className="mt-3 text-lg leading-relaxed">{words.intro}</p>
        <p className="mt-1 text-sm font-semibold opacity-80">Up to {PROMOS_PER_YEAR} promo texts a year, never more.</p>
        {state.ok ? (
          <div data-stay-informed-done className="mt-6 rounded-2xl border-2 border-hu-deep bg-white p-5">
            {state.alreadyPromo ? (
              <p className="text-lg font-bold" data-already-promo>{ALREADY_PROMO_LINE}</p>
            ) : (
              <>
                <p className="text-lg font-bold" data-signup-done-title>{done.title}</p>
                {state.textSent !== false && <p className="mt-2" data-signup-done-line>{done.line}</p>} {/* A11: only when a text really went out */}
              </>
            )}
          </div>
        ) : (
          <form action={action} className="mt-6 space-y-4" noValidate>
            {disabledReason && <p className="rounded-xl bg-hu-yellow/40 p-3 font-semibold">{disabledReason}</p>}
            {state.stopped && (
              <p role="alert" className="rounded-xl bg-hu-yellow/40 p-3 font-semibold">
                This number replied STOP earlier, so our texts are blocked. Text START to {smsNumber} first, then sign up again.
              </p>
            )}
            {state.error && (
              <p role="alert" className="rounded-xl bg-red-50 p-3 font-semibold text-red-800">
                {state.error}
              </p>
            )}
            <label className="block" htmlFor="stay-phone">
              <span className="font-bold">Mobile Number</span>
              <input id="stay-phone" name="phone" type="tel" inputMode="tel" autoComplete="tel-national" required placeholder={SAMPLE_PHONE_PLACEHOLDER} className={`mt-1 block w-full rounded-xl border-2 border-hu-deep/30 bg-white px-4 py-3 text-lg focus:border-hu-deep focus:outline-none ${SAMPLE_PHONE_CLASS}`} />
            </label>
            <input type="hidden" name="source" value="/" />
            {/* A28: display none (as the catalog form), so browser address autofill never fills it and drops a real sign-up */}
            <input name="company" type="text" tabIndex={-1} autoComplete="off" aria-hidden className="hidden" />
            <label className="flex cursor-pointer items-start gap-3 rounded-2xl bg-white p-4">
              <input type="checkbox" name="marketing" className="mt-1 h-6 w-6 shrink-0 accent-hu-deep" />
              <span className="text-base leading-relaxed">
                <ConsentText text={marketingText} />
              </span>
            </label>
            {/* Abraham, Nov 27, 2026 (item 5): the grey line is only this sentence; STOP and HELP come in the first text */}
            <p className="text-sm text-hu-deep/75" data-sms-grey-line>
              {SMS_GREY_LINE}
            </p>
            {notActive ? (
              <p data-not-active="stay-informed" className="rounded-xl bg-hu-yellow/40 p-3 font-semibold">
                {notActive}
              </p>
            ) : (
              <button type="submit" disabled={pending || Boolean(disabledReason)} className="hu-btn disabled:opacity-60">
                {pending ? "Signing up..." : "Sign Me Up"}
              </button>
            )}
          </form>
        )}
        <p className="mt-4 text-base">Or text JOIN to {smsNumber}.</p>
        </div>
      </div>
    </section>
  );
}
