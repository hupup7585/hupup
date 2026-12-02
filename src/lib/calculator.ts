/**
 * Plain calculator for Admin (Abraham, Dec 1, 2026, 4:07 PM ET: "Make sure by admin, I should have also a plain
 * calculator."). A simple left-to-right calculator, like a desk one: 0-9, ".", + − × ÷, =, %, C, backspace and +/−.
 * The numbers are kept as exact decimals (a whole number scaled by 10^12), so 0.1 + 0.2 is 0.3. It saves nothing.
 */
export type Op = "+" | "-" | "x" | "÷";
export type CalcState = {
  /** what the display shows now (what is being typed, or the last result) */
  entry: string;
  /** the number kept before the operator */
  acc: string | null;
  op: Op | null;
  /** the last result is on the screen: a new digit starts a new number */
  fresh: boolean;
  /** the running calculation shown above the number, e.g. "90 + 35 +" */
  tape: string;
  error: boolean;
};

export const START: CalcState = { entry: "0", acc: null, op: null, fresh: false, tape: "", error: false };
const MAX_DIGITS = 15;
const SCALE = 12;
const TEN = BigInt(10);
const UNIT = TEN ** BigInt(SCALE);

/** "12.5" → 12500000000000n (12 decimal places) */
function toBig(s: string): bigint {
  const neg = s.startsWith("-");
  const [i, f = ""] = s.replace("-", "").split(".");
  const v = BigInt(i || "0") * UNIT + BigInt((f + "0".repeat(SCALE)).slice(0, SCALE) || "0");
  return neg ? -v : v;
}

/** back to a plain number string without extra zeros: 2.500000000000 → "2.5" */
function fromBig(v: bigint): string {
  const neg = v < BigInt(0);
  const a = neg ? -v : v;
  const i = (a / UNIT).toString();
  const f = (a % UNIT).toString().padStart(SCALE, "0").replace(/0+$/, "");
  const s = f ? `${i}.${f}` : i;
  return neg && s !== "0" ? `-${s}` : s;
}

/** Rounds half away from zero to `places` decimals (on the exact value). */
function roundBig(v: bigint, places: number): bigint {
  const step = TEN ** BigInt(SCALE - places);
  const half = step / BigInt(2);
  const neg = v < BigInt(0);
  const a = neg ? -v : v;
  const r = ((a + half) / step) * step;
  return neg ? -r : r;
}

/** a op b, exactly; null when dividing by zero */
export function compute(a: string, op: Op, b: string): string | null {
  const x = toBig(a);
  const y = toBig(b);
  if (op === "+") return fromBig(x + y);
  if (op === "-") return fromBig(x - y);
  if (op === "x") return fromBig(roundBig((x * y) / UNIT, SCALE));
  if (y === BigInt(0)) return null;
  // division: one extra digit, then rounded
  return fromBig(roundBig((x * UNIT * TEN) / y / TEN, SCALE));
}

/**
 * What the display shows: commas for thousands and at most 2 decimals when the number has decimals (money-friendly:
 * 10 ÷ 3 shows 3.33, 2.5 shows 2.5). While a number is being typed, it shows exactly what was typed.
 */
export function display(s: string, typing = false): string {
  if (typing) {
    const neg = s.startsWith("-");
    const [i, f] = s.replace("-", "").split(".");
    return `${neg ? "-" : ""}${commas(i)}${f !== undefined ? `.${f}` : ""}`;
  }
  const r = fromBig(roundBig(toBig(s), 2));
  const neg = r.startsWith("-");
  const [i, f] = r.replace("-", "").split(".");
  return `${neg ? "-" : ""}${commas(i)}${f ? `.${f}` : ""}`;
}
const commas = (i: string) => i.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
const SIGN: Record<Op, string> = { "+": "+", "-": "−", x: "×", "÷": "÷" };

export type Key = string; // "0"-"9", ".", "+", "-", "x", "÷", "=", "%", "C", "back", "neg"

/** One button press (or keyboard key) → the next state. */
export function press(s: CalcState, key: Key): CalcState {
  if (key === "C") return START;
  if (s.error) {
    // after "Error" only a new number or C does anything
    if (/^[0-9.]$/.test(key)) s = START;
    else return s;
  }
  if (/^[0-9]$/.test(key)) {
    if (s.fresh) return { ...s, entry: key, fresh: false, ...(s.op ? {} : { acc: null, tape: "" }) };
    if (s.entry.replace(/[-.]/g, "").length >= MAX_DIGITS) return s;
    return { ...s, entry: s.entry === "0" ? key : s.entry === "-0" ? `-${key}` : s.entry + key };
  }
  if (key === ".") {
    if (s.fresh) return { ...s, entry: "0.", fresh: false, ...(s.op ? {} : { acc: null, tape: "" }) };
    return s.entry.includes(".") ? s : { ...s, entry: `${s.entry}.` };
  }
  if (key === "back") {
    if (s.fresh) return s;
    const e = s.entry.slice(0, -1);
    return { ...s, entry: e === "" || e === "-" ? "0" : e };
  }
  if (key === "neg") {
    if (s.entry === "0" || s.entry === "0.") return s;
    return { ...s, entry: s.entry.startsWith("-") ? s.entry.slice(1) : `-${s.entry}` };
  }
  if (key === "%") {
    // with an operator: a percent of the number before it (200 × 15% = 30; 200 + 10% = 220); alone: ÷ 100
    const base = s.op && s.acc !== null && (s.op === "+" || s.op === "-") ? s.acc : "1";
    const pct = compute(compute(base, "x", s.entry) ?? "0", "÷", "100") ?? "0";
    return { ...s, entry: pct, fresh: false };
  }
  if (key === "+" || key === "-" || key === "x" || key === "÷") {
    const op = key as Op;
    const entry = clean(s.entry);
    if (s.op && s.acc !== null && s.fresh) return { ...s, op, tape: `${display(s.acc)} ${SIGN[op]}` }; // changed the operator
    if (s.op && s.acc !== null) {
      const r = compute(s.acc, s.op, entry);
      if (r === null) return { ...START, entry: "0", error: true, tape: `${s.tape} ${display(entry)}` };
      return { ...s, acc: r, entry: r, op, fresh: true, tape: `${s.tape} ${display(entry)} ${SIGN[op]}` };
    }
    return { ...s, acc: entry, entry, op, fresh: true, tape: `${display(entry)} ${SIGN[op]}` };
  }
  if (key === "=") {
    if (!s.op || s.acc === null) return { ...s, entry: clean(s.entry), fresh: true };
    const entry = clean(s.entry);
    const r = compute(s.acc, s.op, entry);
    if (r === null) return { ...START, error: true, tape: `${s.tape} ${display(entry)} =` };
    return { entry: r, acc: null, op: null, fresh: true, tape: `${s.tape} ${display(entry)} =`, error: false };
  }
  return s;
}
const clean = (e: string) => (e.endsWith(".") ? e.slice(0, -1) : e) || "0";

/** The keyboard: digits, . , + - * / (x too), Enter or = for equals, Backspace, Esc or Delete to clear, % */
export function keyFor(k: string): Key | null {
  if (/^[0-9]$/.test(k)) return k;
  const map: Record<string, Key> = { ".": ".", ",": ".", "+": "+", "-": "-", "*": "x", x: "x", X: "x", "/": "÷", Enter: "=", "=": "=", Backspace: "back", Escape: "C", Delete: "C", "%": "%" };
  return map[k] ?? null;
}

/** Runs a list of keys from the start (for tests and the keyboard). */
export function run(keys: Key[]): CalcState {
  return keys.reduce(press, START);
}

/** The big number on the screen. */
export const screen = (s: CalcState) => (s.error ? "Error" : display(s.entry, !s.fresh));
