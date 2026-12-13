-- Screening hold: while an application is submitted or in screening, the applicant may only read their submitted
-- application and admissions' messages (and reply). Everything else waits until admissions passes screening.
-- Mirrors SCREENING_HOLD_STATUSES / onScreeningHold() in src/lib/workflow.ts — keep them in sync.

-- Account-wide hold: an application in screening and none that admissions has moved past screening.
create or replace function public.applicant_on_screening_hold(p_user uuid default auth.uid())
returns boolean language sql stable security definer set search_path to 'public'
as $$
  select exists (
           select 1 from public.applications
            where user_id = p_user and status in ('submitted', 'screening')
         )
     and not exists (
           select 1 from public.applications
            where user_id = p_user
              and status not in ('submitted', 'screening', 'withdrawn', 'not_selected', 'exam_failed')
         );
$$;
revoke all on function public.applicant_on_screening_hold(uuid) from public, anon;
grant execute on function public.applicant_on_screening_hold(uuid) to authenticated;

-- Practice Lab: no new attempts while on hold.
drop policy if exists practice_attempts_insert on public.practice_attempts;
create policy practice_attempts_insert on public.practice_attempts
  for insert to authenticated
  with check (user_id = (select auth.uid()) and not public.applicant_on_screening_hold((select auth.uid())));

-- Applicants can't withdraw an application that is still in screening (admissions can, from the admin console).
create or replace function public.applicant_withdraw(p_app uuid, p_reason text default null)
returns uuid[] language plpgsql security definer set search_path to 'public'
as $function$
declare
  v_cohort uuid;
  v_promoted uuid[] := '{}';
  v_status public.application_status;
begin
  select status into v_status from public.applications where id = p_app and user_id = auth.uid();
  if v_status is null then
    raise exception 'Not your application' using errcode = '42501';
  end if;
  if v_status in ('submitted', 'screening') then
    raise exception 'Your application is being reviewed. Message admissions if you need to withdraw.' using errcode = '42501';
  end if;
  perform public._transition(p_app, 'withdrawn',
    'Withdrawn by applicant' || coalesce(': ' || nullif(trim(p_reason), ''), ''), auth.uid());
  for v_cohort in
    update public.cohort_enrollments set status = 'released'
    where application_id = p_app and status in ('registered', 'waitlisted') returning cohort_id
  loop
    v_promoted := v_promoted || public.promote_waitlist(v_cohort);
  end loop;
  update public.applications set assigned_cohort_id = null where id = p_app;
  return v_promoted;
end;
$function$;

-- No applications to other programs while on hold.
create or replace function public.submit_application(p jsonb)
returns uuid language plpgsql security definer set search_path to 'public'
as $function$
declare
  v_id uuid;
  v_program uuid;
  v_email text;
begin
  if auth.uid() is null then
    raise exception 'Not signed in' using errcode = '28000';
  end if;
  if public.applicant_on_screening_hold(auth.uid()) then
    raise exception 'Your application is being reviewed. You can apply to other programs once admissions has finished screening it.' using errcode = '42501';
  end if;
  select id into v_program from public.programs where slug = p ->> 'program_slug' and active;
  if v_program is null then
    raise exception 'Program not found or closed' using errcode = 'P0002';
  end if;
  if coalesce((p ->> 'acknowledged')::boolean, false) is not true then
    raise exception 'Please certify and acknowledge the application statements' using errcode = '22023';
  end if;
  if (p ->> 'resume_path') is not null and split_part(p ->> 'resume_path', '/', 1) <> auth.uid()::text then
    raise exception 'Invalid resume path' using errcode = '42501';
  end if;
  select email into v_email from public.profiles where id = auth.uid();
  insert into public.applications (
    program_id, user_id, first_name, last_name, email, phone, highest_education, major, resume_path, visa_sponsorship,
    will_be_18_by_completion, share_with_employers, utm_source, utm_medium, utm_campaign, status,
    work_authorized, work_experience, stem_degree_completed, stem_degree_enrolled,
    role_interest, cleanroom_willing, shift_willing, pay_range_accepted, acknowledged_at, current_program
  ) values (
    v_program, auth.uid(), trim(p ->> 'first_name'), trim(p ->> 'last_name'),
    coalesce(nullif(trim(p ->> 'email'), ''), v_email), trim(p ->> 'phone'),
    (p ->> 'highest_education')::public.education_level, nullif(trim(p ->> 'major'), ''), nullif(p ->> 'resume_path', ''),
    (p ->> 'visa_sponsorship')::public.visa_need, (p ->> 'will_be_18_by_completion')::boolean,
    coalesce((p ->> 'share_with_employers')::boolean, false),
    nullif(p ->> 'utm_source', ''), nullif(p ->> 'utm_medium', ''), nullif(p ->> 'utm_campaign', ''),
    'screening',
    (p ->> 'work_authorized')::boolean, nullif(p ->> 'work_experience', ''),
    nullif(p ->> 'stem_degree_completed', ''), nullif(p ->> 'stem_degree_enrolled', ''),
    (p ->> 'role_interest')::boolean, nullif(p ->> 'cleanroom_willing', ''),
    (p ->> 'shift_willing')::boolean, (p ->> 'pay_range_accepted')::boolean, now(), nullif(trim(p ->> 'current_program'), '')
  ) returning id into v_id;
  update public.profiles
  set full_name = coalesce(full_name, trim(p ->> 'first_name') || ' ' || trim(p ->> 'last_name')),
      phone = coalesce(phone, trim(p ->> 'phone'))
  where id = auth.uid();
  insert into public.application_events (application_id, from_status, to_status, actor_id, note)
  values (v_id, null, 'submitted', auth.uid(), 'Application submitted'),
         (v_id, 'submitted', 'screening', null, 'Admissions is reviewing your application');
  return v_id;
end;
$function$;
