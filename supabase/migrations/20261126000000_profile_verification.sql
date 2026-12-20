alter table public.profiles
  add column if not exists is_verified boolean not null default false;

create table if not exists public.verification_requests (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  account_type text not null check (account_type in ('person_creator', 'professional', 'athlete', 'organization')),
  legal_name text not null check (length(trim(legal_name)) between 2 and 120),
  evidence_link text,
  evidence_path text,
  notes text not null default '' check (length(notes) <= 1000),
  status text not null default 'pending' check (status in ('pending', 'approved', 'declined', 'appeal_pending')),
  appeal_message text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  reviewed_at timestamptz,
  constraint verification_request_has_evidence check (
    nullif(trim(evidence_link), '') is not null or nullif(trim(evidence_path), '') is not null
  )
);

create index if not exists verification_requests_user_created_idx
  on public.verification_requests (user_id, created_at desc);

create unique index if not exists verification_requests_one_active_per_user_idx
  on public.verification_requests (user_id)
  where status in ('pending', 'approved', 'appeal_pending');

alter table public.verification_requests enable row level security;
revoke all on public.verification_requests from anon, authenticated;
grant select on public.verification_requests to authenticated;
grant insert (user_id, account_type, legal_name, evidence_link, evidence_path, notes, status)
  on public.verification_requests to authenticated;

drop policy if exists "Users can read their verification requests" on public.verification_requests;
create policy "Users can read their verification requests"
  on public.verification_requests for select to authenticated
  using (user_id = auth.uid());

drop policy if exists "Users can submit verification requests" on public.verification_requests;
create policy "Users can submit verification requests"
  on public.verification_requests for insert to authenticated
  with check (user_id = auth.uid() and status = 'pending');

create or replace function public.appeal_verification_request(p_request_id uuid, p_message text)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is null then
    raise exception 'Sign in to appeal a verification decision.' using errcode = '42501';
  end if;
  if length(trim(coalesce(p_message, ''))) < 10 or length(p_message) > 1000 then
    raise exception 'Appeals must be between 10 and 1000 characters.' using errcode = '22023';
  end if;

  update public.verification_requests
    set status = 'appeal_pending', appeal_message = trim(p_message), updated_at = now()
    where id = p_request_id and user_id = auth.uid() and status = 'declined';

  if not found then
    raise exception 'This verification request cannot be appealed.' using errcode = '22023';
  end if;
end;
$$;
revoke all on function public.appeal_verification_request(uuid, text) from public, anon;
grant execute on function public.appeal_verification_request(uuid, text) to authenticated;

create or replace function public.sync_profile_verification_status()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  update public.profiles
    set is_verified = (new.status = 'approved')
    where id = new.user_id;
  return new;
end;
$$;

drop trigger if exists sync_profile_verification_status on public.verification_requests;
create trigger sync_profile_verification_status
  after insert or update of status on public.verification_requests
  for each row execute function public.sync_profile_verification_status();

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('verification-evidence', 'verification-evidence', false, 10485760, array['image/jpeg', 'image/png', 'image/webp', 'application/pdf'])
on conflict (id) do update set
  public = false,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "Applicants upload their own verification evidence" on storage.objects;
create policy "Applicants upload their own verification evidence"
  on storage.objects for insert to authenticated
  with check (
    bucket_id = 'verification-evidence'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

drop policy if exists "Applicants read their own verification evidence" on storage.objects;
create policy "Applicants read their own verification evidence"
  on storage.objects for select to authenticated
  using (
    bucket_id = 'verification-evidence'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

drop policy if exists "Applicants delete their own verification evidence" on storage.objects;
create policy "Applicants delete their own verification evidence"
  on storage.objects for delete to authenticated
  using (
    bucket_id = 'verification-evidence'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

comment on table public.verification_requests is
  'Private verification applications. Review with the Supabase service role; set status to approved or declined and reviewed_at when deciding.';
