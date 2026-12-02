import crypto from "node:crypto";
import { vi } from "vitest";
import { signUpForTexts, verifySignUpCode, type SignUpState } from "@/app/text-alerts/actions";

/**
 * Phone check (Nov 30, 2026): a website text sign-up is two steps (the code texted to the number, then the code typed
 * back). Tests written for the one-step sign-up use this: it runs both steps with a fixed code and takes the code texts
 * out of the test's list of sent texts, so the list holds only the texts the sign-up itself sent, as before.
 */
export const TEST_CODE = "123456";
const CODE_TEXT = /^Hup Up Attractions: Your code is \d{6}\./;

export async function signUpWithCode(form: FormData, sent?: unknown[]): Promise<SignUpState> {
  vi.spyOn(crypto, "randomInt").mockImplementation((() => Number(TEST_CODE)) as never);
  const first = await signUpForTexts({}, form);
  if (sent) stripCodeTexts(sent);
  if (!first.codeSent || !first.phone) return first;
  const f = new FormData();
  f.set("phone", first.phone);
  f.set("code", TEST_CODE);
  const r = await verifySignUpCode(first, f);
  if (sent) stripCodeTexts(sent);
  return r;
}

export function stripCodeTexts(sent: unknown[]) {
  for (let i = sent.length - 1; i >= 0; i--) {
    const x = sent[i];
    const body = typeof x === "string" ? x : (x as { body?: string })?.body ?? "";
    if (CODE_TEXT.test(body)) sent.splice(i, 1);
  }
}
