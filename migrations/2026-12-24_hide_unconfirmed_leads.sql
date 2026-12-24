-- A message sent through a lead link stays hidden from the member until the
-- person confirms their email, which is what the form tells them.
--
--   leads_confirmed_only   members cannot read, change or delete a form lead
--                          that is not confirmed, in the app or with their key
--   leads_waiting(project) how many are waiting per channel. Numbers only.
--   leads_follow_channel   a renamed channel keeps its leads, hidden ones too
--
-- leads.accepted_at (counting someone who never confirmed) is no longer used.
-- The server deletes messages nobody confirmed after 7 days (src/lead_cleanup.js).
--
-- Run BEFORE deploying the code that goes with it. Safe to re-run.

drop policy if exists leads_confirmed_only on public.leads;
create policy leads_confirmed_only on public.leads as restrictive for all to authenticated
  using (source <> 'form' or confirmed_at is not null);
revoke update (accepted_at) on public.leads from authenticated;

create or replace function public.leads_waiting(p_project uuid) returns table (channel text, waiting integer)
language sql stable security definer set search_path to ''
as $$
  select l.channel, count(*)::integer from public.leads l
  where l.project_id = p_project and l.user_id = (select auth.uid())
    and l.source = 'form' and l.confirmed_at is null
  group by l.channel
$$;
revoke all on function public.leads_waiting(uuid) from public, anon;
grant execute on function public.leads_waiting(uuid) to authenticated;

create or replace function public.leads_follow_channel() returns trigger
language plpgsql security definer set search_path to ''
as $$
begin
  update public.leads set channel = new.name where project_id = new.project_id and user_id = new.user_id and channel = old.name;
  return null;
end $$;
revoke all on function public.leads_follow_channel() from public, anon, authenticated;
drop trigger if exists leads_follow_channel_trg on public.channels;
create trigger leads_follow_channel_trg after update of name on public.channels
  for each row when (old.name is distinct from new.name) execute function public.leads_follow_channel();
