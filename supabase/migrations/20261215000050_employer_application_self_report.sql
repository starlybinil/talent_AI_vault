-- Applicants can tell admissions they've completed the employer (e.g. TSMC) application, as they already can for
-- the TestGorilla assessment (exam_self_reported_at).
alter table public.applications
  add column if not exists employer_application_self_reported_at timestamptz;

create or replace function public.applicant_mark_employer_application_completed(p_app uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  update public.applications
  set employer_application_self_reported_at = coalesce(employer_application_self_reported_at, now())
  where id = p_app
    and user_id = auth.uid()
    and employer_application_sent_at is not null
    and status in ('screening', 'screening_passed', 'exam_invited', 'exam_passed');
  if not found then
    raise exception 'The employer application is not open for this application' using errcode = '42501';
  end if;
end;
$$;
revoke all on function public.applicant_mark_employer_application_completed(uuid) from public, anon;
grant execute on function public.applicant_mark_employer_application_completed(uuid) to authenticated;
