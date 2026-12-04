/* Browser-safe: the no-contractions word check (rules and history in no-contractions.ts). */
export const CONTRACTION = /\b\w+['’](t|re|ll|ve|d|m)\b/i;
const S_CONTRACTION = /\b(it|that|there|here|what|who|where|when|why|how|he|she|this|everyone|everything|someone|something|nobody|nothing|somebody|everybody|today|tonight|tomorrow|name)['’]s\b/i;

export function hasContraction(text: string, allowLets = true): boolean {
  const t = allowLets ? text.replace(/\blet['’]s\b/gi, "let us") : text;
  return CONTRACTION.test(t) || S_CONTRACTION.test(t) || (!allowLets && /\blet['’]s\b/i.test(t));
}

