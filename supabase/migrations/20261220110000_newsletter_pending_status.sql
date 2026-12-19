-- =============================================================================
-- 20261220110000_newsletter_pending_status.sql
-- Newsletter double opt-in, step 1 of 2: a new enum value.
--
-- 'pending' = the address was entered in the newsletter form but the person has not
-- yet clicked the emailed confirmation link. It is on its own in this file because
-- Postgres does not allow a new enum value to be used in the transaction that adds it;
-- the next migration (20261220110001) uses it.
-- =============================================================================
alter type public.newsletter_status add value if not exists 'pending' before 'subscribed';
