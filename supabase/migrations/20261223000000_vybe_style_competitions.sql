create table if not exists public.vybe_style_competitions (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  theme text not null,
  description text not null default '',
  starts_at timestamptz not null,
  submissions_close_at timestamptz not null,
  voting_close_at timestamptz not null,
  status text not null default 'published' check (status in ('draft', 'published', 'closed')),
  created_at timestamptz not null default now(),
  check (starts_at < submissions_close_at and submissions_close_at < voting_close_at)
);

create table if not exists public.vybe_style_entries (
  id uuid primary key default gen_random_uuid(),
  competition_id uuid not null references public.vybe_style_competitions(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  appearance jsonb not null,
  submitted_at timestamptz not null default now(),
  unique (competition_id, user_id)
);

create table if not exists public.vybe_style_votes (
  id uuid primary key default gen_random_uuid(),
  entry_id uuid not null references public.vybe_style_entries(id) on delete cascade,
  voter_id uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  unique (entry_id, voter_id)
);

create index if not exists vybe_style_entries_competition_idx
  on public.vybe_style_entries (competition_id, submitted_at);
create index if not exists vybe_style_votes_entry_idx
  on public.vybe_style_votes (entry_id);

alter table public.vybe_style_competitions enable row level security;
alter table public.vybe_style_entries enable row level security;
alter table public.vybe_style_votes enable row level security;

drop policy if exists "Published style competitions are visible" on public.vybe_style_competitions;
create policy "Published style competitions are visible"
  on public.vybe_style_competitions for select to authenticated
  using (status in ('published', 'closed'));

drop policy if exists "Users can read style competition entries" on public.vybe_style_entries;
create policy "Users can read style competition entries"
  on public.vybe_style_entries for select to authenticated
  using (
    user_id = auth.uid()
    or exists (
      select 1 from public.vybe_style_competitions c
      where c.id = competition_id and c.status in ('published', 'closed')
    )
  );

grant select on public.vybe_style_competitions, public.vybe_style_entries to authenticated;
revoke select on public.vybe_style_votes from anon, authenticated;
revoke insert, update, delete on public.vybe_style_competitions from anon, authenticated;
revoke insert, update, delete on public.vybe_style_entries from anon, authenticated;
revoke insert, update, delete on public.vybe_style_votes from anon, authenticated;

create or replace function public.vybe_style_submit_entry(p_competition_id uuid, p_appearance jsonb)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  current_user_id uuid := auth.uid();
  new_entry_id uuid;
begin
  if current_user_id is null then raise exception 'Sign in required'; end if;
  if jsonb_typeof(p_appearance) <> 'object' then raise exception 'Invalid avatar look'; end if;
  if not exists (
    select 1 from public.vybe_style_competitions c
    where c.id = p_competition_id and c.status = 'published'
      and now() >= c.starts_at and now() < c.submissions_close_at
  ) then raise exception 'Submissions are not open for this competition'; end if;
  insert into public.vybe_style_entries (competition_id, user_id, appearance)
    values (p_competition_id, current_user_id, p_appearance)
    returning id into new_entry_id;
  return new_entry_id;
exception when unique_violation then
  raise exception 'You already submitted an entry for this competition';
end;
$$;

create or replace function public.vybe_style_vote(p_entry_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  current_user_id uuid := auth.uid();
  entry_owner uuid;
  competition_status text;
  submissions_close timestamptz;
  voting_close timestamptz;
begin
  if current_user_id is null then raise exception 'Sign in required'; end if;
  select e.user_id, c.status, c.submissions_close_at, c.voting_close_at
    into entry_owner, competition_status, submissions_close, voting_close
    from public.vybe_style_entries e
    join public.vybe_style_competitions c on c.id = e.competition_id
   where e.id = p_entry_id;
  if entry_owner is null then raise exception 'Entry not found'; end if;
  if entry_owner = current_user_id then raise exception 'You cannot vote for your own entry'; end if;
  if competition_status <> 'published'
     or now() < submissions_close
     or now() >= voting_close then
    raise exception 'Voting is not open for this competition';
  end if;
  insert into public.vybe_style_votes (entry_id, voter_id) values (p_entry_id, current_user_id);
exception when unique_violation then
  raise exception 'You have already voted for this entry';
end;
$$;

create or replace function public.vybe_style_vote_summary(p_entry_ids uuid[])
returns table(entry_id uuid, vote_count bigint, viewer_voted boolean)
language sql stable security definer set search_path = public as $$
  select e.id, count(v.id), coalesce(bool_or(v.voter_id = auth.uid()), false)
  from public.vybe_style_entries e
  join public.vybe_style_competitions c on c.id = e.competition_id
  left join public.vybe_style_votes v on v.entry_id = e.id
  where e.id = any(p_entry_ids) and c.status in ('published', 'closed')
  group by e.id;
$$;

revoke all on function public.vybe_style_submit_entry(uuid, jsonb) from public, anon;
revoke all on function public.vybe_style_vote(uuid) from public, anon;
grant execute on function public.vybe_style_submit_entry(uuid, jsonb) to authenticated;
grant execute on function public.vybe_style_vote(uuid) to authenticated;
revoke all on function public.vybe_style_vote_summary(uuid[]) from public, anon;
grant execute on function public.vybe_style_vote_summary(uuid[]) to authenticated;

insert into public.vybe_style_competitions
  (title, theme, description, starts_at, submissions_close_at, voting_close_at, status)
select 'Daily Style Challenge', 'African Elegance',
       'Celebrate your personal take on African elegance. Style your avatar and submit one look.',
       now() - interval '1 day', now() + interval '6 days', now() + interval '8 days', 'published'
where not exists (select 1 from public.vybe_style_competitions where title = 'Daily Style Challenge');
