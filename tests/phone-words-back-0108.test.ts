import { describe, expect, it, vi } from "vitest";

/*
 * Abraham, Nov 30, 2026, 10:19 PM ET: consent_stopped's live words had become "To start getting messages again", which
 * he never approved (it is in no code version; it was saved as a wording on Hotline prompts). Migration 0108 puts the
 * approved words back live (the existing recording says them) and keeps the other wording as a draft "Waiting for
 * approval" (a proposal for Abraham). A saved "Let's" wording in the three lines that allowed it gives way too.
 */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import { readFileSync } from "node:fs";
import { eq, sql } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { PROMPTS } from "@/lib/ivr/prompts";
import { liveText } from "@/lib/prompt-versions";

const PROPOSED = "This number has opted out of our messages. To start getting messages again, text the word START to 8 4 5 4 1 5 7 5 8 5.";
const run = async () => {
  for (const stmt of readFileSync("drizzle/0108_phone_words_back.sql", "utf8").split("--> statement-breakpoint")) if (stmt.replace(/--.*$/gm, "").trim()) await db.execute(sql.raw(stmt));
};

describe("Migration 0108: approved phone words back on the line", () => {
  it("consent_stopped: the approved words are live again; the unapproved wording waits for Abraham", async () => {
    await db.insert(schema.promptVersions).values({ promptKey: "consent_stopped", text: PROMPTS.consent_stopped.text, status: "replaced", note: "Original wording", createdAt: new Date("2026-11-25T01:00:00Z") });
    await db.insert(schema.promptVersions).values({ promptKey: "consent_stopped", text: PROPOSED, status: "live", createdAt: new Date("2026-11-29T01:00:00Z") });
    await db.insert(schema.voicePrompts).values({ key: "consent_stopped", text: PROPOSED, recordingId: null });
    await db.insert(schema.voicePrompts).values({ key: "cart_empty", text: "Your shopping cart is empty right now. Let's start shopping!" });
    expect(await liveText("consent_stopped")).toBe(PROPOSED);
    await run();
    expect(await liveText("consent_stopped")).toBe(PROMPTS.consent_stopped.text);
    const v = await db.select().from(schema.promptVersions).where(eq(schema.promptVersions.promptKey, "consent_stopped"));
    expect(v.find((x) => x.text === PROPOSED)?.status).toBe("draft");
    expect(v.find((x) => x.text === PROMPTS.consent_stopped.text)?.status).toBe("live");
    expect(await liveText("cart_empty")).toBe("Your shopping cart is empty right now. Let us start shopping!");
    await run(); // running again changes nothing
    expect(await liveText("consent_stopped")).toBe(PROMPTS.consent_stopped.text);
  });
});
