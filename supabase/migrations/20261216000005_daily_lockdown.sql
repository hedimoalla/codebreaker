-- Stops anyone reading the daily word straight from the table. Run this AFTER the
-- app that uses daily_start / daily_guess is live: older builds read the word
-- from here and their daily challenge stops working. Safe to re-run.

begin;

drop policy if exists "Public read daily challenge" on daily_challenges;
revoke select on table daily_challenges from anon, authenticated;

commit;
