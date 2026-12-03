"use server";

import { getSession } from "@/lib/auth";
import type { TwoStepResult } from "@/lib/two-step";

/** New plan WF-13-8: the second step of this browser's sign-in (the session comes from its cookie, never the form). */
export async function twoStepCodeAction(code: string): Promise<TwoStepResult> {
  const s = await getSession();
  if (!s?.twoStepState) return { ok: false, message: "Please sign in again." };
  const t = await import("@/lib/two-step");
  return s.twoStepState === "setup" ? t.confirmSetup(s.id, code) : t.completeTwoStep(s.id, code);
}
