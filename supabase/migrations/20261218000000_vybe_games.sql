create table if not exists public.vybe_game_sessions (
  id uuid primary key default gen_random_uuid(),
  game_key text not null check (game_key in ('ttt','connect','rps','word','checkers')),
  player_one uuid not null references auth.users(id) on delete cascade,
  player_two uuid references auth.users(id) on delete cascade,
  status text not null default 'pending' check (status in ('pending','active','completed','declined','resigned')),
  state jsonb not null default '{}'::jsonb,
  current_turn uuid,
  winner uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  completed_at timestamptz,
  check (player_two is null or player_two <> player_one),
  check (current_turn is null or current_turn in (player_one, player_two))
);

create index if not exists vybe_game_sessions_player_one_idx on public.vybe_game_sessions(player_one, updated_at desc);
create index if not exists vybe_game_sessions_player_two_idx on public.vybe_game_sessions(player_two, updated_at desc);
alter table public.vybe_game_sessions enable row level security;

drop policy if exists "Game players can read sessions" on public.vybe_game_sessions;
create policy "Game players can read sessions" on public.vybe_game_sessions for select to authenticated
  using (auth.uid() in (player_one, player_two));
revoke insert, update, delete on public.vybe_game_sessions from authenticated;
grant select on public.vybe_game_sessions to authenticated;

create or replace function public.vybe_mutual_game_follower(p_peer uuid)
returns boolean language sql stable security definer set search_path = public, auth
as $$
  select p_peer is not null and p_peer <> auth.uid()
    and exists (select 1 from public.follows f where f.follower_id = auth.uid() and f.following_id = p_peer)
    and exists (select 1 from public.follows f where f.follower_id = p_peer and f.following_id = auth.uid());
$$;

create or replace function public.vybe_create_game_invite(p_game text, p_peer uuid)
returns uuid language plpgsql security definer set search_path = public, auth
as $$
declare v_id uuid;
begin
  if auth.uid() is null then raise exception 'Authentication required'; end if;
  if p_game not in ('ttt','connect','rps','word','checkers') then raise exception 'Unsupported game'; end if;
  if not public.vybe_mutual_game_follower(p_peer) then raise exception 'Mutual follows required'; end if;
  if not exists (select 1 from public.profiles where id = p_peer) then raise exception 'Player is not eligible'; end if;
  insert into public.vybe_game_sessions(game_key, player_one, player_two)
  values (p_game, auth.uid(), p_peer) returning id into v_id;
  return v_id;
end;
$$;

create or replace function public.vybe_respond_game_invite(p_session uuid, p_accept boolean)
returns void language plpgsql security definer set search_path = public, auth
as $$
declare v public.vybe_game_sessions%rowtype;
begin
  select * into v from public.vybe_game_sessions where id = p_session for update;
  if not found or v.player_two <> auth.uid() or v.status <> 'pending' then raise exception 'Invitation unavailable'; end if;
  if p_accept and not public.vybe_mutual_game_follower(v.player_one) then raise exception 'Mutual follows required'; end if;
  update public.vybe_game_sessions set status = case when p_accept then 'active' else 'declined' end,
    current_turn = case when p_accept then player_one else null end,
    state = case when p_accept then jsonb_build_object('board', case game_key when 'ttt' then to_jsonb(array_fill(''::text, array[9])) when 'connect' then to_jsonb(array_fill(''::text, array[42])) when 'checkers' then to_jsonb(array_fill(0, array[64])) else '{}'::jsonb end) else state end,
    updated_at = now()
  where id = p_session;
end;
$$;

create or replace function public.vybe_submit_game_move(p_session uuid, p_state jsonb, p_winner uuid default null)
returns void language plpgsql security definer set search_path = public, auth
as $$
declare v public.vybe_game_sessions%rowtype;
begin
  select * into v from public.vybe_game_sessions where id = p_session for update;
  if not found or auth.uid() not in (v.player_one, v.player_two) or v.status <> 'active' then raise exception 'Game unavailable'; end if;
  if not public.vybe_mutual_game_follower(case when auth.uid() = v.player_one then v.player_two else v.player_one end) then raise exception 'Mutual follows required'; end if;
  if v.current_turn <> auth.uid() then raise exception 'Not your turn'; end if;
  if jsonb_typeof(p_state) <> 'object' or octet_length(p_state::text) > 12000 then raise exception 'Invalid game state'; end if;
  if p_winner is not null and p_winner not in (v.player_one, v.player_two) then raise exception 'Invalid result'; end if;
  update public.vybe_game_sessions set state = p_state,
    status = case when p_winner is not null then 'completed' else status end,
    winner = p_winner,
    current_turn = case when p_winner is not null then null else case when auth.uid() = player_one then player_two else player_one end end,
    completed_at = case when p_winner is not null then now() else null end,
    updated_at = now()
  where id = p_session;
end;
$$;

revoke all on function public.vybe_mutual_game_follower(uuid) from public;
revoke all on function public.vybe_create_game_invite(text, uuid) from public;
revoke all on function public.vybe_respond_game_invite(uuid, boolean) from public;
revoke all on function public.vybe_submit_game_move(uuid, jsonb, uuid) from public;
grant execute on function public.vybe_mutual_game_follower(uuid) to authenticated;
grant execute on function public.vybe_create_game_invite(text, uuid) to authenticated;
grant execute on function public.vybe_respond_game_invite(uuid, boolean) to authenticated;
grant execute on function public.vybe_submit_game_move(uuid, jsonb, uuid) to authenticated;

do $$ begin
  alter publication supabase_realtime add table public.vybe_game_sessions;
exception when duplicate_object then null;
end $$;
