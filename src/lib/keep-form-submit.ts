import { startTransition, type FormEvent } from "react";

/**
 * Deep check Nov 30, 2026 21:00 E6 / E7: React 19 resets a form after every `<form action>` run, also when the server
 * answers with an error, so the customer's phone, name and ticked boxes were wiped by "Please check at least one box
 * to sign up." (and a controlled consent box showed unticked while the page still counted it ticked). Sending through
 * onSubmit runs the same action without the reset; the `action` prop stays for a browser with no JavaScript.
 */
export function keepFormSubmit(dispatch: (fd: FormData) => void, formData: (form: HTMLFormElement) => FormData = (f) => new FormData(f)) {
  return (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const fd = formData(e.currentTarget);
    startTransition(() => dispatch(fd));
  };
}
