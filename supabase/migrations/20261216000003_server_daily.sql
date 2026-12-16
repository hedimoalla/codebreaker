-- Server-checked daily puzzle: the browser gets the numbers, never the word, until
-- the game is over. Attempts and the start time are kept here, so clearing local
-- data or editing it changes nothing. Players are identified by an anonymous
-- sign-in (Authentication > Providers > Anonymous must be enabled).
-- Run before deploying the app that calls these functions. Safe to re-run.

begin;

-- Other real words made of the same letters; a matching one also solves the puzzle.
-- Filled by 20261216000004_daily_alternates.sql.
alter table daily_word_pool add column if not exists alternates text[] not null default '{}';

create table if not exists daily_plays (
  user_id uuid not null references auth.users on delete cascade,
  date date not null,
  lang text not null check (lang in ('en', 'fr')),
  started_at timestamptz not null default now(),
  wrong text[] not null default '{}',
  solved boolean not null default false,
  finished_at timestamptz,
  primary key (user_id, date, lang)
);

-- No policies and no grants: only the functions below can touch it.
alter table daily_plays enable row level security;
revoke all on table daily_plays from anon, authenticated;

-- The letters' numbers in an order that is the same for every player.
create or replace function daily_sequence(p_word text, p_date date, p_lang text)
returns text language sql stable set search_path = public as $$
  select string_agg((ascii(substr(p_word, i, 1)) - 64)::text, ''
                    order by md5(to_char(p_date, 'YYYY-MM-DD') || p_lang || p_word || i::text))
  from generate_series(1, length(p_word)) as i;
$$;

-- Total of the first p_count letters' numbers.
create or replace function daily_sum(p_word text, p_count int)
returns int language sql immutable set search_path = public as $$
  select sum(ascii(substr(p_word, i, 1)) - 64)::int from generate_series(1, p_count) as i;
$$;

-- What the player is allowed to see. 'sums' is keyed by 0-based tile position.
create or replace function daily_state(p_play daily_plays, p_word text)
returns jsonb language sql stable set search_path = public as $$
  select jsonb_build_object(
    'date', p_play.date,
    'length', length(p_word),
    'sequence', daily_sequence(p_word, p_play.date, p_play.lang),
    'sums', jsonb_build_object('1', daily_sum(p_word, 2), '3', daily_sum(p_word, 4)),
    'wrong', to_jsonb(p_play.wrong),
    'solved', p_play.solved,
    'finished', p_play.finished_at is not null,
    'elapsed_ms', floor(extract(epoch from (coalesce(p_play.finished_at, now()) - p_play.started_at)) * 1000),
    'word', case when p_play.finished_at is not null then p_word end
  );
$$;

-- Opens (or resumes) today's puzzle and starts the clock.
create or replace function daily_start(p_lang text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_today date := (now() at time zone 'utc')::date;
  v_word text;
  v_play daily_plays;
begin
  if auth.uid() is null then raise exception 'Sign in first'; end if;
  if p_lang is null or p_lang not in ('en', 'fr') then raise exception 'Unknown language'; end if;

  v_word := assign_daily_word(p_lang, v_today);

  insert into daily_plays (user_id, date, lang)
  values (auth.uid(), v_today, p_lang)
  on conflict (user_id, date, lang) do nothing;

  select * into v_play from daily_plays d
  where d.user_id = auth.uid() and d.date = v_today and d.lang = p_lang;

  return daily_state(v_play, v_word);
end;
$$;

-- Checks one guess. Three wrong guesses end the game; repeating one is free.
create or replace function daily_guess(p_lang text, p_date date, p_guess text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_today date := (now() at time zone 'utc')::date;
  v_guess text := upper(p_guess);
  v_word text;
  v_alternates text[];
  v_play daily_plays;
begin
  -- Yesterday stays open for a puzzle that was started before midnight UTC.
  if p_date is null or p_date < v_today - 1 or p_date > v_today then
    raise exception 'That daily puzzle is closed';
  end if;
  if v_guess is null or v_guess !~ '^[A-Z]{5}$' then raise exception 'A guess is 5 letters'; end if;

  -- The row lock stops parallel requests from getting extra attempts.
  select * into v_play from daily_plays d
  where d.user_id = auth.uid() and d.date = p_date and d.lang = p_lang
  for update;
  if not found then raise exception 'Open the daily puzzle first'; end if;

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

revoke all on function daily_sequence(text, date, text) from public, anon, authenticated;
revoke all on function daily_sum(text, int) from public, anon, authenticated;
revoke all on function daily_state(daily_plays, text) from public, anon, authenticated;
revoke all on function daily_start(text) from public, anon;
revoke all on function daily_guess(text, date, text) from public, anon;
grant execute on function daily_start(text) to authenticated;
grant execute on function daily_guess(text, date, text) to authenticated;

commit;
