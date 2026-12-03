"use client";

import { useActionState, type ReactNode } from "react";
import { verifySignUpCode, type SignUpState } from "@/app/text-alerts/actions";
import { DRAFT_CODE_WORDS, fillPhone, type CodeWords } from "@/lib/signup-code-copy";
import { keepFormSubmit } from "@/lib/keep-form-submit";

/**
 * Step 2 of a website text sign-up (phone check, Abraham, Nov 30, 2026): the box for the 6-digit code texted to the
 * number. The sign-up is saved only when the right code is typed; then `done` shows the result. The box's words are
 * SIGNUP_CODE_WORDS (proposed, waiting for Abraham's OK).
 */
export default function SignUpCodeStep({ phone, done, onStartOver, idPrefix, words: SIGNUP_CODE_WORDS = DRAFT_CODE_WORDS }: { phone: string; done: (s: SignUpState) => ReactNode; onStartOver: () => void; idPrefix: string; words?: CodeWords }) {
  const [state, action, pending] = useActionState<SignUpState, FormData>(verifySignUpCode, { codeSent: true, phone });
  if (state.ok || state.stopped) return <>{done(state)}</>; // signed up, or the number replied STOP meanwhile
  const canTry = state.codeSent === true; // a wrong code may be tried again; an expired or ended one needs Start Over
  const id = `${idPrefix}-code`;
  return (
    <div data-signup-code className="space-y-4">
      {phone && <p data-signup-code-sent className="text-lg">{fillPhone(SIGNUP_CODE_WORDS.sentLine, phone)}</p>}
      {state.error && (
        <p role="alert" className="rounded-xl bg-red-50 p-3 font-semibold text-red-800">
          {state.error}
        </p>
      )}
      {canTry && (
        <form action={action} onSubmit={keepFormSubmit(action)} className="space-y-4" noValidate>
          <input type="hidden" name="phone" value={phone} />
          <input name="company" type="text" tabIndex={-1} autoComplete="off" aria-hidden className="hidden" />
          <label className="block" htmlFor={id}>
            <span className="font-bold">{SIGNUP_CODE_WORDS.label}</span>
            <input
              id={id}
              name="code"
              type="text"
              inputMode="numeric"
              autoComplete="one-time-code"
              pattern="[0-9]*"
              maxLength={6}
              required
              className="mt-1 block w-full max-w-xs rounded-xl border-2 border-hu-deep/30 bg-white px-4 py-3 text-lg tracking-[0.3em] focus:border-hu-deep focus:outline-none"
            />
          </label>
          <button type="submit" disabled={pending} className="hu-btn disabled:opacity-60">
            {pending ? SIGNUP_CODE_WORDS.buttonPending : SIGNUP_CODE_WORDS.button}
          </button>
        </form>
      )}
      <button type="button" onClick={onStartOver} className="font-semibold underline underline-offset-4">
        {SIGNUP_CODE_WORDS.startOver}
      </button>
    </div>
  );
}
