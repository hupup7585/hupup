import { parseMarks } from "@/lib/doc-marks";

/** New plan A405 (docMarksOn): **bold** and ==highlight== shown as plain React text (no HTML from the words). Off = the text as typed. */
export default function MarkedText({ text, on }: { text: string; on: boolean }) {
  if (!on) return <>{text}</>;
  return (
    <>
      {parseMarks(text).map((p, i) => (p.bold ? <b key={i}>{p.text}</b> : p.mark ? <mark key={i}>{p.text}</mark> : <span key={i}>{p.text}</span>))}
    </>
  );
}
