import * as E from "@/lib/studio/engine";

/* Browser-safe: used by the studio word editor and by Make from Text. */
/** Item 22: where each word is in a clip made from text, estimated from the gaps of silence and the word lengths. */
export function wordTimes(c: E.Clip, words: string[], threshold = 0.02): { word: string; from: number; to: number }[] {
  if (!words.length || !c.data.length) return [];
  const b = E.soundBounds(c, threshold);
  if (!b) return [];
  // the quiet gaps inside the sound (at least 60 ms) are the most likely word breaks
  const win = Math.round(c.rate * 0.01);
  const quiet: number[] = [];
  let run = 0;
  for (let i = Math.round(b.from * c.rate); i < Math.round(b.to * c.rate); i += win) {
    let p = 0;
    for (let j = i; j < Math.min(i + win, c.data.length); j++) p = Math.max(p, Math.abs(c.data[j]));
    if (p < threshold) run++;
    else {
      if (run >= 6) quiet.push((i - (run * win) / 2) / c.rate);
      run = 0;
    }
  }
  // the expected break points from word lengths, each moved to the nearest quiet gap when one is close
  const total = words.reduce((n, w) => n + w.length + 1, 0);
  const span = b.to - b.from;
  let acc = 0;
  const cuts: number[] = [];
  for (let i = 0; i < words.length - 1; i++) {
    acc += words[i].length + 1;
    const guess = b.from + (acc / total) * span;
    const near = quiet.reduce((best, q) => (Math.abs(q - guess) < Math.abs(best - guess) ? q : best), Infinity);
    cuts.push(Math.abs(near - guess) < span / words.length / 2 ? near : guess);
  }
  const edges = [b.from, ...cuts.sort((x, y) => x - y), b.to];
  return words.map((w, i) => ({ word: w, from: Math.round(edges[i] * 1000) / 1000, to: Math.round(edges[i + 1] * 1000) / 1000 }));
}
