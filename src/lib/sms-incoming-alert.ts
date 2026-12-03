/** Deep check Dec 2 item 11: at most one Owner alert an hour (each server instance) when an incoming text fails. */
let lastAlert = 0;

export async function alertTextFailed(from: string | undefined, e: unknown) {
  if (Date.now() - lastAlert <= 3600_000) return;
  lastAlert = Date.now();
  await (await import("@/lib/ops-alerts"))
    .alertOwner("A text message could not be handled", `A text from ${from || "an unknown number"} could not be handled (${(e as Error)?.message ?? e}). The sender got no reply. Please check the Texts page and reply by hand if needed.`)
    .catch(() => undefined);
}

/** For tests: forget the last alert time. */
export function _resetSmsAlertForTests() {
  lastAlert = 0;
}
