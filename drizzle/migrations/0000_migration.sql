create type public.app_role as enum ('admin', 'user');
create table public.user_roles (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references auth.users(id) on delete cascade not null,
  role app_role not null,
  unique (user_id, role)
);
grant select on public.user_roles to authenticated;
grant all on public.user_roles to service_role;
alter table public.user_roles enable row level security;
create policy "Users read own roles" on public.user_roles for select to authenticated using (user_id = (select auth.uid()));

create or replace function public.has_role(_user_id uuid, _role app_role)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.user_roles where user_id = _user_id and role = _role)
$$;
revoke execute on function public.has_role(uuid, public.app_role) from public, anon;
grant execute on function public.has_role(uuid, public.app_role) to authenticated, service_role;

-- first account to sign up becomes the shop owner (admin)
create or replace function public.assign_first_admin()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if not exists (select 1 from public.user_roles where role = 'admin') then
    insert into public.user_roles (user_id, role) values (new.id, 'admin');
  end if;
  return new;
end $$;
create trigger on_auth_user_created_admin after insert on auth.users
  for each row execute function public.assign_first_admin();

create table public.categories (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  image_url text,
  sort_order int not null default 0,
  created_at timestamptz not null default now()
);
grant select on public.categories to anon, authenticated;
grant insert, update, delete on public.categories to authenticated;
grant all on public.categories to service_role;
alter table public.categories enable row level security;
create policy "Anyone reads categories" on public.categories for select to anon, authenticated using (true);
create policy "Admins insert categories" on public.categories for insert to authenticated with check ((select public.has_role((select auth.uid()), 'admin')));
create policy "Admins update categories" on public.categories for update to authenticated using ((select public.has_role((select auth.uid()), 'admin')));
create policy "Admins delete categories" on public.categories for delete to authenticated using ((select public.has_role((select auth.uid()), 'admin')));

create table public.cars (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  category_id uuid references public.categories(id) on delete set null,
  price numeric(10,2) not null default 0,
  description text,
  image_url text,
  stock text not null default 'In stock',
  created_at timestamptz not null default now()
);
create index cars_category_created_idx on public.cars (category_id, created_at desc);
create index cars_created_idx on public.cars (created_at desc);
grant select on public.cars to anon, authenticated;
grant insert, update, delete on public.cars to authenticated;
grant all on public.cars to service_role;
alter table public.cars enable row level security;
create policy "Anyone reads cars" on public.cars for select to anon, authenticated using (true);
create policy "Admins insert cars" on public.cars for insert to authenticated with check ((select public.has_role((select auth.uid()), 'admin')));
create policy "Admins update cars" on public.cars for update to authenticated using ((select public.has_role((select auth.uid()), 'admin')));
create policy "Admins delete cars" on public.cars for delete to authenticated using ((select public.has_role((select auth.uid()), 'admin')));

create table public.site_settings (
  id int primary key default 1 check (id = 1),
  hero_video_url text,
  updated_at timestamptz not null default now()
);
grant select on public.site_settings to anon, authenticated;
grant insert, update on public.site_settings to authenticated;
grant all on public.site_settings to service_role;
alter table public.site_settings enable row level security;
create policy "Anyone reads settings" on public.site_settings for select to anon, authenticated using (true);
create policy "Admins insert settings" on public.site_settings for insert to authenticated with check ((select public.has_role((select auth.uid()), 'admin')));
create policy "Admins update settings" on public.site_settings for update to authenticated using ((select public.has_role((select auth.uid()), 'admin')));
insert into public.site_settings (id) values (1);

insert into public.categories (name, sort_order) values ('Mini GT', 1), ('Hot Wheels Premium', 2), ('Hot Wheels', 3), ('Inno64', 4), ('RC Cars', 5);

create policy "Public read media" on storage.objects for select to anon, authenticated using (bucket_id = 'media');
create policy "Admins upload media" on storage.objects for insert to authenticated with check (bucket_id = 'media' and (select public.has_role((select auth.uid()), 'admin')));
create policy "Admins update media" on storage.objects for update to authenticated using (bucket_id = 'media' and (select public.has_role((select auth.uid()), 'admin')));
create policy "Admins delete media" on storage.objects for delete to authenticated using (bucket_id = 'media' and (select public.has_role((select auth.uid()), 'admin')));