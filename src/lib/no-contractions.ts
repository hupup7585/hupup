/**
 * No contractions in spoken wording (Abraham's standing rule): "you are", never "you're". Straight and curly
 * apostrophes both count (Hark's Phases 1-3 review, item 12: "you’re", "we’ll" and "don’t" got through).
 * "Let's" is allowed (an approved line uses it).
 *
 * Hotline Deep Check A item 60 (Dec 2026): "'s" after a noun is a possessive, not a contraction ("each player's
 * vest", "Hup Up Attractions's"), so Admin could not save the approved laser tag instructions part 2. "'s" counts as
 * a contraction only after the words that make one ("it's", "that's", "there's", "he's", "what's" ...); every other
 * ending ('t, 're, 'll, 've, 'd, 'm) is always a contraction, as before.
 */
const CONTRACTION = /\b\w+['’](t|re|ll|ve|d|m)\b/i;
const S_CONTRACTION = /\b(it|that|there|here|what|who|where|when|why|how|he|she|this|everyone|everything|someone|something|nobody|nothing|somebody|everybody|today|tonight|tomorrow|name)['’]s\b/i;

export function hasContraction(text: string): boolean {
  const t = text.replace(/\blet['’]s\b/gi, "let us");
  return CONTRACTION.test(t) || S_CONTRACTION.test(t);
}

export const NO_CONTRACTIONS_MESSAGE = "No contractions in a prompt. Please write the words in full (for example: you are, we will, do not).";
