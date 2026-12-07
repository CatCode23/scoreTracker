-- WOTB Tournament Tracker: commander accounts (My Unit page)
--
-- A "commander" account sees only the public pages and its My Unit page. It has no staff
-- access: none of the RLS helpers (is_ops_admin, has_global_read, event/venue roles)
-- recognise the role, so it can read exactly what an anonymous visitor can, plus its own
-- profile. The My Unit page reads only the public_* views.
--
-- profiles.unit_scope lists the units the account follows (a battalion: its own unit;
-- a brigade: its own unit and its battalions). '*' means every unit (division HQ).
-- Only an operations admin can change it.

alter table public.profiles drop constraint if exists profiles_role_check;
alter table public.profiles add constraint profiles_role_check
  check (role in ('scorer', 'venue_lead', 'sport_manager', 'operations_admin', 'read_only', 'commander'));

alter table public.profiles add column if not exists unit_scope text[];

-- Users may edit their own display_name only. Role/active/email/unit scope need ops admin.
create or replace function public.guard_profile_update()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if auth.uid() is not null and not public.is_ops_admin() then
    if new.role is distinct from old.role
       or new.active is distinct from old.active
       or new.email is distinct from old.email
       or new.unit_scope is distinct from old.unit_scope
       or new.id is distinct from old.id then
      raise exception 'Only an operations admin can change role, active status, email, or units'
        using errcode = '42501';
    end if;
  end if;
  return new;
end;
$$;
