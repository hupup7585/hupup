import { describe, expect, it } from "vitest";
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { dirname, join, resolve } from "node:path";

/*
 * Hark for Abraham, Nov 30, 2026, 11:08 PM ET (refund anytime, part 2): refunds are ONLY in Admin, by a signed-in staff
 * member with refund permission. The phone line (IVR, PhonePay, the owner and staff phone menus, any key) never offers,
 * starts or processes a refund, and nothing reachable from the phone webhooks can call the refund code.
 * Every import (static and `await import(...)`) is followed from each phone route; none may reach the refund modules.
 */
const ROOT = process.cwd();
const EXTS = ["", ".ts", ".tsx", ".js", ".mjs", "/index.ts", "/index.tsx"];
const isFile = (p: string) => existsSync(p) && statSync(p).isFile();

function resolveSpec(from: string, spec: string): string | null {
  const base = spec.startsWith("@/") ? join(ROOT, "src", spec.slice(2)) : spec.startsWith(".") ? resolve(dirname(from), spec) : null;
  if (!base) return null;
  for (const e of EXTS) if (isFile(base + e)) return base + e;
  return null;
}
function routesUnder(dir: string): string[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir).flatMap((n) => {
    const p = join(dir, n);
    return statSync(p).isDirectory() ? routesUnder(p) : /^route\.tsx?$/.test(n) ? [p] : [];
  });
}
/** Every file reachable from `starts`, with the file that first imported it (to show the chain). */
function reachable(starts: string[]): Map<string, string | null> {
  const seen = new Map<string, string | null>();
  const queue: [string, string | null][] = starts.map((s) => [s, null]);
  while (queue.length) {
    const [f, parent] = queue.shift()!;
    if (seen.has(f)) continue;
    seen.set(f, parent);
    for (const m of readFileSync(f, "utf8").matchAll(/(?:from\s+|import\s*\(\s*|import\s+)["']([^"']+)["']/g)) {
      const r = resolveSpec(f, m[1]);
      if (r && !seen.has(r)) queue.push([r, f]);
    }
  }
  return seen;
}
const chain = (seen: Map<string, string | null>, f: string) => {
  const out: string[] = [];
  for (let x: string | null | undefined = f; x; x = seen.get(x)) out.push(x.replace(`${ROOT}/`, ""));
  return out.reverse().join(" -> ");
};

/** The phone line's webhooks: calls, the payment line, voicemail, the Sola listen helper, recordings, texts. */
const PHONE_ROUTES = ["voice", "pay-voice", "voice-audio", "voice-watch", "voicemail", "sms"].flatMap((d) => routesUnder(join(ROOT, "src/app/api", d)));
/** The code that sends or starts a refund. */
const REFUND_CODE = /src\/lib\/(refunds|refund-anytime|cancel-refund)\.ts$|orders\/\[id\]\/(stripe-actions|cancel-refund-actions)\.ts$/;

describe("refunds only in Admin (Hark for Abraham, Nov 30, 2026, 11:08 PM)", () => {
  it("there are phone routes to check (the walk is real)", () => {
    expect(PHONE_ROUTES.length).toBeGreaterThanOrEqual(6);
    expect(PHONE_ROUTES.some((p) => p.includes("api/voice/[action]"))).toBe(true);
    expect(PHONE_ROUTES.some((p) => p.includes("api/pay-voice/[action]"))).toBe(true);
    // the walk follows `await import(...)` too: the call flow reaches the PhonePay code that way
    expect([...reachable(PHONE_ROUTES).keys()].some((f) => f.endsWith("src/lib/sola-phonepay.ts"))).toBe(true);
  });

  it("no phone route can reach any refund code (static or dynamic import)", () => {
    const seen = reachable(PHONE_ROUTES);
    const hits = [...seen.keys()].filter((f) => REFUND_CODE.test(f)).map((f) => chain(seen, f));
    expect(hits).toEqual([]);
  });

  it("no spoken prompt or phone menu offers a refund", () => {
    const ivr = join(ROOT, "src/lib/ivr");
    const files = readdirSync(ivr).filter((n) => /\.tsx?$/.test(n)).map((n) => join(ivr, n));
    for (const f of files) {
      // code comments may mention refunds (as notes for staff); nothing said or offered on the line may
      const said = readFileSync(f, "utf8").replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/.*$/gm, "$1");
      expect(said, f).not.toMatch(/refund/i);
    }
  });

  it("the refund actions need a signed-in staff member with refund permission", () => {
    const actions = readFileSync(join(ROOT, "src/app/admin/(app)/orders/[id]/stripe-actions.ts"), "utf8");
    expect(actions).toMatch(/export async function refundPaymentAction[\s\S]*?await requireAdmin\(\)[\s\S]*?if \(!\(await canRefund\(s\)\)\)/);
    expect(actions).toMatch(/export async function refundAction[\s\S]*?await requireOwner\(\)/);
    const cancel = readFileSync(join(ROOT, "src/app/admin/(app)/orders/[id]/cancel-refund-actions.ts"), "utf8");
    for (const fn of ["refundOfferAction", "confirmRefundOfferAction", "declineRefundOfferAction"]) expect(cancel).toMatch(new RegExp(`export async function ${fn}[\\s\\S]*?await requireOwner\\(\\)`));
  });
});

describe("refund words say 'order number', never '#' (Abraham's rule; Hark's deep check, Nov 30, 2026, 11:46 PM)", () => {
  it("no '#' before an order number in the refund code, its emails and Bookkeeping notes", () => {
    for (const f of ["src/lib/refunds.ts", "src/lib/refund-anytime.ts", "src/lib/cancel-refund.ts", "src/lib/cancel-refund-words.ts", "src/app/admin/(app)/orders/[id]/RefundPanel.tsx"]) {
      const code = readFileSync(join(ROOT, f), "utf8");
      expect(code, f).not.toMatch(/[Oo]rder #\$\{|[Oo]rder #\{|#\$\{orderNumber/);
    }
    // the Stripe dispute email to the Owner too (the evidence text sent to Stripe itself is left as it is)
    const ops = readFileSync(join(ROOT, "src/lib/stripe-ops.ts"), "utf8");
    expect(ops).toContain("Dispute on ${o ? `order number ${orderNumber(o.id)}`");
    expect(readFileSync(join(ROOT, "src/lib/refunds.ts"), "utf8")).toContain("Refund failed on order number ${orderNumber(o.id)}");
  });
});
