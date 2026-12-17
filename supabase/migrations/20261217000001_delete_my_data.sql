-- "Delete my online data": lets a player erase everything stored under their own
-- anonymous ID. Safe to re-run.

create or replace function delete_my_data()
returns void language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'Sign in first'; end if;
  -- The player's rows in profiles, daily_plays, ranked_sessions and leaderboard
  -- are removed with the account (on delete cascade).
  delete from auth.users where id = auth.uid();
end;
$$;

revoke all on function delete_my_data() from public, anon;
grant execute on function delete_my_data() to authenticated;
