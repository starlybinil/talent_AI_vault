-- The Practice Lab stays open while an application is in screening: restore the original insert policy.
drop policy if exists practice_attempts_insert on public.practice_attempts;
create policy practice_attempts_insert on public.practice_attempts
  for insert to authenticated
  with check (user_id = (select auth.uid()));
