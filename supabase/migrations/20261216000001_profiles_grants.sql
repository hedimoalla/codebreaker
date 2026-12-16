-- Cloud save: let signed-in players (anonymous sign-ins use the "authenticated"
-- role) reach the profiles table. Row-level security still limits each player
-- to their own row. Safe to re-run.
grant select, insert, update on table public.profiles to authenticated;
