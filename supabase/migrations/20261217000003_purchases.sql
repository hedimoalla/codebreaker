-- Purchases of the Daily Word Archive. Rows are written only by the paddle-webhook
-- function, after Paddle confirms a payment. Run after 20261217000002_daily_archive.sql.
-- Once this has run, the archive is locked for anyone who has not bought it.
-- Safe to re-run.

begin;

-- user_id is empty only if Paddle reports a refund before the payment itself.
create table if not exists purchases (
  transaction_id text primary key,
  user_id uuid references auth.users on delete cascade,
  purchased_at timestamptz not null default now(),
  refunded_at timestamptz
);
create index if not exists purchases_user_idx on purchases (user_id);

-- No policies: players cannot read or write this table directly.
alter table purchases enable row level security;
revoke all on table purchases from anon, authenticated;
grant select, insert, update on table purchases to service_role;

create or replace function archive_allowed()
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from purchases p where p.user_id = auth.uid() and p.refunded_at is null);
$$;

-- The game also asks this to show "Owned"; it only ever answers about the caller.
revoke all on function archive_allowed() from public, anon;
grant execute on function archive_allowed() to authenticated;

commit;
