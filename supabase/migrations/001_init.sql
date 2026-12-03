-- Audio Twin Finder schema.
-- Nobody can read or write the table directly (RLS on, no policies).
-- The site only talks to the security-definer functions below, which
-- return a person's contact details ONLY to someone whose data matches
-- them as an audio twin.

create table if not exists public.twin_entries (
  id            uuid primary key default gen_random_uuid(),
  secret        uuid not null unique default gen_random_uuid(),
  created_at    timestamptz not null default now(),

  -- the person who submits ("me")
  self_city     text not null default '',
  self_country  text not null default '',
  self_age      int,
  self_sign     text not null default '',
  self_listens  text not null default '',
  self_joined   text not null default '',   -- YYYY-MM

  -- what their twin card says
  twin_city     text not null default '',
  twin_country  text not null default '',
  twin_age      int,
  twin_sign     text not null default '',
  twin_listens  text not null default '',
  twin_joined   text not null default '',

  artists       text[] not null default '{}',

  handle        text not null default '',
  email         text not null default '',

  constraint len_ok check (
    length(self_city) <= 80 and length(self_country) <= 80 and
    length(twin_city) <= 80 and length(twin_country) <= 80 and
    length(self_sign) <= 20 and length(twin_sign) <= 20 and
    length(self_listens) <= 20 and length(twin_listens) <= 20 and
    self_joined ~ '^(\d{4}-\d{2})?$' and twin_joined ~ '^(\d{4}-\d{2})?$' and
    length(handle) <= 120 and length(email) <= 200 and
    coalesce(array_length(artists, 1), 0) <= 2
  ),
  constraint age_ok check (
    (self_age is null or self_age between 10 and 110) and
    (twin_age is null or twin_age between 10 and 110)
  )
);

alter table public.twin_entries enable row level security;
revoke all on public.twin_entries from anon, authenticated;

create or replace function public.twin_norm(t text)
returns text language sql immutable set search_path = public as $$
  select regexp_replace(lower(trim(coalesce(t, ''))), '[^[:alnum:]]+', '', 'g')
$$;

-- How well profile B fits profile A (0..11).
create or replace function public.twin_side_score(
  a_city text, a_country text, a_age int, a_sign text, a_listens text, a_joined text,
  b_city text, b_country text, b_age int, b_sign text, b_listens text, b_joined text
) returns int language sql immutable set search_path = public as $$
  select
    (case when twin_norm(a_city) <> '' and twin_norm(a_city) = twin_norm(b_city) then 2 else 0 end) +
    (case when twin_norm(a_country) <> '' and twin_norm(a_country) = twin_norm(b_country) then 2 else 0 end) +
    (case when a_age is null or b_age is null then 0
          when a_age = b_age then 2
          when abs(a_age - b_age) = 1 then 1 else 0 end) +
    (case when twin_norm(a_sign) <> '' and twin_norm(a_sign) = twin_norm(b_sign) then 2 else 0 end) +
    (case when twin_norm(a_listens) <> '' and twin_norm(a_listens) = twin_norm(b_listens) then 1 else 0 end) +
    (case when a_joined = '' or b_joined = '' then 0
          when a_joined = b_joined then 2
          when left(a_joined, 4) = left(b_joined, 4) then 1 else 0 end)
$$;

-- A side "fits" when the hard facts agree (star sign, age ±1, join year)
-- and enough of the rest lines up. City may differ: Spotify only says
-- "close to" a city.
create or replace function public.twin_side_fits(
  a_city text, a_country text, a_age int, a_sign text, a_listens text, a_joined text,
  b_city text, b_country text, b_age int, b_sign text, b_listens text, b_joined text
) returns boolean language sql immutable set search_path = public as $$
  select
    twin_norm(a_sign) <> '' and twin_norm(a_sign) = twin_norm(b_sign)
    and a_age is not null and b_age is not null and abs(a_age - b_age) <= 1
    and a_joined <> '' and left(a_joined, 4) = left(b_joined, 4)
    and twin_side_score(a_city, a_country, a_age, a_sign, a_listens, a_joined,
                        b_city, b_country, b_age, b_sign, b_listens, b_joined) >= 7
$$;

create or replace function public.submit_twin_entry(entry jsonb)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  new_secret uuid;
  arts text[];
begin
  select coalesce(array_agg(left(trim(x), 120)) filter (where trim(x) <> ''), '{}')
    into arts
    from jsonb_array_elements_text(coalesce(entry->'artists', '[]'::jsonb)) as x;

  insert into twin_entries (
    self_city, self_country, self_age, self_sign, self_listens, self_joined,
    twin_city, twin_country, twin_age, twin_sign, twin_listens, twin_joined,
    artists, handle, email
  ) values (
    trim(coalesce(entry#>>'{me,city}', '')),
    trim(coalesce(entry#>>'{me,country}', '')),
    nullif(entry#>>'{me,age}', '')::int,
    trim(coalesce(entry#>>'{me,sign}', '')),
    trim(coalesce(entry#>>'{me,listens}', '')),
    coalesce(entry#>>'{me,joined}', ''),
    trim(coalesce(entry#>>'{twin,city}', '')),
    trim(coalesce(entry#>>'{twin,country}', '')),
    nullif(entry#>>'{twin,age}', '')::int,
    trim(coalesce(entry#>>'{twin,sign}', '')),
    trim(coalesce(entry#>>'{twin,listens}', '')),
    coalesce(entry#>>'{twin,joined}', ''),
    arts[1:2],
    trim(coalesce(entry#>>'{contact,handle}', '')),
    lower(trim(coalesce(entry#>>'{contact,email}', '')))
  )
  returning secret into new_secret;
  return new_secret;
end $$;

-- Matches for the entry that owns `p_secret`.
--   kind = 'mutual'  : you are each other's twin
--   kind = 'my_twin' : they look like the twin on your card
--   kind = 'their_twin' : you look like the twin on their card
create or replace function public.find_twin_matches(p_secret uuid)
returns table (
  kind text, score int, created_at timestamptz,
  city text, country text, age int, sign text, listens text, joined text,
  artists text[], handle text, email text
)
language sql
stable
security definer
set search_path = public
as $$
  with me as (select * from twin_entries where secret = p_secret),
  scored as (
    select o.*,
      twin_side_fits(me.twin_city, me.twin_country, me.twin_age, me.twin_sign, me.twin_listens, me.twin_joined,
                     o.self_city, o.self_country, o.self_age, o.self_sign, o.self_listens, o.self_joined) as fwd,
      twin_side_fits(o.twin_city, o.twin_country, o.twin_age, o.twin_sign, o.twin_listens, o.twin_joined,
                     me.self_city, me.self_country, me.self_age, me.self_sign, me.self_listens, me.self_joined) as back,
      twin_side_score(me.twin_city, me.twin_country, me.twin_age, me.twin_sign, me.twin_listens, me.twin_joined,
                      o.self_city, o.self_country, o.self_age, o.self_sign, o.self_listens, o.self_joined)
      + twin_side_score(o.twin_city, o.twin_country, o.twin_age, o.twin_sign, o.twin_listens, o.twin_joined,
                        me.self_city, me.self_country, me.self_age, me.self_sign, me.self_listens, me.self_joined)
      + (select count(*)::int from unnest(o.artists) a
          where twin_norm(a) in (select twin_norm(x) from unnest(me.artists) x)) as total
    from twin_entries o, me
    where o.id <> me.id
  )
  select
    case when fwd and back then 'mutual' when fwd then 'my_twin' else 'their_twin' end,
    total, s.created_at,
    s.self_city, s.self_country, s.self_age, s.self_sign, s.self_listens, s.self_joined,
    s.artists, s.handle, s.email
  from scored s
  where fwd or back
  order by (fwd and back) desc, total desc
  limit 10
$$;

-- The owner's own entry (for the "check later" page).
create or replace function public.get_my_twin_entry(p_secret uuid)
returns setof twin_entries
language sql stable security definer set search_path = public as $$
  select * from twin_entries where secret = p_secret
$$;

create or replace function public.delete_my_twin_entry(p_secret uuid)
returns boolean
language plpgsql security definer set search_path = public as $$
begin
  delete from twin_entries where secret = p_secret;
  return found;
end $$;

revoke all on function public.submit_twin_entry(jsonb) from public;
revoke all on function public.find_twin_matches(uuid) from public;
revoke all on function public.get_my_twin_entry(uuid) from public;
revoke all on function public.delete_my_twin_entry(uuid) from public;
grant execute on function public.submit_twin_entry(jsonb) to anon, authenticated;
grant execute on function public.find_twin_matches(uuid) to anon, authenticated;
grant execute on function public.get_my_twin_entry(uuid) to anon, authenticated;
grant execute on function public.delete_my_twin_entry(uuid) to anon, authenticated;
