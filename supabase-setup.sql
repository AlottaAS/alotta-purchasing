-- Alotta Purchasing: database setup
-- Run this once in Supabase: SQL Editor > New query > paste everything > Run.
-- Safe to run again: it only creates what is missing and refreshes the rules.

-- 1. One table holds every record (companies, suppliers, POs, product register).
--    "path" is the record's address, for example 'pos/AEC-26-0007' or 'entities/AAS'.
create table if not exists public.docs (
  path       text primary key,
  col        text not null,
  data       jsonb not null,
  updated_at timestamptz not null default now(),
  updated_by text
);
create index if not exists docs_col_idx on public.docs (col);

-- 2. The people allowed into the app. Add or remove people here
--    (or in Table Editor > members) AND under Authentication > Users.
create table if not exists public.members (
  email text primary key,
  name  text not null
);
insert into public.members (email, name) values
  ('stephan@alotta.com',  'Stephan Skogen'),
  ('iris@alotta.com',     'Iris Giske'),
  ('tom.erik@alotta.com', 'Tom Erik Falkevik')
on conflict (email) do update set name = excluded.name;

-- 3. Is the signed-in person on the members list?
create or replace function public.is_member() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.members
    where lower(email) = lower(coalesce(auth.jwt() ->> 'email', ''))
  );
$$;

-- 4. Access rules: only members can read or write. POs can never be deleted.
alter table public.docs    enable row level security;
alter table public.members enable row level security;

drop policy if exists docs_member_all    on public.docs;
drop policy if exists docs_member_select on public.docs;
drop policy if exists docs_member_insert on public.docs;
drop policy if exists docs_member_update on public.docs;
drop policy if exists docs_member_delete on public.docs;
create policy docs_member_select on public.docs for select to authenticated using (public.is_member());
create policy docs_member_insert on public.docs for insert to authenticated with check (public.is_member());
create policy docs_member_update on public.docs for update to authenticated using (public.is_member()) with check (public.is_member());
create policy docs_member_delete on public.docs for delete to authenticated using (public.is_member() and col <> 'pos');

drop policy if exists members_read on public.members;
create policy members_read on public.members for select to authenticated using (public.is_member());

-- 5. Stamp every change with time and person.
create or replace function public.docs_stamp() returns trigger
language plpgsql as $$
begin
  new.updated_at := now();
  new.updated_by := coalesce(auth.jwt() ->> 'email', new.updated_by);
  new.col := regexp_replace(new.path, '/[^/]+$', '');
  return new;
end $$;
drop trigger if exists docs_stamp on public.docs;
create trigger docs_stamp before insert or update on public.docs
for each row execute function public.docs_stamp();

-- 6. Hand out PO numbers one at a time, so two people saving at once
--    can never get the same number.
create or replace function public.allocate_po_number(p_entity text) returns json
language plpgsql security definer set search_path = public as $$
declare
  e   jsonb;
  yy  text := to_char(now() at time zone 'Europe/Oslo', 'YY');
  seq int;
  num text;
  pfx text;
  pad int;
begin
  if not public.is_member() then
    raise exception 'Not allowed';
  end if;
  select data into e from public.docs where path = 'entities/' || p_entity for update;
  if e is null then
    raise exception 'Company settings not found for %', p_entity;
  end if;
  if coalesce((e ->> 'yearlyReset')::boolean, false)
     and coalesce(e ->> 'lastYear', '') <> '' and e ->> 'lastYear' <> yy then
    seq := 1;
  else
    seq := coalesce(nullif(e ->> 'lastSeq', '')::int, 0) + 1;
  end if;
  pfx := coalesce(nullif(e ->> 'prefix', ''), p_entity);
  pad := coalesce(nullif(e ->> 'pad', '')::int, 4);
  loop
    num := pfx || '-' || yy || '-' || lpad(seq::text, pad, '0');
    exit when not exists (select 1 from public.docs where path = 'pos/' || num);
    seq := seq + 1;
  end loop;
  update public.docs
     set data = data || jsonb_build_object('lastSeq', seq, 'lastYear', yy)
   where path = 'entities/' || p_entity;
  return json_build_object('num', num, 'seq', seq, 'yy', yy);
end $$;
revoke all on function public.allocate_po_number(text) from public, anon;
grant execute on function public.allocate_po_number(text) to authenticated;

-- 7. Live updates: everyone sees changes as they happen.
alter table public.docs replica identity full;
do $$
begin
  alter publication supabase_realtime add table public.docs;
exception
  when duplicate_object then null;
  when undefined_object then null;
end $$;
