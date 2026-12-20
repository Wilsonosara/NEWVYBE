# Reviewing VYBE verification requests

Apply `20261126000000_profile_verification.sql` in Supabase before enabling the request form.

Reviewers can inspect pending submissions in the Supabase SQL editor:

```sql
select id, user_id, account_type, legal_name, evidence_link, evidence_path, notes, appeal_message, status, created_at
from public.verification_requests
where status in ('pending', 'appeal_pending')
order by created_at asc;
```

Uploaded evidence is in the private `verification-evidence` Storage bucket. Applicants can only access objects in their own user folder. Review evidence from the Supabase dashboard or with the service role; never make this bucket public.

After reviewing an application, update its status in SQL Editor. The trigger synchronizes `profiles.is_verified`, which displays the badge on the public profile.

```sql
update public.verification_requests
set status = 'approved', reviewed_at = now(), updated_at = now()
where id = 'REQUEST_UUID' and status in ('pending', 'appeal_pending');
```

To decline, use `status = 'declined'` in the same statement. A declined applicant can submit an appeal from their profile. Reviewers can then approve or decline the appeal using the same update.

Only approve when the evidence supports the account identity or claimed affiliation. The badge confirms identity or affiliation; it is not an endorsement.
