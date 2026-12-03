import { describe, expect, it, vi } from "vitest";

/* CR-B85 (Complete Rental System spec 10.2, call log direction): calls placed from Admin are listed on the Call Log,
   marked Outgoing, with "More Call Statistics" on (Off). Refused attempts and other history are not listed. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import { readFileSync } from "node:fs";
import { db, schema } from "@/lib/db";
import { outgoingCalls } from "@/lib/outgoing-calls";

describe("CR-B85: outgoing calls on the Call Log", () => {
  it("lists click-to-call and phone bar calls, newest first; refused attempts and other history are left out", async () => {
    const at = (m: number) => new Date(Date.UTC(2026, 11, 3, 17, m));
    await db.insert(schema.auditLog).values([
      { action: "phone.click_to_call", entityType: "call", entityId: "CA1", after: { staff: "+18455550101", customer: "+18455550199", result: "placed" }, createdAt: at(1) },
      { action: "phone.click_to_call_refused", entityType: "call", entityId: "none", after: { result: "rest" }, createdAt: at(2) },
      { action: "phone.phone_bar_call", entityType: "call", entityId: "CA2", after: { from: "client:hupup-staff-1", to: "+18455550188", result: "placed" }, createdAt: at(3) },
      { action: "order.update", entityType: "order", entityId: "5", after: {}, createdAt: at(4) },
    ] as never);
    const list = await outgoingCalls();
    expect(list.map((c) => [c.how, c.to])).toEqual([["Phone Bar", "+18455550188"], ["Click-to-Call", "+18455550199"]]);
  });

  it("the Call Log shows them only with More Call Statistics on, marked Outgoing", () => {
    const page = readFileSync("src/app/admin/(app)/calls/page.tsx", "utf8");
    expect(page).toContain("const outgoing = ringLog ?");
    expect(page).toContain("data-outgoing-calls");
    expect(page).toContain("<td className=\"td\">Outgoing</td>");
  });
});
