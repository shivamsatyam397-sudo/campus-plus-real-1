-- Naye Supabase project ke SQL Editor mein poori file ek baar Run karein.
create table public.profiles (
  id uuid primary key references auth.users on delete cascade,
  name text not null, email text,
  role text not null default 'student' check (role in ('student','staff','admin'))
);
create table public.issues (
  id bigint generated always as identity primary key,
  title text not null check (char_length(title) between 5 and 120),
  description text not null check (char_length(description) between 10 and 2000),
  category text not null check (category in ('Classroom','Wi-Fi','Electricity','Water & Sanitation','Library','Laboratory','Other')),
  location text not null check (char_length(location) between 2 and 120),
  priority text not null default 'medium' check (priority in ('low','medium','high')),
  status text not null default 'reported' check (status in ('reported','assigned','in_progress','resolved','rejected')),
  image_path text check (image_path like created_by::text || '/%'),
  created_by uuid not null default auth.uid() references public.profiles,
  assigned_to uuid references public.profiles,
  created_at timestamptz not null default now()
);
create table public.comments (
  id bigint generated always as identity primary key,
  issue_id bigint not null references public.issues on delete cascade,
  user_id uuid not null default auth.uid() references public.profiles,
  message text not null check (char_length(message) between 1 and 1000),
  created_at timestamptz not null default now()
);
create table public.supports (
  issue_id bigint references public.issues on delete cascade,
  user_id uuid default auth.uid() references public.profiles on delete cascade,
  primary key (issue_id, user_id)
);
create table public.volunteers (like public.supports including all);
alter table public.volunteers
  add foreign key (issue_id) references public.issues on delete cascade,
  add foreign key (user_id) references public.profiles on delete cascade;
create table public.history (
  id bigint generated always as identity primary key,
  issue_id bigint not null references public.issues on delete cascade,
  user_id uuid not null references public.profiles,
  status text not null, note text,
  created_at timestamptz not null default now()
);

create function public.new_user() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  insert into public.profiles (id, name, email) values (new.id,
    left(coalesce(nullif(trim(new.raw_user_meta_data->>'name'),''),'Student'),80), new.email);
  return new;
end $$;
create trigger on_signup after insert on auth.users for each row execute function public.new_user();

create function public.new_issue() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  insert into public.history (issue_id, user_id, status, note) values (new.id, new.created_by, 'reported', 'Issue reported');
  return new;
end $$;
create trigger on_issue after insert on public.issues for each row execute function public.new_issue();

create function public.my_role() returns text language sql stable security definer set search_path = '' as
$$ select role from public.profiles where id = auth.uid() $$;

create function public.set_status(p_issue bigint, p_status text, p_note text) returns void
language plpgsql security definer set search_path = '' as $$
declare i public.issues;
begin
  select * into i from public.issues where id = p_issue for update;
  if not found or not coalesce(public.my_role() = 'admin' or (public.my_role() = 'staff' and i.assigned_to = auth.uid()), false)
    then raise exception 'Not allowed'; end if;
  if p_status = i.status then raise exception 'Choose a new status'; end if;
  if p_status = 'assigned' and i.assigned_to is null then raise exception 'Assign a staff member first'; end if;
  update public.issues set status = p_status where id = p_issue;
  insert into public.history (issue_id, user_id, status, note) values (p_issue, auth.uid(), p_status, left(p_note,500));
end $$;

create function public.assign_issue(p_issue bigint, p_staff uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare s text;
begin
  if public.my_role() is distinct from 'admin' then raise exception 'Not allowed'; end if;
  if p_staff is not null and not exists (select 1 from public.profiles where id = p_staff and role = 'staff')
    then raise exception 'Staff not found'; end if;
  update public.issues set assigned_to = p_staff, status = case
      when p_staff is not null and status = 'reported' then 'assigned'
      when p_staff is null and status in ('assigned','in_progress') then 'reported'
      else status end
    where id = p_issue returning status into s;
  insert into public.history (issue_id, user_id, status, note)
    values (p_issue, auth.uid(), s, case when p_staff is null then 'Unassigned' else 'Staff assigned' end);
end $$;

create function public.admin_users() returns setof public.profiles
language sql stable security definer set search_path = '' as
$$ select * from public.profiles where public.my_role() = 'admin' order by role, name $$;

create function public.set_role(p_user uuid, p_role text) returns void
language plpgsql security definer set search_path = '' as $$
declare i record;
begin
  if public.my_role() is distinct from 'admin' or p_role not in ('student','staff') then raise exception 'Not allowed'; end if;
  update public.profiles set role = p_role where id = p_user and role <> 'admin';
  if found and p_role = 'student' then
    for i in select id from public.issues where assigned_to = p_user and status not in ('resolved','rejected') loop
      perform public.assign_issue(i.id, null);
    end loop;
  end if;
end $$;

create function public.public_stats() returns json language sql stable security definer set search_path = '' as
$$ select json_build_object('total', count(*),
  'pending', count(*) filter (where status = 'reported'),
  'active', count(*) filter (where status in ('assigned','in_progress')),
  'resolved', count(*) filter (where status = 'resolved')) from public.issues $$;

-- Security: pehle sab band, phir sirf zaroori permission
alter table public.profiles enable row level security;
alter table public.issues enable row level security;
alter table public.comments enable row level security;
alter table public.supports enable row level security;
alter table public.volunteers enable row level security;
alter table public.history enable row level security;
revoke all on public.profiles, public.issues, public.comments, public.supports, public.volunteers, public.history from anon, authenticated;
grant select (id, name, role) on public.profiles to authenticated;
grant select on public.issues, public.comments, public.supports, public.volunteers, public.history to authenticated;
grant insert (title, description, category, location, priority, image_path) on public.issues to authenticated;
grant insert (issue_id, message) on public.comments to authenticated;
grant insert (issue_id), delete on public.supports, public.volunteers to authenticated;

create policy r on public.profiles for select to authenticated using (true);
create policy r on public.issues for select to authenticated using (true);
create policy i on public.issues for insert to authenticated with check (created_by = auth.uid());
create policy r on public.comments for select to authenticated using (true);
create policy i on public.comments for insert to authenticated with check (user_id = auth.uid());
create policy r on public.history for select to authenticated using (true);
create policy r on public.supports for select to authenticated using (true);
create policy i on public.supports for insert to authenticated with check (user_id = auth.uid());
create policy d on public.supports for delete to authenticated using (user_id = auth.uid());
create policy r on public.volunteers for select to authenticated using (true);
create policy i on public.volunteers for insert to authenticated with check (user_id = auth.uid());
create policy d on public.volunteers for delete to authenticated using (user_id = auth.uid());

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('photos','photos',false,5242880,array['image/jpeg','image/png','image/webp']);
create policy photos_read on storage.objects for select to authenticated using (bucket_id = 'photos');
create policy photos_add on storage.objects for insert to authenticated
  with check (bucket_id = 'photos' and (storage.foldername(name))[1] = auth.uid()::text);
create policy photos_del on storage.objects for delete to authenticated
  using (bucket_id = 'photos' and (storage.foldername(name))[1] = auth.uid()::text);
