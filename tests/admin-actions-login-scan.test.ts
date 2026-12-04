import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

/*
 * Admin deep audit (Dec 4, 2026): every exported Admin server action checks who is signed in, directly or through a
 * helper in the same file (followed call by call). The sign-in actions run before anyone is signed in; two actions
 * check inside their library helper, proved by the lines read below.
 */
const AUTH = /\b(requireStaff|requireOwner|requireAdmin|requireBooks|requireRole|requirePermission|currentStaff|getSession)\w*\(/; // getSession: the two-step page, half signed in
const BEFORE_SIGN_IN = new Set(["login/actions.ts sendCodeAction", "login/actions.ts sendEmailCodeAction", "login/actions.ts verifyCodeAction", "login/actions.ts passwordAction", "login/actions.ts logoutAction", "login/actions.ts authAppAction"]);
const LIB = "src/lib/";
const CHECKED_IN_LIBRARY = new Map<string, [string, string]>([
  ["(app)/account/actions.ts setOwnPasswordAction", [`${LIB}auth.ts`, 'const me = await currentStaff();\n  if (!me?.userId) return { ok: false, message: "Please sign in again." };']],
  ["(app)/phone/prompts/actions.ts savePromptAction", [`${LIB}prompt-drafters.ts`, 'const s = await currentStaff();\n  if (!s) redirect("/admin/login");']],
]);

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((n) => {
    const p = join(dir, n);
    return statSync(p).isDirectory() ? files(p) : /\.tsx?$/.test(n) ? [p] : [];
  });
}
function bodies(s: string): Map<string, string> {
  const at: [string, number][] = [];
  const re = /(?:export\s+)?(?:async\s+)?function\s+(\w+)\s*(?:<[^>()]*>)?\s*\(|(?:export\s+)?const\s+(\w+)\s*=\s*(?:async\s*)?(?:\([^)]*\)|\w+)\s*=>/g;
  for (let m; (m = re.exec(s)); ) at.push([m[1] ?? m[2], m.index]);
  at.sort((a, b) => a[1] - b[1]);
  return new Map(at.map(([n, st], i) => [n, s.slice(st, i + 1 < at.length ? at[i + 1][1] : s.length)]));
}
function checks(name: string, b: Map<string, string>, seen = new Set<string>()): boolean {
  if (seen.has(name)) return false;
  seen.add(name);
  const body = b.get(name) ?? "";
  if (AUTH.test(body)) return true;
  return [...body.matchAll(/\b(\w+)\s*\(/g)].some(([, c]) => c !== name && b.has(c) && checks(c, b, seen));
}

describe("Admin deep audit: every Admin action checks the signed-in person", () => {
  const all: string[] = [];
  const found: string[] = [];
  for (const f of files("src/app/admin")) {
    const s = readFileSync(f, "utf8");
    if (!/^\s*["']use server/.test(s)) continue;
    const b = bodies(s);
    for (const [, name] of s.matchAll(/export\s+async\s+function\s+(\w+)/g)) {
      const id = `${f.replace(/\\/g, "/").replace(/^src\/app\/admin\//, "")} ${name}`;
      all.push(id);
      if (!checks(name, b)) found.push(id);
    }
  }
  it("finds the actions", () => {
    expect(all.length).toBeGreaterThan(300);
  });
  it("no action without a sign-in check, other than the sign-in page and the two checked in their library", () => {
    expect(found.filter((x) => !BEFORE_SIGN_IN.has(x) && !CHECKED_IN_LIBRARY.has(x))).toEqual([]);
  });
  it("the two library checks are still there", () => {
    for (const [, [file, text]] of CHECKED_IN_LIBRARY) expect(readFileSync(file, "utf8")).toContain(text);
  });
});
