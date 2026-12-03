/**
 * Item 64 (new plan, Abraham, Dec 2, 2026): every sign-in number from Admin (within safe limits), and which roles may
 * use which sign-in way. With nothing changed everything is as today. Locked (rule R7): the Owner may always use every
 * way (so the Owner is never locked out), passwords need at least 10 characters, and the Owner's code goes to the email
 * on the Owner's staff account (Staff page, Owner only).
 */
type St = Record<string, unknown> | null | undefined;
export type SignInWay = "password" | "email" | "text";
export const SIGN_IN_WAYS: Record<SignInWay, string> = { password: "Password", email: "Emailed Code", text: "Texted Code" };
/** Today: the Secretary may use all three; Delivery signs in by texted code only. */
export const DEFAULT_WAYS: Record<string, SignInWay[]> = { secretary: ["password", "email", "text"], delivery: ["text"] };

const n = (v: unknown, d: number, lo: number, hi: number) => {
  const x = Math.trunc(Number(String(v ?? "").trim() || NaN));
  return Number.isFinite(x) && x > 0 ? Math.min(hi, Math.max(lo, x)) : d;
};

export function signInNumbers(st: St): { lockMinutes: number; codeMinutes: number; codeTries: number; sessionHours: number; codeSends: number; passwordMin: number } {
  return {
    lockMinutes: n(st?.signInLockMinutes, 15, 5, 120),
    codeMinutes: n(st?.signInCodeMinutes, 10, 5, 30),
    codeTries: n(st?.signInCodeTries, 5, 3, 10),
    sessionHours: n(st?.signInSessionHours, 12, 1, 24),
    codeSends: n(st?.signInCodeSends, 5, 3, 10),
    passwordMin: n(st?.signInPasswordMin, 10, 10, 64), // deep check A-29
  };
}

export function parseWays(raw: unknown): Record<string, SignInWay[]> {
  let v = raw;
  if (typeof v === "string") {
    try {
      v = v.trim() ? JSON.parse(v) : {};
    } catch {
      return {};
    }
  }
  if (!v || typeof v !== "object" || Array.isArray(v)) return {};
  const out: Record<string, SignInWay[]> = {};
  for (const [role, list] of Object.entries(v as Record<string, unknown>)) {
    if (role === "owner" || !/^[a-z0-9_-]{1,40}$/.test(role) || !Array.isArray(list)) continue;
    const ways = [...new Set(list.map(String))].filter((w): w is SignInWay => w in SIGN_IN_WAYS);
    if (ways.length) out[role] = ways; // a role always keeps at least one way
  }
  return out;
}

/** May this role sign in this way? The Owner always may. */
export function roleMayUse(role: string, way: SignInWay, st: St): boolean {
  if (role === "owner") return true;
  const saved = parseWays(st?.signInWays)[role];
  return (saved ?? DEFAULT_WAYS[role] ?? ["password", "email", "text"]).includes(way);
}

export async function signInSettings(): Promise<Record<string, unknown>> {
  try {
    return (await (await import("@/lib/settings")).getSettings()) as unknown as Record<string, unknown>;
  } catch {
    return {};
  }
}

/** Deep check A-29 (Dec 2, 2026): the shortest staff password, from Admin (Staff > Sign-In Rules); never below 10. */
export async function passwordMinimum(): Promise<number> {
  return Math.max(10, signInNumbers(await signInSettings().catch(() => ({}))).passwordMin);
}
