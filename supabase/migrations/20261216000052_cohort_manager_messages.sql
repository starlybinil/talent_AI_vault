-- Cohort managers can read and reply to messages (and internal notes) for trainees in cohorts they manage.
create policy messages_select_cohort_manager on public.messages for select to authenticated
  using (exists (select 1 from public.applications a where a.id = application_id and public.manages_cohort(a.assigned_cohort_id)));
create policy messages_insert_cohort_manager on public.messages for insert to authenticated
  with check (
    sender_id = (select auth.uid())
    and exists (select 1 from public.applications a where a.id = application_id and public.manages_cohort(a.assigned_cohort_id))
  );
