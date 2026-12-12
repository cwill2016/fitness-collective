-- Fitness Collective: database setup.
-- Paste this whole file into Supabase > SQL Editor > New query, then click Run.
-- Safe to run more than once.

-- Profiles: one per member. Public display info only (no emails).
create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  display_name text not null check (char_length(display_name) between 1 and 40),
  suburb text not null,
  state text not null,
  postcode text not null,
  lat double precision not null,
  lng double precision not null,
  bio text default '' check (char_length(bio) <= 300),
  can_teach text[] not null default '{}',
  want_to_learn text[] not null default '{}',
  created_at timestamptz not null default now()
);

-- Sessions: a free session a member hosts in a public place.
create table if not exists public.sessions (
  id uuid primary key default gen_random_uuid(),
  host_id uuid not null references public.profiles(id) on delete cascade,
  title text not null check (char_length(title) between 3 and 80),
  skill text not null check (char_length(skill) between 2 and 40),
  level text not null default 'All levels' check (level in ('All levels','Beginner','Intermediate','Advanced')),
  description text not null default '' check (char_length(description) <= 1000),
  starts_at timestamptz not null,
  duration_mins int not null default 60 check (duration_mins between 15 and 300),
  meeting_point text not null check (char_length(meeting_point) between 3 and 120),
  suburb text not null,
  state text not null,
  postcode text not null,
  lat double precision not null,
  lng double precision not null,
  capacity int not null default 10 check (capacity between 1 and 100),
  cancelled boolean not null default false,
  created_at timestamptz not null default now()
);
-- Added 12 Dec 2026: hosts can mark a session as women only.
alter table public.sessions add column if not exists women_only boolean not null default false;
create index if not exists sessions_starts_at_idx on public.sessions (starts_at);

-- RSVPs: who is going to which session.
create table if not exists public.rsvps (
  session_id uuid not null references public.sessions(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (session_id, user_id)
);

-- Row level security: anyone can read, members only change their own rows.
alter table public.profiles enable row level security;
alter table public.sessions enable row level security;
alter table public.rsvps enable row level security;

drop policy if exists "profiles readable" on public.profiles;
create policy "profiles readable" on public.profiles for select using (true);
drop policy if exists "own profile insert" on public.profiles;
create policy "own profile insert" on public.profiles for insert to authenticated with check ((select auth.uid()) = id);
drop policy if exists "own profile update" on public.profiles;
create policy "own profile update" on public.profiles for update to authenticated using ((select auth.uid()) = id) with check ((select auth.uid()) = id);
drop policy if exists "own profile delete" on public.profiles;
create policy "own profile delete" on public.profiles for delete to authenticated using ((select auth.uid()) = id);

drop policy if exists "sessions readable" on public.sessions;
create policy "sessions readable" on public.sessions for select using (true);
drop policy if exists "host inserts" on public.sessions;
create policy "host inserts" on public.sessions for insert to authenticated with check ((select auth.uid()) = host_id and starts_at > now());
drop policy if exists "host updates" on public.sessions;
create policy "host updates" on public.sessions for update to authenticated using ((select auth.uid()) = host_id) with check ((select auth.uid()) = host_id);
drop policy if exists "host deletes" on public.sessions;
create policy "host deletes" on public.sessions for delete to authenticated using ((select auth.uid()) = host_id);

drop policy if exists "rsvps readable" on public.rsvps;
create policy "rsvps readable" on public.rsvps for select using (true);
drop policy if exists "own rsvp insert" on public.rsvps;
create policy "own rsvp insert" on public.rsvps for insert to authenticated with check ((select auth.uid()) = user_id);
drop policy if exists "own rsvp delete" on public.rsvps;
create policy "own rsvp delete" on public.rsvps for delete to authenticated using ((select auth.uid()) = user_id);

-- Stop RSVPs once a session is full, cancelled or already started.
create or replace function public.check_rsvp() returns trigger
language plpgsql security definer set search_path = public as $$
declare s record; taken int;
begin
  select capacity, cancelled, starts_at into s from public.sessions where id = new.session_id for update;
  if s is null then raise exception 'Session not found'; end if;
  if s.cancelled then raise exception 'This session was cancelled'; end if;
  if s.starts_at < now() then raise exception 'This session has already started'; end if;
  select count(*) into taken from public.rsvps where session_id = new.session_id;
  if taken >= s.capacity then raise exception 'Sorry, this session is full'; end if;
  return new;
end $$;
drop trigger if exists rsvp_capacity on public.rsvps;
create trigger rsvp_capacity before insert on public.rsvps for each row execute function public.check_rsvp();

-- Table access for the website's public key (RLS above still applies).
grant usage on schema public to anon, authenticated;
grant select on public.profiles, public.sessions, public.rsvps to anon, authenticated;
grant insert, update, delete on public.profiles, public.sessions, public.rsvps to authenticated;
