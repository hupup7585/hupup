-- A516 (msg-other, Dec 3, 2026): the Owner can hide one incoming client email from other staff who can open the
-- Inbox. Used only while the Owner's switch inboxHideOn (app_settings, default Off) is on. Starts empty; no data changed.
ALTER TABLE "inbox_emails" ADD COLUMN IF NOT EXISTS "hidden_at" timestamp with time zone;
