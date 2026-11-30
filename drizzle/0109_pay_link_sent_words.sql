-- Abraham, Nov 30, 2026, 10:25 PM ET (sent by Hark): the exact new words of pay_link_sent (Box 146) and its split
-- pieces are approved, so Hark can upload the recording he has ready. Each slot's exact text counts as confirmed (the
-- same as Abraham's confirm on the Recording text list). Existing rows get the new confirmed text.
INSERT INTO "recording_slots" ("key", "confirmed_text", "confirmed_at") VALUES
('pay_link_sent', 'Done! We just sent you your payment link. Please complete your payment to keep your booking reserved within the next ten minutes. Otherwise, the booking will be released. Thank you for calling Hup Up Attractions!', now()),
('piece:pay_link_sent_start', 'Done! We just sent you your payment link. Please complete your payment to keep your booking reserved', now()),
('piece:within_the_next', 'within the next', now()),
('piece:minutes', 'minutes.', now()),
('piece:pay_link_sent_end', 'Otherwise, the booking will be released. Thank you for calling Hup Up Attractions!', now())
ON CONFLICT ("key") DO UPDATE SET "confirmed_text" = EXCLUDED."confirmed_text", "confirmed_at" = EXCLUDED."confirmed_at";
