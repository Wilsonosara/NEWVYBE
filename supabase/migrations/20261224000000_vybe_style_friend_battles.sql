create table if not exists public.vybe_style_challenges (
  id uuid primary key default gen_random_uuid(),
  challenger_id uuid not null references auth.users(id) on delete cascade,
  challenged_id uuid not null references auth.users(id) on delete cascade,
  theme text not null,
  status text not null default 'pending' check (status in ('pending', 'active', 'voting', 'complete', 'declined', 'cancelled')),
  voting_closes_at timestamptz not null default (now() + interval '7 days'),
  created_at timestamptz not null default now(),
  accepted_at timestamptz,
  check (challenger_id <> challenged_id)
);

create unique index if not exists vybe_style_one_pending_battle_idx
  on public.vybe_style_challenges (
    least(challenger_id, challenged_id), greatest(challenger_id, challenged_id)
  )
  where status in ('pending', 'active', 'voting');

create table if not exists public.vybe_style_challenge_entries (
  id uuid primary key default gen_random_uuid(),
  challenge_id uuid not null references public.vybe_style_challenges(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  appearance jsonb not null,
  submitted_at timestamptz not null default now(),
  unique (challenge_id, user_id)
);

create table if not exists public.vybe_style_challenge_votes (
  id uuid primary key default gen_random_uuid(),
  entry_id uuid not null references public.vybe_style_challenge_entries(id) on delete cascade,
  voter_id uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  unique (entry_id, voter_id)
);

alter table public.vybe_style_challenges enable row level security;
alter table public.vybe_style_challenge_entries enable row level security;
alter table public.vybe_style_challenge_votes enable row level security;

drop policy if exists "Challenge participants can view battles" on public.vybe_style_challenges;
create policy "Challenge participants can view battles"
  on public.vybe_style_challenges for select to authenticated
  using (auth.uid() in (challenger_id, challenged_id) or (status = 'voting' and now() < voting_closes_at));
drop policy if exists "Challenge participants can view battle looks" on public.vybe_style_challenge_entries;
create policy "Challenge participants can view battle looks"
  on public.vybe_style_challenge_entries for select to authenticated using (
    exists (
      select 1 from public.vybe_style_challenges c
      where c.id = challenge_id
        and (auth.uid() in (c.challenger_id, c.challenged_id)
             or (c.status = 'voting' and now() < c.voting_closes_at))
    )
  );
revoke select on public.vybe_style_challenge_votes from anon, authenticated;

grant select on public.vybe_style_challenges, public.vybe_style_challenge_entries to authenticated;
revoke insert, update, delete on public.vybe_style_challenges from anon, authenticated;
revoke insert, update, delete on public.vybe_style_challenge_entries from anon, authenticated;
revoke insert, update, delete on public.vybe_style_challenge_votes from anon, authenticated;

create or replace function public.vybe_style_create_challenge(p_friend_id uuid, p_theme text)
returns uuid language plpgsql security definer set search_path = public as $$
declare current_user_id uuid := auth.uid(); new_id uuid;
begin
  if current_user_id is null then raise exception 'Sign in required'; end if;
  if p_friend_id = current_user_id then raise exception 'Choose another user'; end if;
  if not exists (select 1 from public.follows where follower_id = current_user_id and following_id = p_friend_id)
     or not exists (select 1 from public.follows where follower_id = p_friend_id and following_id = current_user_id) then
    raise exception 'Fashion battles require a mutual follow';
  end if;
  insert into public.vybe_style_challenges (challenger_id, challenged_id, theme)
  values (current_user_id, p_friend_id, trim(p_theme)) returning id into new_id;
  insert into public.notifications (user_id, actor_id, type, message)
  values (p_friend_id, current_user_id, 'fashion_challenge', 'challenged you to a fashion battle');
  return new_id;
exception when unique_violation then raise exception 'A battle between you is already active';
end; $$;

create or replace function public.vybe_style_respond_challenge(p_challenge_id uuid, p_accept boolean)
returns void language plpgsql security definer set search_path = public as $$
declare current_user_id uuid := auth.uid(); battle public.vybe_style_challenges%rowtype;
begin
  if current_user_id is null then raise exception 'Sign in required'; end if;
  select * into battle from public.vybe_style_challenges where id = p_challenge_id for update;
  if battle.id is null or battle.challenged_id <> current_user_id or battle.status <> 'pending' then raise exception 'Challenge is not available'; end if;
  if not exists (select 1 from public.follows where follower_id = battle.challenger_id and following_id = battle.challenged_id)
     or not exists (select 1 from public.follows where follower_id = battle.challenged_id and following_id = battle.challenger_id) then
    update public.vybe_style_challenges set status = 'cancelled' where id = p_challenge_id;
    raise exception 'Mutual follow is no longer active';
  end if;
  update public.vybe_style_challenges
     set status = case when p_accept then 'active' else 'declined' end,
         accepted_at = case when p_accept then now() else null end
   where id = p_challenge_id;
  insert into public.notifications (user_id, actor_id, type, message)
  values (battle.challenger_id, current_user_id,
          case when p_accept then 'fashion_challenge_accepted' else 'fashion_challenge_declined' end,
          case when p_accept then 'accepted your fashion battle' else 'declined your fashion battle' end);
end; $$;

create or replace function public.vybe_style_submit_challenge_look(p_challenge_id uuid, p_appearance jsonb)
returns uuid language plpgsql security definer set search_path = public as $$
declare current_user_id uuid := auth.uid(); battle public.vybe_style_challenges%rowtype; new_id uuid;
begin
  if current_user_id is null then raise exception 'Sign in required'; end if;
  select * into battle from public.vybe_style_challenges where id = p_challenge_id for update;
  if battle.id is null or battle.status <> 'active' or current_user_id not in (battle.challenger_id, battle.challenged_id) then raise exception 'Battle is not accepting looks'; end if;
  if not exists (select 1 from public.follows where follower_id = battle.challenger_id and following_id = battle.challenged_id)
     or not exists (select 1 from public.follows where follower_id = battle.challenged_id and following_id = battle.challenger_id) then
    update public.vybe_style_challenges set status = 'cancelled' where id = p_challenge_id;
    raise exception 'Mutual follow is no longer active';
  end if;
  insert into public.vybe_style_challenge_entries (challenge_id, user_id, appearance)
  values (p_challenge_id, current_user_id, p_appearance) returning id into new_id;
  if (select count(*) from public.vybe_style_challenge_entries where challenge_id = p_challenge_id) = 2 then
    update public.vybe_style_challenges set status = 'voting' where id = p_challenge_id;
  end if;
  return new_id;
exception when unique_violation then raise exception 'You already submitted a look';
end; $$;

create or replace function public.vybe_style_vote_challenge(p_entry_id uuid)
returns void language plpgsql security definer set search_path = public as $$
declare current_user_id uuid := auth.uid(); battle_id uuid; entry_owner uuid; battle public.vybe_style_challenges%rowtype;
begin
  if current_user_id is null then raise exception 'Sign in required'; end if;
  select e.challenge_id, e.user_id into battle_id, entry_owner from public.vybe_style_challenge_entries e where e.id = p_entry_id;
  select * into battle from public.vybe_style_challenges where id = battle_id;
  if battle.id is null or battle.status <> 'voting' or now() >= battle.voting_closes_at then raise exception 'Battle voting is closed'; end if;
  if current_user_id in (battle.challenger_id, battle.challenged_id) or current_user_id = entry_owner then raise exception 'Battle participants cannot vote'; end if;
  insert into public.vybe_style_challenge_votes (entry_id, voter_id) values (p_entry_id, current_user_id);
exception when unique_violation then raise exception 'You already voted for this look';
end; $$;

create or replace function public.vybe_style_challenge_vote_summary(p_entry_ids uuid[])
returns table(entry_id uuid, vote_count bigint, viewer_voted boolean)
language sql stable security definer set search_path = public as $$
  select e.id, count(v.id), coalesce(bool_or(v.voter_id = auth.uid()), false)
  from public.vybe_style_challenge_entries e
  join public.vybe_style_challenges c on c.id = e.challenge_id
  left join public.vybe_style_challenge_votes v on v.entry_id = e.id
  where e.id = any(p_entry_ids)
    and (auth.uid() in (c.challenger_id, c.challenged_id)
         or (c.status = 'voting' and now() < c.voting_closes_at))
  group by e.id;
$$;

revoke all on function public.vybe_style_create_challenge(uuid, text) from public, anon;
revoke all on function public.vybe_style_respond_challenge(uuid, boolean) from public, anon;
revoke all on function public.vybe_style_submit_challenge_look(uuid, jsonb) from public, anon;
revoke all on function public.vybe_style_vote_challenge(uuid) from public, anon;
grant execute on function public.vybe_style_create_challenge(uuid, text) to authenticated;
grant execute on function public.vybe_style_respond_challenge(uuid, boolean) to authenticated;
grant execute on function public.vybe_style_submit_challenge_look(uuid, jsonb) to authenticated;
grant execute on function public.vybe_style_vote_challenge(uuid) to authenticated;
revoke all on function public.vybe_style_challenge_vote_summary(uuid[]) from public, anon;
grant execute on function public.vybe_style_challenge_vote_summary(uuid[]) to authenticated;
