-- VYBE MOMENTS. This migration only adds new tables and a private storage bucket.
create table if not exists public.moments (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  memory_date date not null default current_date,
  timezone text not null default 'UTC',
  caption text not null default '',
  location text,
  mood text,
  tags text[] not null default '{}' check (cardinality(tags) <= 20),
  category text not null default 'life' check (category in ('life','travel','family','friends','milestone','creative','other')),
  visibility text not null default 'private' check (visibility in ('private','followers','public')),
  profile_featured boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (char_length(caption) <= 5000),
  check (location is null or char_length(location) <= 200),
  check (not profile_featured or visibility = 'public')
);
create index if not exists moments_owner_timeline_idx on public.moments(user_id, memory_date desc, created_at desc);
create index if not exists moments_shared_timeline_idx on public.moments(visibility, memory_date desc, created_at desc) where visibility <> 'private';
create index if not exists moments_ontheday_idx on public.moments(user_id, extract(month from memory_date), extract(day from memory_date));

create or replace function public.vybe_moments_on_this_day(p_month integer, p_day integer, p_before date, p_limit integer default 20, p_offset integer default 0)
returns setof public.moments language sql stable security invoker set search_path = public as $$
  select m.* from public.moments m
   where m.user_id = auth.uid() and m.memory_date < p_before
     and extract(month from m.memory_date)::integer = p_month
     and extract(day from m.memory_date)::integer = p_day
   order by m.memory_date desc limit least(greatest(p_limit, 1), 50) offset greatest(p_offset, 0);
$$;
revoke all on function public.vybe_moments_on_this_day(integer,integer,date,integer,integer) from public, anon;
grant execute on function public.vybe_moments_on_this_day(integer,integer,date,integer,integer) to authenticated;

create table if not exists public.moment_media (
  id uuid primary key default gen_random_uuid(),
  moment_id uuid not null references public.moments(id) on delete cascade,
  owner_id uuid not null references auth.users(id) on delete cascade,
  storage_path text not null unique,
  media_type text not null check (media_type in ('image','video','audio')),
  mime_type text not null,
  byte_size bigint not null check (byte_size > 0 and byte_size <= 125829120),
  width integer,
  height integer,
  duration_seconds numeric(8,2),
  position integer not null default 0,
  created_at timestamptz not null default now()
);
create index if not exists moment_media_moment_idx on public.moment_media(moment_id, position);

create table if not exists public.moment_favourites (
  user_id uuid not null references auth.users(id) on delete cascade,
  moment_id uuid not null references public.moments(id) on delete cascade,
  collection_name text not null default 'Favourites' check (char_length(collection_name) between 1 and 60),
  created_at timestamptz not null default now(),
  primary key(user_id, moment_id)
);
create index if not exists moment_favourites_collection_idx on public.moment_favourites(user_id, collection_name, created_at desc);

create table if not exists public.daily_moods (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  mood_date date not null,
  timezone text not null default 'UTC',
  mood text not null check (mood in ('happy','excited','grateful','peaceful','motivated','tired','sad','confused','anxious','reflective')),
  note text not null default '' check (char_length(note) <= 1000),
  visibility text not null default 'private' check (visibility in ('private','followers')),
  updated_at timestamptz not null default now(),
  unique(user_id, mood_date)
);
create index if not exists daily_moods_owner_date_idx on public.daily_moods(user_id, mood_date desc);

create table if not exists public.memory_collections (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  title text not null check (char_length(trim(title)) between 1 and 100),
  description text not null default '' check (char_length(description) <= 1000),
  cover_media_id uuid references public.moment_media(id) on delete set null,
  privacy text not null default 'invited' check (privacy in ('private','invited')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists memory_collections_owner_idx on public.memory_collections(owner_id, updated_at desc);

create table if not exists public.memory_collection_members (
  collection_id uuid not null references public.memory_collections(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  role text not null default 'contributor' check (role in ('owner','contributor','viewer')),
  invited_by uuid references auth.users(id) on delete set null,
  joined_at timestamptz not null default now(),
  primary key(collection_id, user_id)
);
create index if not exists memory_collection_members_user_idx on public.memory_collection_members(user_id, collection_id);

create table if not exists public.memory_collection_items (
  collection_id uuid not null references public.memory_collections(id) on delete cascade,
  moment_id uuid not null references public.moments(id) on delete cascade,
  added_by uuid not null references auth.users(id) on delete cascade,
  added_at timestamptz not null default now(),
  primary key(collection_id, moment_id)
);
create index if not exists memory_collection_items_moment_idx on public.memory_collection_items(moment_id);

create table if not exists public.moment_reactions (
  moment_id uuid not null references public.moments(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  reaction text not null default '❤️' check (reaction in ('❤️','✨','👏','🥹','😂')),
  created_at timestamptz not null default now(),
  primary key(moment_id, user_id)
);
create table if not exists public.moment_comments (
  id uuid primary key default gen_random_uuid(),
  moment_id uuid not null references public.moments(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  body text not null check (char_length(trim(body)) between 1 and 1000),
  created_at timestamptz not null default now()
);
create index if not exists moment_comments_moment_idx on public.moment_comments(moment_id, created_at);

create or replace function public.vybe_can_view_moment(p_moment_id uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.moments m where m.id = p_moment_id and (
      m.user_id = auth.uid()
      or m.visibility = 'public'
      or (m.visibility = 'followers' and exists (
        select 1 from public.follows f where f.follower_id = auth.uid() and f.following_id = m.user_id
      ))
      or exists (
        select 1 from public.memory_collection_items ci
        join public.memory_collection_members cm on cm.collection_id = ci.collection_id
        where ci.moment_id = m.id and cm.user_id = auth.uid()
      )
    )
  );
$$;
revoke all on function public.vybe_can_view_moment(uuid) from public, anon;
grant execute on function public.vybe_can_view_moment(uuid) to authenticated;
create or replace function public.vybe_is_collection_member(p_collection_id uuid, p_user_id uuid default auth.uid())
returns boolean language sql stable security definer set search_path = public as $$
  select p_user_id = auth.uid() and exists(select 1 from public.memory_collection_members where collection_id = p_collection_id and user_id = auth.uid());
$$;
create or replace function public.vybe_is_collection_owner(p_collection_id uuid, p_user_id uuid default auth.uid())
returns boolean language sql stable security definer set search_path = public as $$
  select p_user_id = auth.uid() and exists(select 1 from public.memory_collections where id = p_collection_id and owner_id = auth.uid());
$$;
revoke all on function public.vybe_is_collection_member(uuid,uuid), public.vybe_is_collection_owner(uuid,uuid) from public, anon;
grant execute on function public.vybe_is_collection_member(uuid,uuid), public.vybe_is_collection_owner(uuid,uuid) to authenticated;

alter table public.moments enable row level security;
alter table public.moment_media enable row level security;
alter table public.moment_favourites enable row level security;
alter table public.daily_moods enable row level security;
alter table public.memory_collections enable row level security;
alter table public.memory_collection_members enable row level security;
alter table public.memory_collection_items enable row level security;
alter table public.moment_reactions enable row level security;
alter table public.moment_comments enable row level security;

drop policy if exists "Moment owners and permitted viewers can read moments" on public.moments;
create policy "Moment owners and permitted viewers can read moments" on public.moments for select to authenticated using (public.vybe_can_view_moment(id));
drop policy if exists "Users create moments for themselves" on public.moments;
create policy "Users create moments for themselves" on public.moments for insert to authenticated with check (user_id = auth.uid());
drop policy if exists "Users update their own moments" on public.moments;
create policy "Users update their own moments" on public.moments for update to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
drop policy if exists "Users delete their own moments" on public.moments;
create policy "Users delete their own moments" on public.moments for delete to authenticated using (user_id = auth.uid());

drop policy if exists "Permitted viewers can read moment media" on public.moment_media;
create policy "Permitted viewers can read moment media" on public.moment_media for select to authenticated using (public.vybe_can_view_moment(moment_id));
drop policy if exists "Owners attach their own moment media" on public.moment_media;
create policy "Owners attach their own moment media" on public.moment_media for insert to authenticated with check (owner_id = auth.uid() and exists(select 1 from public.moments m where m.id = moment_id and m.user_id = auth.uid()));
drop policy if exists "Owners remove their moment media" on public.moment_media;
create policy "Owners remove their moment media" on public.moment_media for delete to authenticated using (owner_id = auth.uid());

drop policy if exists "Users manage own moment favourites" on public.moment_favourites;
create policy "Users manage own moment favourites" on public.moment_favourites for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid() and public.vybe_can_view_moment(moment_id));

drop policy if exists "Users manage own daily moods" on public.daily_moods;
create policy "Users manage own daily moods" on public.daily_moods for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
drop policy if exists "Followers read shared daily moods" on public.daily_moods;
create policy "Followers read shared daily moods" on public.daily_moods for select to authenticated using (visibility = 'followers' and exists(select 1 from public.follows f where f.follower_id = auth.uid() and f.following_id = user_id));

drop policy if exists "Collection members can read collections" on public.memory_collections;
create policy "Collection members can read collections" on public.memory_collections for select to authenticated using (owner_id = auth.uid() or public.vybe_is_collection_member(id));
drop policy if exists "Users create their own collections" on public.memory_collections;
create policy "Users create their own collections" on public.memory_collections for insert to authenticated with check (owner_id = auth.uid());
drop policy if exists "Owners update collections" on public.memory_collections;
create policy "Owners update collections" on public.memory_collections for update to authenticated using (owner_id = auth.uid()) with check (owner_id = auth.uid());
drop policy if exists "Owners delete collections" on public.memory_collections;
create policy "Owners delete collections" on public.memory_collections for delete to authenticated using (owner_id = auth.uid());

drop policy if exists "Members read collection memberships" on public.memory_collection_members;
create policy "Members read collection memberships" on public.memory_collection_members for select to authenticated using (user_id = auth.uid() or public.vybe_is_collection_owner(collection_id));
drop policy if exists "Collection owners invite members" on public.memory_collection_members;
create policy "Collection owners invite members" on public.memory_collection_members for insert to authenticated with check (public.vybe_is_collection_owner(collection_id) and role <> 'owner');
drop policy if exists "Owners or members leave collections" on public.memory_collection_members;
create policy "Owners or members leave collections" on public.memory_collection_members for delete to authenticated using (user_id = auth.uid() or public.vybe_is_collection_owner(collection_id));

drop policy if exists "Collection members read items" on public.memory_collection_items;
create policy "Collection members read items" on public.memory_collection_items for select to authenticated using (public.vybe_is_collection_member(collection_id));
drop policy if exists "Contributors add their own moments" on public.memory_collection_items;
create policy "Contributors add their own moments" on public.memory_collection_items for insert to authenticated with check (added_by = auth.uid() and (public.vybe_is_collection_owner(collection_id) or exists(select 1 from public.memory_collection_members cm where cm.collection_id = collection_id and cm.user_id = auth.uid() and cm.role = 'contributor')) and exists(select 1 from public.moments m where m.id = moment_id and m.user_id = auth.uid()));
drop policy if exists "Contributors or owners remove collection items" on public.memory_collection_items;
create policy "Contributors or owners remove collection items" on public.memory_collection_items for delete to authenticated using (added_by = auth.uid() or public.vybe_is_collection_owner(collection_id));

drop policy if exists "Permitted viewers read moment reactions" on public.moment_reactions;
create policy "Permitted viewers read moment reactions" on public.moment_reactions for select to authenticated using (public.vybe_can_view_moment(moment_id));
drop policy if exists "Users react to visible moments" on public.moment_reactions;
create policy "Users react to visible moments" on public.moment_reactions for insert to authenticated with check (user_id = auth.uid() and public.vybe_can_view_moment(moment_id));
drop policy if exists "Users remove their reactions" on public.moment_reactions;
create policy "Users remove their reactions" on public.moment_reactions for delete to authenticated using (user_id = auth.uid());
drop policy if exists "Permitted viewers read moment comments" on public.moment_comments;
create policy "Permitted viewers read moment comments" on public.moment_comments for select to authenticated using (public.vybe_can_view_moment(moment_id));
drop policy if exists "Users comment on visible moments" on public.moment_comments;
create policy "Users comment on visible moments" on public.moment_comments for insert to authenticated with check (user_id = auth.uid() and public.vybe_can_view_moment(moment_id));
drop policy if exists "Users remove their comments" on public.moment_comments;
create policy "Users remove their comments" on public.moment_comments for delete to authenticated using (user_id = auth.uid());

grant select, insert, update, delete on public.moments to authenticated;
grant select, insert, delete on public.moment_media to authenticated;
grant select, insert, update, delete on public.moment_favourites, public.daily_moods to authenticated;
grant select, insert, update, delete on public.memory_collections, public.memory_collection_members, public.memory_collection_items to authenticated;
grant select, insert, delete on public.moment_reactions, public.moment_comments to authenticated;

insert into storage.buckets(id, name, public, file_size_limit, allowed_mime_types)
values ('vybe-moments', 'vybe-moments', false, 125829120, array['image/jpeg','image/png','image/webp','image/heic','video/mp4','video/quicktime','audio/mp4','audio/mpeg','audio/webm','audio/aac','audio/x-m4a'])
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;
drop policy if exists "Owners upload VYBE moment media" on storage.objects;
create policy "Owners upload VYBE moment media" on storage.objects for insert to authenticated with check (bucket_id = 'vybe-moments' and (storage.foldername(name))[1] = auth.uid()::text);
drop policy if exists "Permitted users read VYBE moment media" on storage.objects;
create policy "Permitted users read VYBE moment media" on storage.objects for select to authenticated using (bucket_id = 'vybe-moments' and exists(select 1 from public.moment_media mm where mm.storage_path = name and public.vybe_can_view_moment(mm.moment_id)));
drop policy if exists "Owners delete VYBE moment media" on storage.objects;
create policy "Owners delete VYBE moment media" on storage.objects for delete to authenticated using (bucket_id = 'vybe-moments' and (storage.foldername(name))[1] = auth.uid()::text);

-- Use VYBE's existing notifications table for moment activity, honoring its shared likes/comments preference.
create or replace function public.vybe_moment_notify_activity()
returns trigger language plpgsql security definer set search_path = public as $$
declare target_user uuid; actor uuid; kind text; message_text text;
begin
  actor := new.user_id;
  if tg_table_name = 'moment_comments' then
    select user_id into target_user from public.moments where id = new.moment_id;
    kind := 'moment_comment'; message_text := 'commented on your moment';
  else
    select user_id into target_user from public.moments where id = new.moment_id;
    kind := 'moment_reaction'; message_text := 'reacted to your moment';
  end if;
  if target_user is not null and target_user <> actor and (
    not exists(select 1 from public.notification_preferences p where p.user_id = target_user)
    or exists(select 1 from public.notification_preferences p where p.user_id = target_user and p.likes_comments)
  ) then
    insert into public.notifications(user_id, actor_id, type, message) values(target_user, actor, kind, message_text);
  end if;
  return new;
end; $$;
drop trigger if exists vybe_moment_comment_notification on public.moment_comments;
create trigger vybe_moment_comment_notification after insert on public.moment_comments for each row execute function public.vybe_moment_notify_activity();
drop trigger if exists vybe_moment_reaction_notification on public.moment_reactions;
create trigger vybe_moment_reaction_notification after insert on public.moment_reactions for each row execute function public.vybe_moment_notify_activity();

create or replace function public.vybe_moment_notify_collection_invite()
returns trigger language plpgsql security definer set search_path = public as $$
declare collection_name text;
begin
  select title into collection_name from public.memory_collections where id = new.collection_id;
  if new.invited_by is not null and new.invited_by <> new.user_id then
    insert into public.notifications(user_id, actor_id, type, message)
    values(new.user_id, new.invited_by, 'memory_collection_invite', 'invited you to ' || coalesce(collection_name, 'a shared memory collection'));
  end if;
  return new;
end; $$;
drop trigger if exists vybe_moment_collection_invite_notification on public.memory_collection_members;
create trigger vybe_moment_collection_invite_notification after insert on public.memory_collection_members for each row execute function public.vybe_moment_notify_collection_invite();

