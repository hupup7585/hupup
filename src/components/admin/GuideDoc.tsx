import type React from "react";

/** A small Markdown reader: headings, lists and paragraphs; `code` and **bold** shown plainly. */
export function GuideDoc({ text }: { text: string }) {
  const plain = (t: string) => t.replace(/\*\*(.+?)\*\*/g, "$1").replace(/`([^`]+)`/g, "$1");
  const blocks: React.ReactNode[] = [];
  let list: string[] = [];
  const flush = () => {
    if (list.length) blocks.push(<ul key={`u${blocks.length}`} className="mb-3 list-disc space-y-1 pl-5 text-sm">{list.map((l, i) => <li key={i}>{plain(l)}</li>)}</ul>);
    list = [];
  };
  for (const line of text.split("\n").slice(1)) {
    if (/^- /.test(line)) list.push(line.slice(2));
    else if (/^\s{2,}\S/.test(line) && list.length) list[list.length - 1] += " " + line.trim();
    else {
      flush();
      if (/^##+ /.test(line)) blocks.push(<h3 key={`h${blocks.length}`} className="mb-1 mt-4 font-bold">{plain(line.replace(/^#+ /, ""))}</h3>);
      else if (line.trim()) blocks.push(<p key={`p${blocks.length}`} className="mb-2 text-sm">{plain(line)}</p>);
    }
  }
  flush();
  return <>{blocks}</>;
}

