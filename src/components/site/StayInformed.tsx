"use client";

import { useActionState, useState } from "react";
import { keepFormSubmit } from "@/lib/keep-form-submit";
import { signUpForTexts, type SignUpState } from "@/app/text-alerts/actions";
import ConsentText from "@/components/ConsentText";
import { SectionTitle } from "@/components/site/parts";
import { SAMPLE_PHONE_CLASS, SAMPLE_PHONE_PLACEHOLDER, SMS_GREY_LINE } from "@/lib/sms-grey-line";
import { ALREADY_PROMO_LINE, PROMOS_PER_YEAR } from "@/lib/sms-consent-copy"; // 5 a year everywhere (Abraham, Nov 26, 2026, item 4)
import SignUpCodeStep from "@/components/site/SignUpCodeStep";
import { PROMO_JOINED_LINE, type CodeWords } from "@/lib/signup-code-copy";
import { SITE_WORD_DEFAULTS } from "@/lib/site-words";
import { titleCase } from "@/lib/title-case";

/**
 * Homepage "Stay Informed" (Abraham, SMS v3): promo sign-up only. The box is never checked for the customer.
 * Deep check Nov 30 03:00 Z4: since decision 17 the number is signed up at once (no YES), so the homepage shows the same
 * approved lines as /text-alerts: Abraham's done title and line (Nov 30, 12:29 AM), or his D18 line when the number is
 * already on the promotions list (no text is sent then).
 */
type Props = { greyLine?: string; samplePhone?: boolean; codeWords?: CodeWords; phoneExample?: string | null; joinedLine?: string; words?: { kicker: string; title: string; intro: string }; marketingText: string; smsNumber: string; notActive: string | null; disabledReason: string | null; done?: { title: string; line: string } };

/** "Start Over" on the code step brings back an empty form (a new round). */
export default function StayInformed(props: Props) {
  const [round, setRound] = useState(0);
  return <StayInformedRound key={round} {...props} onStartOver={() => setRound((r) => r + 1)} />;
}

function StayInformedRound({ greyLine = SMS_GREY_LINE, samplePhone = true, codeWords, phoneExample = null, marketingText, smsNumber, notActive, disabledReason, words = { kicker: SITE_WORD_DEFAULTS.siteStayKicker, title: SITE_WORD_DEFAULTS.siteStayTitle, intro: SITE_WORD_DEFAULTS.siteStayIntro }, joinedLine = PROMO_JOINED_LINE, done = { title: SITE_WORD_DEFAULTS.siteSignupDoneTitle, line: SITE_WORD_DEFAULTS.siteSignupDoneLine }, onStartOver }: Props & { onStartOver: () => void }) {
  const [state, action, pending] = useActionState<SignUpState, FormData>(signUpForTexts, {});
  const stoppedLine = (
    <p role="alert" className="rounded-xl bg-hu-yellow/40 p-3 font-semibold">
      This number replied STOP earlier, so our texts are blocked. Text START to {smsNumber} first, then sign up again.
    </p>
  );
  // Phone check (Abraham, Nov 30, 2026, 10:16 PM ET): signed up only after the right code; then his exact line, or his
  // D18 line when the number was already on the promotions list (no text is sent then)
  const doneView = (s: SignUpState) =>
    s.stopped ? (
      stoppedLine
    ) : (
      <div data-stay-informed-done className="mt-6 rounded-2xl border-2 border-hu-deep bg-white p-5">
        {s.alreadyPromo ? (
          <p data-already-promo className="text-lg font-bold">{ALREADY_PROMO_LINE}</p>
        ) : s.verified ? (
          <p className="text-lg font-bold" data-promo-joined>{joinedLine}</p>
        ) : (
          // today's done lines (the live site's one-step sign-up, until the code box words are approved)
          <>
            <p className="text-lg font-bold" data-signup-done-title>{done.title}</p>
            <p className="mt-2" data-signup-done-line>{done.line}</p>
          </>
        )}
      </div>
    );
  return (
    <section id="stay-informed" data-stay-informed aria-label={titleCase(words.title)} className="scroll-mt-20 bg-hu-tint py-14 sm:py-20">
      {/* Abraham: same page width, small line and title size as the other homepage sections; the form stays narrower inside */}
      <div className="mx-auto max-w-6xl px-4 sm:px-6">
        <div data-stay-informed-body className="max-w-3xl">
        <SectionTitle kicker={words.kicker} title={titleCase(words.title)} on="tint" />
        <p className="mt-3 text-lg leading-relaxed">{words.intro}</p>
        <p className="mt-1 text-sm font-semibold opacity-80">Up to {PROMOS_PER_YEAR} promo texts a year, never more.</p>
        {state.ok ? (
          doneView(state)
        ) : state.yesAsked ? (
          <p role="status" data-signup-yes className="rounded-xl bg-white/70 p-4 text-lg font-semibold">{state.message}</p>
        ) : state.codeSent ? (
          <div className="mt-6">
            <SignUpCodeStep words={codeWords} phone={state.phone ?? ""} idPrefix="stay" onStartOver={onStartOver} done={doneView} />
          </div>
        ) : (
          <form action={action} onSubmit={keepFormSubmit(action)} className="mt-6 space-y-4" noValidate>
            {disabledReason && <p className="rounded-xl bg-hu-yellow/40 p-3 font-semibold">{disabledReason}</p>}
            {state.stopped && stoppedLine}
            {state.error && (
              <p role="alert" className="rounded-xl bg-red-50 p-3 font-semibold text-red-800">
                {state.error}
              </p>
            )}
            <label className="block" htmlFor="stay-phone">
              <span className="font-bold">Mobile Number</span>
              {phoneExample && <span id="stay-phone-example" className="sr-only">{phoneExample}</span>}
              <input id="stay-phone" aria-describedby={phoneExample ? "stay-phone-example" : undefined} name="phone" type="tel" inputMode="tel" autoComplete="tel-national" required placeholder={samplePhone ? SAMPLE_PHONE_PLACEHOLDER : undefined} className={`mt-1 block w-full rounded-xl border-2 border-hu-deep/30 bg-white px-4 py-3 text-lg focus:border-hu-deep focus:outline-none ${SAMPLE_PHONE_CLASS}`} />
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
              {greyLine}
            </p>
            {notActive ? (
              <p data-not-active="stay-informed" className="rounded-xl bg-hu-yellow/40 p-3 font-semibold">
                {notActive}
              </p>
            ) : (
              <button type="submit" disabled={pending || Boolean(disabledReason)} className="hu-btn disabled:opacity-60">
                {pending ? "Signing Up..." : "Sign Me Up"}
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
