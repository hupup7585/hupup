import { describe, it, expect } from "vitest";
import { approvedNwdLines } from "@/lib/ivr/prompts";

describe("approvedNwdLines (Item 10, for the Admin publish check)", () => {
  it("is empty while both next working day lines are drafts", async () => {
    expect([...(await approvedNwdLines({}))]).toEqual([]);
  });
  it("lists only the slots Abraham approved", async () => {
    const one = await approvedNwdLines({ closing_line_nwd: { approvedAt: "2026-12-03T05:00:00Z" } } as never);
    expect([...one]).toEqual(["closing_line_nwd"]);
    const both = await approvedNwdLines({ closing_line_nwd: { approvedAt: "x" }, yt_closing_line_nwd: { approvedAt: "x" } } as never);
    expect([...both].sort()).toEqual(["closing_line_nwd", "yt_closing_line_nwd"]);
  });
});
