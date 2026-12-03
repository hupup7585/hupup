-- Phase 1 item O3 (checklist 608 "last online"): when each staff member last used Admin, for the Staff page.
-- Written at most once every 5 minutes, only while the switch staffLastActiveOn is on. Additive only.
ALTER TABLE "admin_users" ADD COLUMN IF NOT EXISTS "last_active_at" timestamp with time zone;
