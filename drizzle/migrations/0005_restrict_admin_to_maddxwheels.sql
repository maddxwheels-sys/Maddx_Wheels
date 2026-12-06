-- Restrict shop owner (admin) role assignment to maddxwheels@gmail.com
create or replace function public.assign_first_admin()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if lower(coalesce(new.email, '')) = 'maddxwheels@gmail.com' then
    insert into public.user_roles (user_id, role)
    values (new.id, 'admin')
    on conflict (user_id, role) do nothing;
  end if;
  return new;
end $$;

-- Ensure maddxwheels@gmail.com has admin role if already registered, and remove admin from any other account
delete from public.user_roles
where role = 'admin'
  and user_id not in (
    select id from auth.users where lower(email) = 'maddxwheels@gmail.com'
  );

insert into public.user_roles (user_id, role)
select id, 'admin'::public.app_role
from auth.users
where lower(email) = 'maddxwheels@gmail.com'
on conflict (user_id, role) do nothing;
