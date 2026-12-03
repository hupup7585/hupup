/**
 * Structured data for a <script type="application/ld+json"> tag (deep check W-05, Dec 2, 2026): "<" is written as
 * \u003c (and the line separators as their escapes), so words typed in Admin such as "</script>" can never end the tag.
 * JSON readers (Google) read the same values.
 */
export function jsonLdHtml(data: unknown): string {
  return JSON.stringify(data).replace(/</g, "\\u003c").replace(/>/g, "\\u003e").replace(/&/g, "\\u0026").replace(/\u2028/g, "\\u2028").replace(/\u2029/g, "\\u2029");
}
