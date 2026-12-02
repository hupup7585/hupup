"use client";

import { useFormStatus } from "react-dom";

/**
 * A form's submit button that shows "Saving..." while the form is being sent, so it cannot be pressed twice (Hark's
 * review L1). It is never greyed out for any other reason.
 */
export function SubmitButton({ children, className = "btn-dark", pendingLabel = "Saving...", disabled = false }: { children: React.ReactNode; className?: string; pendingLabel?: string; disabled?: boolean }) {
  const { pending } = useFormStatus();
  return (
    <button className={className} disabled={pending || disabled} aria-busy={pending}>
      {pending ? pendingLabel : children}
    </button>
  );
}
