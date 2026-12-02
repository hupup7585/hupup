import type { LegalBlock } from "@/lib/legal-pages";
import { titleCase } from "@/lib/title-case";

/** The Owner's legal page text (website plan item 69): headings (in Title Case: only the capitals change) and paragraphs, plain words. */
export default function LegalText({ blocks }: { blocks: LegalBlock[] }) {
  return (
    <>
      {blocks.map((b, i) => ("heading" in b ? <h2 key={i}>{titleCase(b.heading)}</h2> : <p key={i}>{b.paragraph}</p>))}
    </>
  );
}
