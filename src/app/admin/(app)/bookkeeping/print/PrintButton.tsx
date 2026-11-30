"use client";

export default function PrintButton() {
  return (
    <button onClick={() => window.print()} className="btn-dark print:hidden">
      Print or Save as PDF
    </button>
  );
}
