-- Abraham, Nov 30, 2026, 10:19 PM ET (sent by Hark). Two phone lines are put back to the approved words, so the
-- recordings on the line match them again. Nothing is deleted: every version stays in the version history.
-- 1) consent_stopped: "To start getting messages again" was never approved. The approved words ("To get messages
--    again", the wording in the code) are live again; the other wording stays as a draft "Waiting for approval", a
--    proposal for Abraham.
UPDATE "prompt_versions" SET "status" = 'draft', "note" = 'Proposal for Abraham (not approved yet; put back Nov 30, 2026)'
WHERE "prompt_key" = 'consent_stopped' AND "status" = 'live' AND "text" ILIKE '%start getting messages again%';
--> statement-breakpoint
UPDATE "voice_prompts" SET "text" = NULL, "updated_at" = now()
WHERE "key" = 'consent_stopped' AND "text" ILIKE '%start getting messages again%';
--> statement-breakpoint
UPDATE "prompt_versions" SET "status" = 'live'
WHERE "id" = (
  SELECT "id" FROM "prompt_versions"
  WHERE "prompt_key" = 'consent_stopped' AND "status" = 'replaced' AND "text" NOT ILIKE '%start getting messages again%'
  ORDER BY "created_at" DESC, "id" DESC LIMIT 1
) AND NOT EXISTS (SELECT 1 FROM "prompt_versions" WHERE "prompt_key" = 'consent_stopped' AND "status" = 'live');
--> statement-breakpoint
-- 2) No short forms in any phone line ("Let's" included): a saved Admin wording with "Let's" in the three lines that
--    allowed it gives way to the spelled-out words in the code ("Let us ...").
UPDATE "prompt_versions" SET "status" = 'replaced'
WHERE "prompt_key" IN ('cart_empty', 'cart_cleared', 'field_unclear') AND "status" = 'live' AND ("text" LIKE '%Let''s%' OR "text" LIKE '%Let’s%');
--> statement-breakpoint
UPDATE "voice_prompts" SET "text" = NULL, "updated_at" = now()
WHERE "key" IN ('cart_empty', 'cart_cleared', 'field_unclear') AND ("text" LIKE '%Let''s%' OR "text" LIKE '%Let’s%');
