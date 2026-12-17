-- Daily Word Archive: earlier daily puzzles, played and checked on the server like the
-- daily. Run after 20261216000003_server_daily.sql. Safe to re-run.

begin;

-- Who may use the archive: everyone, until 20261217000003_purchases.sql replaces
-- this with a purchase check. Only created if missing, so re-running this file
-- does not unlock the archive again.
do $do$
begin
  if to_regprocedure('public.archive_allowed()') is null then
    create function public.archive_allowed() returns boolean
      language sql stable set search_path = public as 'select true';
  end if;
end
$do$;

-- Checks one guess on a puzzle the player has opened. The callers decide which
-- dates are open. Three wrong guesses end the game; repeating one is free.
create or replace function judge_guess(p_lang text, p_date date, p_guess text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_guess text := upper(p_guess);
  v_word text;
  v_alternates text[];
  v_play daily_plays;
begin
  if v_guess is null or v_guess !~ '^[A-Z]{5}$' then raise exception 'A guess is 5 letters'; end if;

  -- The row lock stops parallel requests from getting extra attempts.
  select * into v_play from daily_plays d
  where d.user_id = auth.uid() and d.date = p_date and d.lang = p_lang
  for update;
  if not found then raise exception 'Open the puzzle first'; end if;

  select c.word into v_word from daily_challenges c where c.date = p_date and c.lang = p_lang;

  if v_play.finished_at is null then
    select p.alternates into v_alternates from daily_word_pool p where p.word = v_word and p.lang = p_lang;

    if v_guess = v_word or (
      v_guess = any(coalesce(v_alternates, '{}'))
      and daily_sum(v_guess, 2) = daily_sum(v_word, 2)
      and daily_sum(v_guess, 4) = daily_sum(v_word, 4)
    ) then
      v_play.solved := true;
      v_play.finished_at := now();
    elsif not (v_guess = any(v_play.wrong)) then
      v_play.wrong := array_append(v_play.wrong, v_guess);
      if cardinality(v_play.wrong) >= 3 then v_play.finished_at := now(); end if;
    end if;

    update daily_plays d
    set wrong = v_play.wrong, solved = v_play.solved, finished_at = v_play.finished_at
    where d.user_id = v_play.user_id and d.date = v_play.date and d.lang = v_play.lang;
  end if;

  return daily_state(v_play, v_word);
end;
$$;

create or replace function daily_guess(p_lang text, p_date date, p_guess text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_today date := (now() at time zone 'utc')::date;
begin
  -- Yesterday stays open for a puzzle that was started before midnight UTC.
  if p_date is null or p_date < v_today - 1 or p_date > v_today then
    raise exception 'That daily puzzle is closed';
  end if;
  return judge_guess(p_lang, p_date, p_guess);
end;
$$;

-- Every past day in one language, newest first. A word is only included once
-- this player has finished it.
create or replace function archive_list(p_lang text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_today date := (now() at time zone 'utc')::date;
begin
  if auth.uid() is null then raise exception 'Sign in first'; end if;
  if not archive_allowed() then raise exception 'The archive is locked'; end if;
  if p_lang is null or p_lang not in ('en', 'fr') then raise exception 'Unknown language'; end if;

  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'date', c.date,
      'status', case
        when d.user_id is null then 'new'
        when d.finished_at is null then 'playing'
        when d.solved then 'solved'
        else 'missed' end,
      'word', case when d.finished_at is not null then c.word end
    ) order by c.date desc)
    from daily_challenges c
    left join daily_plays d on d.user_id = auth.uid() and d.date = c.date and d.lang = c.lang
    where c.lang = p_lang and c.date < v_today and c.word ~ '^[A-Z]{5}$'
  ), '[]'::jsonb);
end;
$$;

-- Opens (or resumes) a past puzzle.
create or replace function archive_start(p_lang text, p_date date)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_today date := (now() at time zone 'utc')::date;
  v_word text;
  v_play daily_plays;
begin
  if auth.uid() is null then raise exception 'Sign in first'; end if;
  if not archive_allowed() then raise exception 'The archive is locked'; end if;

  select c.word into v_word from daily_challenges c
  where c.date = p_date and c.lang = p_lang and c.date < v_today and c.word ~ '^[A-Z]{5}$';
  if not found then raise exception 'That puzzle is not in the archive'; end if;

  insert into daily_plays (user_id, date, lang)
  values (auth.uid(), p_date, p_lang)
  on conflict (user_id, date, lang) do nothing;

  select * into v_play from daily_plays d
  where d.user_id = auth.uid() and d.date = p_date and d.lang = p_lang;

  return daily_state(v_play, v_word);
end;
$$;

create or replace function archive_guess(p_lang text, p_date date, p_guess text)
returns jsonb language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'Sign in first'; end if;
  if not archive_allowed() then raise exception 'The archive is locked'; end if;
  if p_date is null or p_date >= (now() at time zone 'utc')::date then
    raise exception 'That puzzle is not in the archive';
  end if;
  return judge_guess(p_lang, p_date, p_guess);
end;
$$;

revoke all on function archive_allowed() from public, anon;
revoke all on function judge_guess(text, date, text) from public, anon, authenticated;
revoke all on function archive_list(text) from public, anon;
revoke all on function archive_start(text, date) from public, anon;
revoke all on function archive_guess(text, date, text) from public, anon;
grant execute on function archive_list(text) to authenticated;
grant execute on function archive_start(text, date) to authenticated;
grant execute on function archive_guess(text, date, text) to authenticated;

commit;
