-- One person, one application per program. Applying again after withdrawing reopens the earlier application
-- (same record, its history and messages kept) instead of creating a second one, so a person never shows up twice.

-- 1. Merge people who already have more than one application to the same program. Keep the active one (or the
--    newest, when all are withdrawn) and move the others' history, messages and email log onto it.
do $$
declare
  g record;
  v_keep uuid;
  v_old uuid;
begin
  for g in
    select program_id, user_id from public.applications group by 1, 2 having count(*) > 1
  loop
    select id into v_keep from public.applications
    where program_id = g.program_id and user_id = g.user_id
    order by (status <> 'withdrawn') desc, submitted_at desc, created_at desc
    limit 1;

    for v_old in
      select id from public.applications where program_id = g.program_id and user_id = g.user_id and id <> v_keep
    loop
      update public.application_events set application_id = v_keep where application_id = v_old;
      update public.messages set application_id = v_keep where application_id = v_old;
      update public.email_log set application_id = v_keep where application_id = v_old;
      update public.employer_notes set application_id = v_keep where application_id = v_old;
      update public.agreement_signatures s set application_id = v_keep where s.application_id = v_old
        and not exists (select 1 from public.agreement_signatures k where k.application_id = v_keep and k.template_id = s.template_id);
      update public.employer_shortlist s set application_id = v_keep where s.application_id = v_old
        and not exists (select 1 from public.employer_shortlist k where k.application_id = v_keep and k.employer_org_id = s.employer_org_id);
      update public.module_grades s set application_id = v_keep where s.application_id = v_old
        and not exists (select 1 from public.module_grades k where k.application_id = v_keep and k.module_id = s.module_id);
      update public.session_attendance s set application_id = v_keep where s.application_id = v_old
        and not exists (select 1 from public.session_attendance k where k.application_id = v_keep and k.session_id = s.session_id);
      -- Old cohort choices and released seats go with the old record.
      delete from public.applications where id = v_old;
    end loop;
  end loop;
end;
$$;

-- 2. Enforce it.
drop index if exists public.applications_one_active_per_program;
create unique index if not exists applications_one_per_program on public.applications (program_id, user_id);

-- 3. Applying again after withdrawing reopens the earlier application with the new answers.
create or replace function public.submit_application(p jsonb)
returns uuid language plpgsql security definer set search_path to 'public'
as $$
declare
  v_id uuid;
  v_program uuid;
  v_email text;
  v_prev public.applications;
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

  select * into v_prev from public.applications where program_id = v_program and user_id = auth.uid() for update;
  if found and v_prev.status <> 'withdrawn' then
    raise exception 'You already have an application to this program' using errcode = '23505';
  end if;

  if found then
    -- Reopen: fresh answers and a fresh start in screening; history, messages and signatures stay.
    update public.applications set
      first_name = trim(p ->> 'first_name'), last_name = trim(p ->> 'last_name'),
      email = coalesce(nullif(trim(p ->> 'email'), ''), v_email), phone = trim(p ->> 'phone'),
      highest_education = (p ->> 'highest_education')::public.education_level, major = nullif(trim(p ->> 'major'), ''),
      resume_path = nullif(p ->> 'resume_path', ''), visa_sponsorship = (p ->> 'visa_sponsorship')::public.visa_need,
      will_be_18_by_completion = (p ->> 'will_be_18_by_completion')::boolean,
      share_with_employers = coalesce((p ->> 'share_with_employers')::boolean, false),
      utm_source = coalesce(nullif(p ->> 'utm_source', ''), utm_source),
      utm_medium = coalesce(nullif(p ->> 'utm_medium', ''), utm_medium),
      utm_campaign = coalesce(nullif(p ->> 'utm_campaign', ''), utm_campaign),
      status = 'screening',
      work_authorized = (p ->> 'work_authorized')::boolean, work_experience = nullif(p ->> 'work_experience', ''),
      stem_degree_completed = nullif(p ->> 'stem_degree_completed', ''), stem_degree_enrolled = nullif(p ->> 'stem_degree_enrolled', ''),
      role_interest = (p ->> 'role_interest')::boolean, cleanroom_willing = nullif(p ->> 'cleanroom_willing', ''),
      shift_willing = (p ->> 'shift_willing')::boolean, pay_range_accepted = (p ->> 'pay_range_accepted')::boolean,
      acknowledged_at = now(), current_program = nullif(trim(p ->> 'current_program'), ''),
      submitted_at = now(),
      exam_url = null, exam_invited_at = null, exam_self_reported_at = null, exam_reminders_sent = 0,
      exam_last_reminded_at = null, exam_result = null, exam_result_at = null,
      assigned_cohort_id = null, confirmed_at = null, completed_on = null, completion_note = null,
      hired_employer_org_id = null, hired_employer_name = null, hired_job_title = null, hired_start_date = null,
      leave_reasons = null, leave_detail = null, left_at = null, left_cohort_id = null,
      verification_invited_at = null, verification_url = null, verified_at = null,
      employer_application_sent_at = null, employer_application_url = null, employer_application_self_reported_at = null
    where id = v_prev.id
    returning id into v_id;
    delete from public.cohort_preferences where application_id = v_id;
    delete from public.cohort_enrollments where application_id = v_id and status = 'released';
    insert into public.application_events (application_id, from_status, to_status, actor_id, note)
    values (v_id, 'withdrawn', 'submitted', auth.uid(), 'Applied again'),
           (v_id, 'submitted', 'screening', null, 'Admissions is reviewing your application');
  else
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
    insert into public.application_events (application_id, from_status, to_status, actor_id, note)
    values (v_id, null, 'submitted', auth.uid(), 'Application submitted'),
           (v_id, 'submitted', 'screening', null, 'Admissions is reviewing your application');
  end if;

  update public.profiles
  set full_name = coalesce(full_name, trim(p ->> 'first_name') || ' ' || trim(p ->> 'last_name')),
      phone = coalesce(phone, trim(p ->> 'phone'))
  where id = auth.uid();
  return v_id;
end;
$$;
