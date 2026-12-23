-- VYBE has no existing administrative role table. This private allowlist is
-- writable only from the Supabase SQL editor/service role. Add trusted auth user
-- UUIDs there after running the feature setup; never expose this table to clients.
create table if not exists public.vybe_style_admins (
  user_id uuid primary key references auth.users(id) on delete cascade,
  added_at timestamptz not null default now()
);
alter table public.vybe_style_admins enable row level security;
revoke all on public.vybe_style_admins from public, anon, authenticated;

create or replace function public.vybe_style_is_admin()
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.vybe_style_admins where user_id = auth.uid());
$$;
revoke all on function public.vybe_style_is_admin() from public, anon;
grant execute on function public.vybe_style_is_admin() to authenticated;

create or replace function public.vybe_style_admin_create_competition(
  p_title text, p_theme text, p_description text, p_starts_at timestamptz,
  p_submissions_close_at timestamptz, p_voting_close_at timestamptz
)
returns uuid language plpgsql security definer set search_path = public as $$
declare new_id uuid;
begin
  if not public.vybe_style_is_admin() then raise exception 'Administrator access required'; end if;
  if not (p_starts_at < p_submissions_close_at and p_submissions_close_at < p_voting_close_at) then raise exception 'Competition dates are out of order'; end if;
  insert into public.vybe_style_competitions (title, theme, description, starts_at, submissions_close_at, voting_close_at, status)
  values (trim(p_title), trim(p_theme), trim(p_description), p_starts_at, p_submissions_close_at, p_voting_close_at, 'published') returning id into new_id;
  return new_id;
end; $$;

create or replace function public.vybe_style_admin_set_competition_status(p_competition_id uuid, p_status text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.vybe_style_is_admin() then raise exception 'Administrator access required'; end if;
  if p_status not in ('draft', 'published', 'closed') then raise exception 'Invalid competition status'; end if;
  update public.vybe_style_competitions set status = p_status where id = p_competition_id;
  if not found then raise exception 'Competition not found'; end if;
end; $$;

create or replace function public.vybe_style_admin_add_item(p_id text, p_name text, p_category text, p_color text, p_style text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.vybe_style_is_admin() then raise exception 'Administrator access required'; end if;
  insert into public.vybe_style_items (id, name, category, color, style, available_to_all)
  values (trim(p_id), trim(p_name), p_category, trim(p_color), trim(p_style), true)
  on conflict (id) do update set name = excluded.name, category = excluded.category, color = excluded.color, style = excluded.style;
end; $$;

create table if not exists public.vybe_style_reports (
  id uuid primary key default gen_random_uuid(),
  reporter_id uuid not null references auth.users(id) on delete cascade,
  subject_type text not null check (subject_type in ('competition_entry', 'battle_entry', 'username')),
  subject_id text not null,
  reason text not null check (char_length(trim(reason)) between 3 and 500),
  status text not null default 'open' check (status in ('open', 'reviewed', 'actioned', 'dismissed')),
  created_at timestamptz not null default now(),
  reviewed_at timestamptz
);
alter table public.vybe_style_reports enable row level security;
drop policy if exists "Users can submit style reports" on public.vybe_style_reports;
create policy "Users can submit style reports" on public.vybe_style_reports for insert to authenticated with check (reporter_id = auth.uid() and status = 'open');
drop policy if exists "Users can view their own style reports" on public.vybe_style_reports;
create policy "Users can view their own style reports" on public.vybe_style_reports for select to authenticated using (reporter_id = auth.uid());
drop policy if exists "Style administrators can review reports" on public.vybe_style_reports;
create policy "Style administrators can review reports" on public.vybe_style_reports for select to authenticated using (public.vybe_style_is_admin());
grant select, insert on public.vybe_style_reports to authenticated;
revoke update, delete on public.vybe_style_reports from anon, authenticated;

create or replace function public.vybe_style_admin_review_report(p_report_id uuid, p_status text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.vybe_style_is_admin() then raise exception 'Administrator access required'; end if;
  if p_status not in ('reviewed', 'actioned', 'dismissed') then raise exception 'Invalid report status'; end if;
  update public.vybe_style_reports set status = p_status, reviewed_at = now() where id = p_report_id;
  if not found then raise exception 'Report not found'; end if;
end; $$;

revoke all on function public.vybe_style_admin_create_competition(text, text, text, timestamptz, timestamptz, timestamptz) from public, anon;
revoke all on function public.vybe_style_admin_set_competition_status(uuid, text) from public, anon;
revoke all on function public.vybe_style_admin_add_item(text, text, text, text, text) from public, anon;
revoke all on function public.vybe_style_admin_review_report(uuid, text) from public, anon;
grant execute on function public.vybe_style_admin_create_competition(text, text, text, timestamptz, timestamptz, timestamptz) to authenticated;
grant execute on function public.vybe_style_admin_set_competition_status(uuid, text) to authenticated;
grant execute on function public.vybe_style_admin_add_item(text, text, text, text, text) to authenticated;
grant execute on function public.vybe_style_admin_review_report(uuid, text) to authenticated;
