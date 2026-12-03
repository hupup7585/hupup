"use client";

import { SAMPLE_PHONE_CLASS, SAMPLE_PHONE_PLACEHOLDER, SMS_GREY_LINE } from "@/lib/sms-grey-line";
import { useActionState, useState } from "react";
import { keepFormSubmit } from "@/lib/keep-form-submit";
import SignUpCodeStep from "@/components/site/SignUpCodeStep";
import { PROMO_JOINED_LINE, type CodeWords } from "@/lib/signup-code-copy";
import { Check } from "lucide-react";
import { ALREADY_PROMO_LINE, PROMO_BENEFITS, PROMO_BENEFITS_NOTE, PROMO_HEADING, PROMO_TITLE, PROMOS_PER_YEAR } from "@/lib/sms-consent-copy"; // 5 a year everywhere (Abraham, Nov 26, 2026, item 4)
import { signUpForTexts, type SignUpState } from "./actions";
import { SITE_WORD_DEFAULTS } from "@/lib/site-words";

const SIGNUP_DONE_DEFAULT = { title: SITE_WORD_DEFAULTS.siteSignupDoneTitle, line: SITE_WORD_DEFAULTS.siteSignupDoneLine };
import ConsentText from "@/components/ConsentText";

type Props = { greyLine?: string; samplePhone?: boolean; codeWords?: CodeWords; phoneExample?: string | null; done?: { title: string; line: string }; joinedLine?: string; transactionalText: string; marketingText: string; smsNumber: string; disabledReason: string | null; v3?: boolean; notActive?: string | null };

/**
 * Website SMS enrollment. Two separate checkboxes, both unchecked by default; neither is required by the other,
 * and promotional consent is never tied to a purchase. "Start Over" on the code step brings back an empty form.
 */
export default function SignUpForm(props: Props) {
  const [round, setRound] = useState(0);
  return <SignUpRound key={round} {...props} onStartOver={() => setRound((r) => r + 1)} />;
}

const stoppedLine = (smsNumber: string) => (
  <p role="alert" className="rounded-xl bg-hu-yellow/40 p-3 font-semibold">
    This number replied STOP earlier, so our texts are blocked. Text START to {smsNumber} first, then sign up again.
  </p>
);

/** What the page shows once the right code was typed (phone check, Abraham, Nov 30, 2026). */
function DoneView({ state, done, smsNumber, joinedLine = PROMO_JOINED_LINE }: { state: SignUpState; done: { title: string; line: string }; smsNumber: string; joinedLine?: string }) {
  if (state.stopped) return stoppedLine(smsNumber);
  // Abraham, Nov 30, 2026, 10:16 PM ET (approved, as written): promotions joined after the right code
  if (state.promo && state.verified) {
    return (
      <div data-signup-done data-promo-joined className="rounded-2xl border-2 border-hu-deep bg-hu-tint p-6">
        <p className="text-xl font-bold">{joinedLine}</p>
      </div>
    );
  }
  // Decision D18 (Abraham, Nov 29, 2026): already on the promotions list, only the promotions box checked: his line only
  if (state.alreadyPromo && !state.orders) {
    return (
      <div data-signup-done data-already-promo className="rounded-2xl border-2 border-hu-deep bg-hu-tint p-6">
        <p className="text-xl font-bold">{ALREADY_PROMO_LINE}</p>
      </div>
    );
  }
  // Decision 17 (Nov 29, 2026): both boxes sign up right away (no YES reply). The two lines are Abraham's approved words
  // (Nov 30, 2026, 12:29 AM ET), editable in Admin (All settings, group "Website: text updates page")
  return (
    <div data-signup-done className="rounded-2xl border-2 border-hu-deep bg-hu-tint p-6">
      <p className="text-xl font-bold" data-signup-done-title>{done.title}</p>
      {state.alreadyPromo && <p data-already-promo className="mt-2">{ALREADY_PROMO_LINE}</p>}
      <p className="mt-2" data-signup-done-line>{done.line}</p>
    </div>
  );
}

function SignUpRound({ greyLine = SMS_GREY_LINE, samplePhone = true, codeWords, phoneExample = null, transactionalText, marketingText, smsNumber, disabledReason, v3 = false, notActive = null, done = SIGNUP_DONE_DEFAULT, joinedLine, onStartOver }: Props & { onStartOver: () => void }) {
  const [state, action, pending] = useActionState<SignUpState, FormData>(signUpForTexts, {});
  // Phone check (Abraham, Nov 30, 2026, 10:14 PM ET): nothing is signed up until the code texted to the number is typed
  if (state.ok) return <DoneView state={state} done={done} smsNumber={smsNumber} joinedLine={joinedLine} />;
  if (state.yesAsked) return <p role="status" data-signup-yes className="rounded-xl bg-hu-tint p-4 text-lg font-semibold">{state.message}</p>; // decided item W18
  if (state.codeSent) return <SignUpCodeStep words={codeWords} phone={state.phone ?? ""} idPrefix="signup" onStartOver={onStartOver} done={(s) => <DoneView state={s} done={done} smsNumber={smsNumber} joinedLine={joinedLine} />} />;

  return (
    <form action={action} onSubmit={keepFormSubmit(action)} className="space-y-6" noValidate>
      {disabledReason && <p className="rounded-xl bg-hu-yellow/40 p-3 font-semibold">{disabledReason}</p>}
      {state.stopped && stoppedLine(smsNumber)}
      {state.error && (
        <p role="alert" className="rounded-xl bg-red-50 p-3 font-semibold text-red-800">
          {state.error}
        </p>
      )}
      <label className="block">
        <span className="font-bold">Mobile Phone Number</span>
        {phoneExample && <span id="signup-phone-example" className="sr-only">{phoneExample}</span>}
        <input name="phone" aria-describedby={phoneExample ? "signup-phone-example" : undefined} type="tel" inputMode="tel" autoComplete="tel-national" required placeholder={samplePhone ? SAMPLE_PHONE_PLACEHOLDER : undefined} className={`mt-1 block w-full rounded-xl border-2 border-hu-deep/30 px-4 py-3 text-lg focus:border-hu-deep focus:outline-none ${SAMPLE_PHONE_CLASS}`} />
      </label>
      <label className="block">
        <span className="font-bold">First Name</span> <span className="opacity-70">(Optional)</span>
        <input name="firstName" type="text" autoComplete="given-name" className="mt-1 block w-full rounded-xl border-2 border-hu-deep/30 px-4 py-3 text-lg focus:border-hu-deep focus:outline-none" />
      </label>
      {/* Honeypot: hidden from people, bots fill it in */}
      {/* A28: display none (as the catalog form), so browser address autofill never fills it and drops a real sign-up */}
      <input name="company" type="text" tabIndex={-1} autoComplete="off" aria-hidden className="hidden" />

      <fieldset className="space-y-4">
        <legend className="mb-2 font-bold">Choose the Texts You Want (Check One or Both)</legend>
        {/* Promotional list: the larger, highlighted choice (Abraham). Still unchecked; consent wording unchanged. */}
        <div data-consent="marketing" className="rounded-3xl border-[3px] border-hu-deep bg-hu-yellow/30 p-5 shadow-[6px_6px_0_#123D73] sm:p-7">
          <h2 data-promo-title className="text-2xl font-extrabold leading-tight sm:text-3xl">{PROMO_TITLE}</h2>
          <p data-promo-heading className="mt-1 text-lg font-extrabold tracking-[0.14em] sm:text-xl">{PROMO_HEADING}</p>
          <p className="mt-3 text-lg font-semibold">Members get:</p>
          <ul data-promo-benefits className="mt-2 grid gap-x-6 gap-y-1.5 text-lg sm:grid-cols-2">
            {PROMO_BENEFITS.map((b) => (
              <li key={b} className="flex items-start gap-2">
                <Check className="mt-1 h-5 w-5 shrink-0 text-hu-deep" strokeWidth={3} aria-hidden />
                {b}
              </li>
            ))}
          </ul>
          <p className="mt-2 text-base">{v3 ? `Up to ${PROMOS_PER_YEAR} promo texts a year, never more.` : PROMO_BENEFITS_NOTE}</p>
          <label className="mt-4 flex cursor-pointer items-start gap-3 rounded-2xl bg-white p-4">
            <input type="checkbox" name="marketing" className="mt-1 h-6 w-6 shrink-0 accent-hu-deep" />
            <span>
              <span className="block text-lg font-bold">Promotional Text Messages</span>
              <span className="mt-1 block text-base leading-relaxed">
                <ConsentText text={marketingText} />
              </span>
            </span>
          </label>
        </div>
        <label data-consent="transactional" className="flex items-start gap-3 rounded-2xl border-2 border-hu-deep/15 p-4">
          <input type="checkbox" name="transactional" className="mt-1 h-5 w-5 shrink-0 accent-hu-deep" />
          <span>
            <span className="block font-bold">Order and Service Notifications</span>
            <span className="mt-1 block text-base leading-relaxed">{transactionalText}</span>
          </span>
        </label>
      </fieldset>

      <p className="text-base">
        {v3 && (
          <span data-join-instructions className="mb-2 block">
            You can also text JOIN to {smsNumber} to request a confirmation text. You are signed up only when you reply YES to that text within 24 hours.
          </span>
        )}
        See our{" "}
        <a href="/sms-terms" className="font-semibold underline underline-offset-4">
          SMS Terms
        </a>{" "}
        and{" "}
        <a href="/privacy" className="font-semibold underline underline-offset-4">
          Privacy Policy
        </a>
        .
      </p>

      {/* Abraham, Nov 27, 2026 (item 5): the grey line is only this sentence; STOP and HELP come in the first text */}
      <p className="text-sm text-hu-deep/75" data-sms-grey-line>
        {greyLine}
      </p>

      {notActive ? (
        <p data-not-active="sms-signup" className="rounded-xl bg-hu-yellow/40 p-3 font-semibold">
          {notActive}
        </p>
      ) : (
        <button type="submit" disabled={pending || Boolean(disabledReason)} className="hu-btn disabled:opacity-60">
          {pending ? "Signing Up..." : "Sign Up"}
        </button>
      )}
    </form>
  );
}
