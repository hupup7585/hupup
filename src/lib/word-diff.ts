/**
 * Decided item A2 (Nov 28, 2026): Undo Last Change and Reset to Original, with each setting's history (the decision).
 * The listed alternative, a compare view (configCompareOn, Off): an older version next to the live one, word by word.
 */
export type DiffPart = { text: string; kind: "same" | "added" | "removed" };

/** The words of `from` and `to`, marked same / removed (only in from) / added (only in to), in reading order. */
export function wordDiff(from: string, to: string): DiffPart[] {
  const a = from.split(/(\s+)/).filter((x) => x !== "");
  const b = to.split(/(\s+)/).filter((x) => x !== "");
  // longest common subsequence (texts here are short: a few hundred words at most)
  if (a.length * b.length > 4_000_000) return [{ text: from, kind: "removed" }, { text: to, kind: "added" }];
  const L = Array.from({ length: a.length + 1 }, () => new Array<number>(b.length + 1).fill(0));
  for (let i = a.length - 1; i >= 0; i--) for (let j = b.length - 1; j >= 0; j--) L[i][j] = a[i] === b[j] ? L[i + 1][j + 1] + 1 : Math.max(L[i + 1][j], L[i][j + 1]);
  const out: DiffPart[] = [];
  const push = (text: string, kind: DiffPart["kind"]) => {
    const last = out[out.length - 1];
    if (last && last.kind === kind) last.text += text;
    else out.push({ text, kind });
  };
  let i = 0, j = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) (push(a[i], "same"), i++, j++);
    else if (L[i + 1][j] >= L[i][j + 1]) push(a[i++], "removed");
    else push(b[j++], "added");
  }
  while (i < a.length) push(a[i++], "removed");
  while (j < b.length) push(b[j++], "added");
  return out;
}
