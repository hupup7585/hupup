/**
 * Main proof 3 (Dec 3, 2026; checklist A135): staff type a short sum in a price box and it is worked out, for example
 * "3 * 85 - 10%" or "(250 + 40) / 2". Behind the Owner's switch priceFormulaOn (Off by default = today: only a plain
 * amount is accepted). Used by the order page's Price by Hand box (the Owner's own box, with its reason and log). Only
 * numbers, + - * / ( ) and a percent at the end of a step ("- 10%" takes ten percent off what comes before); never
 * evaluated as code. The answer is rounded to the cent and must be $0 or more.
 */
export const priceFormulaOn = (s: Record<string, unknown> | null | undefined) => s?.priceFormulaOn === true || s?.priceFormulaOn === "true";

/** Does this look like a sum (not a plain amount)? */
export const isFormula = (raw: string) => /[+*/()%]|\d\s*-\s*\d/.test(raw.replace(/^\s*-/, ""));

/** The sum in cents, or null when it cannot be read. */
export function evalPriceFormula(raw: string): number | null {
  const src = raw.replace(/[$,\s]/g, "");
  if (!src || src.length > 80 || !/^[\d.+\-*/()%]+$/.test(src)) return null;
  let i = 0;
  const peek = () => src[i];
  const num = (): number | null => {
    const m = /^\d+(\.\d+)?/.exec(src.slice(i));
    if (!m) return null;
    i += m[0].length;
    return Number(m[0]);
  };
  const factor = (): number | null => {
    if (peek() === "(") {
      i++;
      const v = expr();
      if (v === null || peek() !== ")") return null;
      i++;
      return v;
    }
    if (peek() === "-") {
      i++;
      const v = factor();
      return v === null ? null : -v;
    }
    return num();
  };
  const term = (): number | null => {
    let v = factor();
    while (v !== null && (peek() === "*" || peek() === "/")) {
      const op = src[i++];
      const r = factor();
      if (r === null || (op === "/" && r === 0)) return null;
      v = op === "*" ? v * r : v / r;
    }
    return v;
  };
  const expr = (): number | null => {
    let v = term();
    while (v !== null && (peek() === "+" || peek() === "-")) {
      const op = src[i++];
      const r = term();
      if (r === null) return null;
      if (peek() === "%") {
        i++;
        v = op === "+" ? v * (1 + r / 100) : v * (1 - r / 100);
      } else v = op === "+" ? v + r : v - r;
    }
    return v;
  };
  const v = expr();
  if (v === null || i !== src.length || !Number.isFinite(v)) return null;
  const c = Math.round(v * 100);
  return c >= 0 ? c : null;
}

/** The amount staff typed, as the plain amount a price box reads ("255.00"), when the switch is on and it is a sum. */
export function formulaToAmount(s: Record<string, unknown>, raw: string): string {
  if (!priceFormulaOn(s) || !isFormula(raw)) return raw;
  const c = evalPriceFormula(raw);
  return c === null ? raw : (c / 100).toFixed(2);
}
