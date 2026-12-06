-- CORE Roket 2027 Takım Portalı · Supabase Şema ve Satır Düzeyi Güvenlik (RLS)
-- Özel kayıtlar, Drive bağlantıları ve üye bilgileri yalnızca aktif onaylı üyelere sunulur.

create extension if not exists pgcrypto;

-- 1. Üyeler ve yetki tablosu
create table if not exists public.members (
  id uuid primary key default gen_random_uuid(),
  user_id uuid unique references auth.users(id) on delete set null,
  email text not null unique check (email = lower(trim(email))),
  display_name text not null check (char_length(trim(display_name)) between 2 and 80),
  subteam text not null default 'Genel',
  role text not null default 'member' check (role in ('member', 'captain')),
  status text not null default 'pending' check (status in ('pending', 'active', 'revoked')),
  drive_folder_id text,
  drive_folder_label text,
  picker_bound_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- 2. Yalnızca aktif üyelere açılan çalışma zamanı Drive/Picker ayarları
create table if not exists public.portal_runtime_settings (
  id integer primary key default 1 check (id = 1),
  google_client_id text not null default '',
  google_project_number text not null default '',
  google_picker_key text not null default '',
  submissions_root_folder_id text,
  current_week_code text not null default '2026-W50',
  updated_at timestamptz not null default now()
);

-- 3. Haftalık kişisel görevler
create table if not exists public.tasks (
  id uuid primary key default gen_random_uuid(),
  week_code text not null check (char_length(trim(week_code)) between 4 and 24),
  week_label text not null check (char_length(trim(week_label)) between 4 and 60),
  assignee_id uuid not null references public.members(id) on delete restrict,
  title text not null check (char_length(trim(title)) between 2 and 140),
  expected_output text not null check (char_length(trim(expected_output)) between 2 and 240),
  due_date date not null,
  resource_links jsonb not null default '[]'::jsonb,
  published boolean not null default true,
  created_by uuid references public.members(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_tasks_assignee_week on public.tasks(assignee_id, week_code);
create index if not exists idx_tasks_week_due on public.tasks(week_code, due_date);
create index if not exists idx_tasks_created_by on public.tasks(created_by);

-- 4. Doğrulanmış Drive görev teslimleri (çift kayıt korumalı)
create table if not exists public.submissions (
  id uuid primary key default gen_random_uuid(),
  task_id uuid not null references public.tasks(id) on delete cascade,
  member_id uuid not null references public.members(id) on delete restrict,
  client_upload_key text not null,
  drive_file_id text not null unique,
  drive_folder_id text not null,
  file_name text not null,
  mime_type text not null default 'application/octet-stream',
  file_size_bytes bigint not null check (file_size_bytes > 0),
  drive_web_url text not null,
  submitted_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (task_id, member_id),
  unique (task_id, client_upload_key)
);

create index if not exists idx_submissions_member on public.submissions(member_id);

-- 5. Ortak Alan (takvim, duyurular, şartnameler, eğitim kaynakları, haftalık PDF arşivi)
create table if not exists public.shared_items (
  id uuid primary key default gen_random_uuid(),
  category text not null check (category in ('calendar', 'announcement', 'spec', 'training', 'weekly_pdf')),
  title text not null check (char_length(trim(title)) between 2 and 160),
  summary text not null default '',
  event_label text,
  external_url text,
  pinned boolean not null default false,
  created_by uuid references public.members(id) on delete set null,
  created_at timestamptz not null default now()
);

create index if not exists idx_shared_items_created_by on public.shared_items(created_by);

-- Tablo yetkileri: anon erişimi tamamen kapalıdır; yalnızca giriş yapmış (authenticated) rol RLS altında erişebilir
revoke all on table public.members from public, anon;
revoke all on table public.portal_runtime_settings from public, anon;
revoke all on table public.tasks from public, anon;
revoke all on table public.submissions from public, anon;
revoke all on table public.shared_items from public, anon;

grant select, insert, update on table public.members to authenticated;
grant select, insert, update on table public.portal_runtime_settings to authenticated;
grant select, insert, update, delete on table public.tasks to authenticated;
grant select on table public.submissions to authenticated;
grant select, insert, update, delete on table public.shared_items to authenticated;

-- Güvenlik yardımcı işlevleri (SECURITY DEFINER, sabit search_path)
create or replace function public.current_active_member_id()
returns uuid
language sql
stable
security definer
set search_path = public
as $$
  select id
  from public.members
  where user_id = (select auth.uid())
    and status = 'active'
  limit 1;
$$;

create or replace function public.is_active_member()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.members
    where user_id = (select auth.uid())
      and status = 'active'
  );
$$;

create or replace function public.is_active_captain()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.members
    where user_id = (select auth.uid())
      and status = 'active'
      and role = 'captain'
  );
$$;

-- RLS Etkinleştirme
alter table public.members enable row level security;
alter table public.members force row level security;

alter table public.portal_runtime_settings enable row level security;
alter table public.portal_runtime_settings force row level security;

alter table public.tasks enable row level security;
alter table public.tasks force row level security;

alter table public.submissions enable row level security;
alter table public.submissions force row level security;

alter table public.shared_items enable row level security;
alter table public.shared_items force row level security;

-- RLS Kuralları: members
create policy members_select_captain
  on public.members for select
  to authenticated
  using (public.is_active_captain());

create policy members_insert_captain
  on public.members for insert
  to authenticated
  with check (public.is_active_captain());

create policy members_update_captain
  on public.members for update
  to authenticated
  using (public.is_active_captain())
  with check (public.is_active_captain());

-- RLS Kuralları: portal_runtime_settings (yalnızca aktif onaylı üyelere açık)
create policy runtime_settings_select_active
  on public.portal_runtime_settings for select
  to authenticated
  using (public.is_active_member());

create policy runtime_settings_insert_captain
  on public.portal_runtime_settings for insert
  to authenticated
  with check (public.is_active_captain());

create policy runtime_settings_update_captain
  on public.portal_runtime_settings for update
  to authenticated
  using (public.is_active_captain())
  with check (public.is_active_captain());

-- RLS Kuralları: tasks (kaptan tümünü yönetir; aktif üye yalnızca kendine atanmış yayımlanan görevleri görür)
create policy tasks_select_policy
  on public.tasks for select
  to authenticated
  using (
    public.is_active_captain()
    or (
      public.is_active_member()
      and published = true
      and assignee_id = public.current_active_member_id()
    )
  );

create policy tasks_insert_captain
  on public.tasks for insert
  to authenticated
  with check (public.is_active_captain());

create policy tasks_update_captain
  on public.tasks for update
  to authenticated
  using (public.is_active_captain())
  with check (public.is_active_captain());

create policy tasks_delete_captain
  on public.tasks for delete
  to authenticated
  using (public.is_active_captain());

-- RLS Kuralları: submissions (kaptan tüm teslimleri görür; aktif üye yalnızca kendi teslimlerini görür)
create policy submissions_select_policy
  on public.submissions for select
  to authenticated
  using (
    public.is_active_captain()
    or (
      public.is_active_member()
      and member_id = public.current_active_member_id()
    )
  );

-- RLS Kuralları: shared_items (Ortak Alan yalnızca aktif onaylı üyelere açıktır; onaysız/pasif hesap erişemez)
create policy shared_items_select_active
  on public.shared_items for select
  to authenticated
  using (public.is_active_member());

create policy shared_items_insert_captain
  on public.shared_items for insert
  to authenticated
  with check (public.is_active_captain());

create policy shared_items_update_captain
  on public.shared_items for update
  to authenticated
  using (public.is_active_captain())
  with check (public.is_active_captain());

create policy shared_items_delete_captain
  on public.shared_items for delete
  to authenticated
  using (public.is_active_captain());

-- Oturum eşleştirme ve profil bağlama RPC:
create or replace function public.get_my_portal_context()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := (select auth.uid());
  v_email text := lower(trim(coalesce((select auth.jwt()) ->> 'email', '')));
  v_name text := coalesce(
    nullif(trim((select auth.jwt()) -> 'user_metadata' ->> 'full_name'), ''),
    split_part(v_email, '@', 1),
    'Üye Adayı'
  );
  v_member public.members%rowtype;
  v_settings public.portal_runtime_settings%rowtype;
begin
  if v_uid is null or v_email = '' then
    raise exception 'Oturum doğrulanamadı.' using errcode = '42501';
  end if;

  select * into v_member
  from public.members
  where user_id = v_uid or email = v_email
  limit 1;

  if not found then
    insert into public.members (user_id, email, display_name, role, status)
    values (v_uid, v_email, left(v_name, 80), 'member', 'pending')
    returning * into v_member;
  elsif v_member.user_id is null then
    update public.members
    set user_id = v_uid,
        updated_at = now()
    where id = v_member.id
    returning * into v_member;
  end if;

  if v_member.status <> 'active' then
    return jsonb_build_object(
      'authenticated', true,
      'status', v_member.status,
      'email', v_member.email,
      'displayName', v_member.display_name
    );
  end if;

  select * into v_settings
  from public.portal_runtime_settings
  where id = 1;

  return jsonb_build_object(
    'authenticated', true,
    'status', v_member.status,
    'member', jsonb_build_object(
      'id', v_member.id,
      'email', v_member.email,
      'displayName', v_member.display_name,
      'subteam', v_member.subteam,
      'role', v_member.role,
      'driveFolderId', v_member.drive_folder_id,
      'driveFolderLabel', v_member.drive_folder_label,
      'pickerBoundAt', v_member.picker_bound_at
    ),
    'driveConfig', jsonb_build_object(
      'clientId', coalesce(v_settings.google_client_id, ''),
      'projectNumber', coalesce(v_settings.google_project_number, ''),
      'pickerKey', coalesce(v_settings.google_picker_key, ''),
      'sandboxParentId', v_settings.submissions_root_folder_id,
      'currentWeekCode', coalesce(v_settings.current_week_code, '2026-W50')
    )
  );
end;
$$;

-- Google Picker ile bağlanan klasörün kaptan tarafından atanan klasörle birebir aynı olduğunu doğrular
create or replace function public.bind_my_picker_folder(p_selected_folder_id text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := (select auth.uid());
  v_member public.members%rowtype;
begin
  if v_uid is null then
    raise exception 'Oturum doğrulanamadı.' using errcode = '42501';
  end if;

  select * into v_member
  from public.members
  where user_id = v_uid
    and status = 'active'
  limit 1;

  if not found then
    raise exception 'Aktif üyelik doğrulanamadı.' using errcode = '42501';
  end if;

  if v_member.drive_folder_id is null or trim(v_member.drive_folder_id) = '' then
    raise exception 'Henüz kişisel Drive teslim klasörü tanımlanmamış. Kaptan ile iletişime geç.' using errcode = '42501';
  end if;

  if trim(coalesce(p_selected_folder_id, '')) <> v_member.drive_folder_id then
    raise exception 'Atanmış teslim klasörünü seç.' using errcode = '42501';
  end if;

  update public.members
  set picker_bound_at = now(),
      updated_at = now()
  where id = v_member.id
  returning * into v_member;

  return jsonb_build_object(
    'bound', true,
    'pickerBoundAt', v_member.picker_bound_at
  );
end;
$$;

-- Doğrulanmış teslimi tekilleştirerek (idempotent) kaydeden sunucu işlevi
create or replace function public.record_verified_submission(
  p_task_id uuid,
  p_client_upload_key text,
  p_drive_file_id text,
  p_drive_folder_id text,
  p_file_name text,
  p_mime_type text,
  p_file_size_bytes bigint
)
returns public.submissions
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := (select auth.uid());
  v_member public.members%rowtype;
  v_task public.tasks%rowtype;
  v_submission public.submissions%rowtype;
  v_url text;
begin
  if v_uid is null then
    raise exception 'Oturum doğrulanamadı.' using errcode = '42501';
  end if;

  select * into v_member
  from public.members
  where user_id = v_uid
    and status = 'active'
  limit 1;

  if not found then
    raise exception 'Aktif üyelik doğrulanamadı.' using errcode = '42501';
  end if;

  if v_member.drive_folder_id is null or trim(p_drive_folder_id) <> v_member.drive_folder_id then
    raise exception 'Hedef Drive klasörü üye klasörüyle eşleşmiyor.' using errcode = '42501';
  end if;

  select * into v_task
  from public.tasks
  where id = p_task_id
    and published = true
  limit 1;

  if not found or v_task.assignee_id <> v_member.id then
    raise exception 'Bu görev hesabına atanmamış.' using errcode = '42501';
  end if;

  if trim(coalesce(p_drive_file_id, '')) = '' or coalesce(p_file_size_bytes, 0) <= 0 then
    raise exception 'Geçerli bir Drive dosyası doğrulanmadı.' using errcode = '22023';
  end if;

  v_url := 'https://drive.google.com/file/d/' || trim(p_drive_file_id) || '/view';

  insert into public.submissions (
    task_id,
    member_id,
    client_upload_key,
    drive_file_id,
    drive_folder_id,
    file_name,
    mime_type,
    file_size_bytes,
    drive_web_url,
    submitted_at,
    updated_at
  )
  values (
    v_task.id,
    v_member.id,
    trim(p_client_upload_key),
    trim(p_drive_file_id),
    v_member.drive_folder_id,
    trim(p_file_name),
    coalesce(nullif(trim(p_mime_type), ''), 'application/octet-stream'),
    p_file_size_bytes,
    v_url,
    now(),
    now()
  )
  on conflict (task_id, member_id)
  do update set
    client_upload_key = excluded.client_upload_key,
    drive_file_id = excluded.drive_file_id,
    drive_folder_id = excluded.drive_folder_id,
    file_name = excluded.file_name,
    mime_type = excluded.mime_type,
    file_size_bytes = excluded.file_size_bytes,
    drive_web_url = excluded.drive_web_url,
    submitted_at = case
      when public.submissions.client_upload_key = excluded.client_upload_key
        or public.submissions.drive_file_id = excluded.drive_file_id
      then public.submissions.submitted_at
      else now()
    end,
    updated_at = now()
  returning * into v_submission;

  return v_submission;
end;
$$;

-- SECURITY DEFINER işlevlerinde PUBLIC ve anon çalıştırma iznini kaldır; yalnız authenticated rolüne aç
revoke all on function public.current_active_member_id() from public, anon;
revoke all on function public.is_active_member() from public, anon;
revoke all on function public.is_active_captain() from public, anon;
revoke all on function public.get_my_portal_context() from public, anon;
revoke all on function public.bind_my_picker_folder(text) from public, anon;
revoke all on function public.record_verified_submission(uuid, text, text, text, text, text, bigint) from public, anon;

grant execute on function public.current_active_member_id() to authenticated;
grant execute on function public.is_active_member() to authenticated;
grant execute on function public.is_active_captain() to authenticated;
grant execute on function public.get_my_portal_context() to authenticated;
grant execute on function public.bind_my_picker_folder(text) to authenticated;
grant execute on function public.record_verified_submission(uuid, text, text, text, text, text, bigint) to authenticated;
