create table if not exists public.vybe_style_achievements (
  id text primary key,
  name text not null,
  description text not null,
  icon text not null default '✦'
);

create table if not exists public.vybe_style_user_achievements (
  user_id uuid not null references auth.users(id) on delete cascade,
  achievement_id text not null references public.vybe_style_achievements(id) on delete cascade,
  earned_at timestamptz not null default now(),
  primary key (user_id, achievement_id)
);

create table if not exists public.vybe_style_point_transactions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  amount integer not null check (amount > 0),
  reason text not null,
  source_id uuid not null,
  created_at timestamptz not null default now(),
  unique (user_id, reason, source_id)
);

create index if not exists vybe_style_points_user_date_idx
  on public.vybe_style_point_transactions (user_id, created_at desc);

insert into public.vybe_style_achievements (id, name, description, icon) values
  ('first-avatar', 'First Look', 'Saved your first VYBE STYLE avatar.', '✦'),
  ('first-outfit', 'Look Keeper', 'Saved your first complete look.', '◈'),
  ('first-competition', 'Runway Debut', 'Entered your first fashion competition.', '✧'),
  ('first-battle', 'Battle Ready', 'Submitted your first fashion battle look.', '⚡'),
  ('community-favourite', 'Community Favourite', 'Received ten verified votes on one look.', '★')
on conflict (id) do nothing;

alter table public.vybe_style_achievements enable row level security;
alter table public.vybe_style_user_achievements enable row level security;
alter table public.vybe_style_point_transactions enable row level security;

drop policy if exists "Style achievements are public to signed in users" on public.vybe_style_achievements;
create policy "Style achievements are public to signed in users"
  on public.vybe_style_achievements for select to authenticated using (true);
drop policy if exists "Users can view their own style achievements" on public.vybe_style_user_achievements;
create policy "Users can view their own style achievements"
  on public.vybe_style_user_achievements for select to authenticated using (user_id = auth.uid());
drop policy if exists "Users can view their own style point history" on public.vybe_style_point_transactions;
create policy "Users can view their own style point history"
  on public.vybe_style_point_transactions for select to authenticated using (user_id = auth.uid());
grant select on public.vybe_style_achievements, public.vybe_style_user_achievements, public.vybe_style_point_transactions to authenticated;
revoke insert, update, delete on public.vybe_style_achievements, public.vybe_style_user_achievements, public.vybe_style_point_transactions from anon, authenticated;

create or replace function public.vybe_style_award(p_user_id uuid, p_amount integer, p_reason text, p_source_id uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  insert into public.vybe_style_point_transactions (user_id, amount, reason, source_id)
  values (p_user_id, p_amount, p_reason, p_source_id)
  on conflict (user_id, reason, source_id) do nothing;
end; $$;
revoke all on function public.vybe_style_award(uuid, integer, text, uuid) from public, anon, authenticated;

create or replace function public.vybe_style_claim_competition_reward(p_competition_id uuid)
returns integer language plpgsql security definer set search_path = public as $$
declare current_user_id uuid := auth.uid(); placement integer; reward integer; own_entry_id uuid;
begin
  if current_user_id is null then raise exception 'Sign in required'; end if;
  if not exists (select 1 from public.vybe_style_competitions where id = p_competition_id and now() >= voting_close_at) then
    raise exception 'Competition results are not final';
  end if;
  select id into own_entry_id from public.vybe_style_entries where competition_id = p_competition_id and user_id = current_user_id;
  if own_entry_id is null then return 0; end if;
  select 1 + count(*)::integer into placement
    from (
      select e.id, count(v.id) as votes, e.submitted_at
      from public.vybe_style_entries e
      left join public.vybe_style_votes v on v.entry_id = e.id
      where e.competition_id = p_competition_id group by e.id
    ) totals
    where totals.votes > (select count(*) from public.vybe_style_votes where entry_id = own_entry_id)
       or (totals.votes = (select count(*) from public.vybe_style_votes where entry_id = own_entry_id)
           and totals.submitted_at < (select submitted_at from public.vybe_style_entries where id = own_entry_id));
  reward := case placement when 1 then 100 when 2 then 50 when 3 then 25 else 0 end;
  if reward > 0 then
    insert into public.vybe_style_point_transactions (user_id, amount, reason, source_id)
    values (current_user_id, reward, 'competition_placement', p_competition_id)
    on conflict (user_id, reason, source_id) do nothing;
    if found then return reward; end if;
  end if;
  return 0;
end; $$;
revoke all on function public.vybe_style_claim_competition_reward(uuid) from public, anon;
grant execute on function public.vybe_style_claim_competition_reward(uuid) to authenticated;

create or replace function public.vybe_style_reward_avatar()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into public.vybe_style_user_achievements (user_id, achievement_id)
  values (new.user_id, 'first-avatar') on conflict do nothing;
  return new;
end; $$;

create or replace function public.vybe_style_reward_outfit()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into public.vybe_style_user_achievements (user_id, achievement_id)
  values (new.user_id, 'first-outfit') on conflict do nothing;
  return new;
end; $$;

create or replace function public.vybe_style_reward_entry()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  perform public.vybe_style_award(new.user_id, 10, 'competition_entry', new.id);
  insert into public.vybe_style_user_achievements (user_id, achievement_id)
  values (new.user_id, 'first-competition') on conflict do nothing;
  return new;
end; $$;

create or replace function public.vybe_style_reward_challenge_entry()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  perform public.vybe_style_award(new.user_id, 8, 'battle_entry', new.id);
  insert into public.vybe_style_user_achievements (user_id, achievement_id)
  values (new.user_id, 'first-battle') on conflict do nothing;
  return new;
end; $$;

create or replace function public.vybe_style_reward_vote()
returns trigger language plpgsql security definer set search_path = public as $$
declare entry_owner uuid; vote_count integer;
begin
  select user_id into entry_owner from public.vybe_style_entries where id = new.entry_id;
  perform public.vybe_style_award(entry_owner, 1, 'verified_vote', new.id);
  select count(*) into vote_count from public.vybe_style_votes where entry_id = new.entry_id;
  if vote_count >= 10 then
    insert into public.vybe_style_user_achievements (user_id, achievement_id)
    values (entry_owner, 'community-favourite') on conflict do nothing;
  end if;
  return new;
end; $$;

create or replace function public.vybe_style_reward_battle_vote()
returns trigger language plpgsql security definer set search_path = public as $$
declare entry_owner uuid; vote_count integer;
begin
  select user_id into entry_owner from public.vybe_style_challenge_entries where id = new.entry_id;
  perform public.vybe_style_award(entry_owner, 1, 'verified_battle_vote', new.id);
  select count(*) into vote_count from public.vybe_style_challenge_votes where entry_id = new.entry_id;
  if vote_count >= 10 then
    insert into public.vybe_style_user_achievements (user_id, achievement_id)
    values (entry_owner, 'community-favourite') on conflict do nothing;
  end if;
  return new;
end; $$;

drop trigger if exists vybe_style_avatar_achievement on public.vybe_style_avatars;
create trigger vybe_style_avatar_achievement after insert on public.vybe_style_avatars for each row execute function public.vybe_style_reward_avatar();
drop trigger if exists vybe_style_outfit_achievement on public.vybe_style_outfits;
create trigger vybe_style_outfit_achievement after insert on public.vybe_style_outfits for each row execute function public.vybe_style_reward_outfit();
drop trigger if exists vybe_style_competition_points on public.vybe_style_entries;
create trigger vybe_style_competition_points after insert on public.vybe_style_entries for each row execute function public.vybe_style_reward_entry();
drop trigger if exists vybe_style_battle_points on public.vybe_style_challenge_entries;
create trigger vybe_style_battle_points after insert on public.vybe_style_challenge_entries for each row execute function public.vybe_style_reward_challenge_entry();
drop trigger if exists vybe_style_verified_vote_points on public.vybe_style_votes;
create trigger vybe_style_verified_vote_points after insert on public.vybe_style_votes for each row execute function public.vybe_style_reward_vote();
drop trigger if exists vybe_style_verified_battle_vote_points on public.vybe_style_challenge_votes;
create trigger vybe_style_verified_battle_vote_points after insert on public.vybe_style_challenge_votes for each row execute function public.vybe_style_reward_battle_vote();
