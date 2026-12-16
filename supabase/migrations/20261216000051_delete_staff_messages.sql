-- Program admins can delete messages and internal notes written by staff on an application (not the applicant's own).
create policy messages_delete_staff on public.messages for delete to authenticated
  using (
    public.is_program_admin()
    and not exists (select 1 from public.applications a where a.id = application_id and a.user_id = messages.sender_id)
  );
grant delete on public.messages to authenticated;
