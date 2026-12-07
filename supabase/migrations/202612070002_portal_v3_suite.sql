-- CORE Roket 2027 Takım Portalı v3 · Faz 1 + Faz 2 + Faz 3 Tam Şema ve RLS
-- Tüm yeni tablolarda ENABLE + FORCE ROW LEVEL SECURITY, FK indeksleri ve SECURITY DEFINER set search_path = public uygulanır.

-- ============================================================================
-- PARÇA 1: Görev Kodları, Kriter Kontrol Listesi ve Teslim Sürüm Geçmişi
-- ============================================================================

alter table public.tasks
  add column if not exists task_code text,
  add column if not exists checklist jsonb not null default '[]'::jsonb;

with numbered as (
  select
    id,
    row_number() over (order by created_at asc, id asc) as rn,
    upper(left(regexp_replace(coalesce(subteam_tag, 'CORE'), '[^A-Za-z0-9]', '', 'g'), 3)) as prefix
  from public.tasks
  where task_code is null or trim(task_code) = ''
)
update public.tasks t
set task_code = coalesce(nullif(n.prefix, ''), 'COR') || '-' || lpad(n.rn::text, 2, '0')
from numbered n
where t.id = n.id;

alter table public.submissions
  add column if not exists version_number integer not null default 1,
  add column if not exists checklist_results jsonb not null default '[]'::jsonb;

create table if not exists public.submission_versions (
  id uuid primary key default gen_random_uuid(),
  submission_id uuid not null references public.submissions(id) on delete cascade,
  task_id uuid not null references public.tasks(id) on delete cascade,
  member_id uuid not null references public.members(id) on delete restrict,
  version_number integer not null check (version_number > 0),
  drive_file_id text not null,
  file_name text not null,
  file_size_bytes bigint not null check (file_size_bytes > 0),
  drive_web_url text not null,
  member_note text not null default '',
  review_status text not null default 'submitted' check (review_status in ('submitted', 'approved', 'revision_requested')),
  review_note text not null default '',
  submitted_at timestamptz not null default now(),
  unique (submission_id, version_number)
);

create index if not exists idx_sub_versions_submission on public.submission_versions(submission_id, version_number desc);
create index if not exists idx_sub_versions_task_member on public.submission_versions(task_id, member_id);

revoke all on table public.submission_versions from public, anon;
grant select on table public.submission_versions to authenticated;

alter table public.submission_versions enable row level security;
alter table public.submission_versions force row level security;

do $do$
begin
  if not exists (
    select 1 from pg_policies where schemaname = 'public' and tablename = 'submission_versions' and policyname = 'submission_versions_select_policy'
  ) then
    create policy submission_versions_select_policy
      on public.submission_versions for select
      to authenticated
      using (
        public.is_active_captain()
        or (public.is_active_member() and member_id = public.current_active_member_id())
      );
  end if;
end $do$;

insert into public.submission_versions (
  submission_id, task_id, member_id, version_number, drive_file_id,
  file_name, file_size_bytes, drive_web_url, member_note, review_status, review_note, submitted_at
)
select
  s.id, s.task_id, s.member_id, coalesce(s.version_number, 1), s.drive_file_id,
  s.file_name, s.file_size_bytes, s.drive_web_url, coalesce(s.member_note, ''),
  coalesce(s.review_status, 'submitted'), coalesce(s.review_note, ''), s.submitted_at
from public.submissions s
where not exists (
  select 1 from public.submission_versions sv where sv.submission_id = s.id
);

create or replace function public.record_verified_submission(
  p_task_id uuid,
  p_client_upload_key text,
  p_drive_file_id text,
  p_drive_folder_id text,
  p_file_name text,
  p_mime_type text,
  p_file_size_bytes bigint,
  p_member_note text
)
returns public.submissions
language plpgsql
security definer
set search_path = public
as $fn$
declare
  v_uid uuid := (select auth.uid());
  v_member public.members%rowtype;
  v_task public.tasks%rowtype;
  v_submission public.submissions%rowtype;
  v_url text;
  v_clean_note text := left(trim(coalesce(p_member_note, '')), 500);
  v_is_retry boolean := false;
begin
  if v_uid is null then
    raise exception 'Oturum doğrulanamadı.' using errcode = '42501';
  end if;

  select * into v_member from public.members where user_id = v_uid and status = 'active' limit 1;
  if not found then
    raise exception 'Aktif üyelik doğrulanamadı.' using errcode = '42501';
  end if;

  if v_member.drive_folder_id is null or trim(p_drive_folder_id) <> v_member.drive_folder_id then
    raise exception 'Hedef Drive klasörü üye klasörüyle eşleşmiyor.' using errcode = '42501';
  end if;

  select * into v_task from public.tasks where id = p_task_id and published = true limit 1;
  if not found or v_task.assignee_id <> v_member.id then
    raise exception 'Bu görev hesabına atanmamış.' using errcode = '42501';
  end if;

  if trim(coalesce(p_drive_file_id, '')) = '' or coalesce(p_file_size_bytes, 0) <= 0 then
    raise exception 'Geçerli bir Drive dosyası doğrulanmadı.' using errcode = '22023';
  end if;

  v_url := 'https://drive.google.com/file/d/' || trim(p_drive_file_id) || '/view';

  select exists (
    select 1 from public.submissions s
    where s.task_id = v_task.id
      and s.member_id = v_member.id
      and (s.client_upload_key = trim(p_client_upload_key) or s.drive_file_id = trim(p_drive_file_id))
  ) into v_is_retry;

  insert into public.submissions (
    task_id, member_id, client_upload_key, drive_file_id, drive_folder_id,
    file_name, mime_type, file_size_bytes, drive_web_url, member_note,
    review_status, review_note, reviewed_at, reviewed_by, version_number, submitted_at, updated_at
  )
  values (
    v_task.id, v_member.id, trim(p_client_upload_key), trim(p_drive_file_id), v_member.drive_folder_id,
    trim(p_file_name), coalesce(nullif(trim(p_mime_type), ''), 'application/octet-stream'),
    p_file_size_bytes, v_url, v_clean_note,
    'submitted', '', null, null, 1, now(), now()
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
    member_note = case when v_is_retry then coalesce(nullif(v_clean_note, ''), public.submissions.member_note) else v_clean_note end,
    review_status = case when v_is_retry then public.submissions.review_status else 'submitted' end,
    review_note = case when v_is_retry then public.submissions.review_note else '' end,
    reviewed_at = case when v_is_retry then public.submissions.reviewed_at else null end,
    reviewed_by = case when v_is_retry then public.submissions.reviewed_by else null end,
    version_number = case when v_is_retry then public.submissions.version_number else public.submissions.version_number + 1 end,
    submitted_at = case when v_is_retry then public.submissions.submitted_at else now() end,
    updated_at = now()
  returning * into v_submission;

  insert into public.submission_versions (
    submission_id, task_id, member_id, version_number, drive_file_id,
    file_name, file_size_bytes, drive_web_url, member_note, review_status, review_note, submitted_at
  )
  values (
    v_submission.id, v_submission.task_id, v_submission.member_id, v_submission.version_number,
    v_submission.drive_file_id, v_submission.file_name, v_submission.file_size_bytes, v_submission.drive_web_url,
    v_submission.member_note, v_submission.review_status, v_submission.review_note, v_submission.submitted_at
  )
  on conflict (submission_id, version_number) do nothing;

  return v_submission;
end;
$fn$;

create or replace function public.review_submission_v2(
  p_submission_id uuid,
  p_review_status text,
  p_review_note text,
  p_checklist_results jsonb
)
returns public.submissions
language plpgsql
security definer
set search_path = public
as $fn$
declare
  v_captain_id uuid;
  v_updated public.submissions%rowtype;
begin
  if not public.is_active_captain() then
    raise exception 'Bu işlem yalnızca aktif takım kaptanı yetkisine açıktır.' using errcode = '42501';
  end if;

  if p_review_status not in ('submitted', 'approved', 'revision_requested') then
    raise exception 'Geçersiz inceleme durumu.' using errcode = '22023';
  end if;

  v_captain_id := public.current_active_member_id();

  update public.submissions
  set review_status = p_review_status,
      review_note = left(trim(coalesce(p_review_note, '')), 500),
      checklist_results = coalesce(p_checklist_results, checklist_results),
      reviewed_at = case when p_review_status = 'submitted' then null else now() end,
      reviewed_by = case when p_review_status = 'submitted' then null else v_captain_id end,
      updated_at = now()
  where id = p_submission_id
  returning * into v_updated;

  if not found then
    raise exception 'Teslim kaydı bulunamadı.' using errcode = 'P0002';
  end if;

  update public.submission_versions
  set review_status = v_updated.review_status,
      review_note = v_updated.review_note
  where submission_id = v_updated.id
    and version_number = v_updated.version_number;

  return v_updated;
end;
$fn$;

revoke all on function public.record_verified_submission(uuid, text, text, text, text, text, bigint, text) from public, anon;
revoke all on function public.review_submission_v2(uuid, text, text, jsonb) from public, anon;
grant execute on function public.record_verified_submission(uuid, text, text, text, text, text, bigint, text) to authenticated;
grant execute on function public.review_submission_v2(uuid, text, text, jsonb) to authenticated;

-- ============================================================================
-- PARÇA 2: Portal İçi Gelen Kutusu (Inbox) ve Haftalık Döngü Devri (Rollover)
-- ============================================================================

create table if not exists public.inbox_events (
  id uuid primary key default gen_random_uuid(),
  recipient_id uuid not null references public.members(id) on delete cascade,
  actor_name text not null default 'Portal',
  event_type text not null,
  title text not null,
  body text not null default '',
  target_tab text not null default 'my-tasks',
  target_id text,
  is_read boolean not null default false,
  created_at timestamptz not null default now()
);

create index if not exists idx_inbox_recipient_created on public.inbox_events(recipient_id, is_read, created_at desc);

revoke all on table public.inbox_events from public, anon;
grant select, update on table public.inbox_events to authenticated;

alter table public.inbox_events enable row level security;
alter table public.inbox_events force row level security;

do $do$
begin
  if not exists (select 1 from pg_policies where schemaname='public' and tablename='inbox_events' and policyname='inbox_select_own') then
    create policy inbox_select_own on public.inbox_events for select to authenticated
      using (public.is_active_member() and recipient_id = public.current_active_member_id());
  end if;
  if not exists (select 1 from pg_policies where schemaname='public' and tablename='inbox_events' and policyname='inbox_update_own') then
    create policy inbox_update_own on public.inbox_events for update to authenticated
      using (public.is_active_member() and recipient_id = public.current_active_member_id())
      with check (public.is_active_member() and recipient_id = public.current_active_member_id());
  end if;
end $do$;

create or replace function public.push_inbox_event(
  p_recipient_id uuid,
  p_event_type text,
  p_title text,
  p_body text,
  p_target_tab text,
  p_target_id text
)
returns public.inbox_events
language plpgsql
security definer
set search_path = public
as $fn$
declare
  v_uid uuid := (select auth.uid());
  v_actor public.members%rowtype;
  v_created public.inbox_events%rowtype;
begin
  if v_uid is null then
    raise exception 'Oturum doğrulanamadı.' using errcode = '42501';
  end if;
  select * into v_actor from public.members where user_id = v_uid and status = 'active' limit 1;
  if not found then
    raise exception 'Aktif üyelik doğrulanamadı.' using errcode = '42501';
  end if;

  insert into public.inbox_events (recipient_id, actor_name, event_type, title, body, target_tab, target_id)
  values (
    p_recipient_id,
    v_actor.display_name,
    coalesce(nullif(trim(p_event_type), ''), 'info'),
    left(trim(coalesce(p_title, 'Güncelleme')), 180),
    left(trim(coalesce(p_body, '')), 500),
    coalesce(nullif(trim(p_target_tab), ''), 'my-tasks'),
    p_target_id
  )
  returning * into v_created;

  return v_created;
end;
$fn$;

create or replace function public.mark_inbox_read(p_event_id uuid)
returns boolean
language plpgsql
security definer
set search_path = public
as $fn$
declare
  v_me uuid := public.current_active_member_id();
begin
  if v_me is null then
    raise exception 'Aktif üyelik doğrulanamadı.' using errcode = '42501';
  end if;
  update public.inbox_events set is_read = true where id = p_event_id and recipient_id = v_me;
  return true;
end;
$fn$;

create or replace function public.mark_all_inbox_read()
returns integer
language plpgsql
security definer
set search_path = public
as $fn$
declare
  v_me uuid := public.current_active_member_id();
  v_cnt integer := 0;
begin
  if v_me is null then
    raise exception 'Aktif üyelik doğrulanamadı.' using errcode = '42501';
  end if;
  update public.inbox_events set is_read = true where recipient_id = v_me and is_read = false;
  get diagnostics v_cnt = row_count;
  return v_cnt;
end;
$fn$;

create or replace function public.rollover_incomplete_tasks(
  p_from_week text,
  p_to_week text,
  p_to_week_label text,
  p_days_shift integer
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $fn$
declare
  v_cnt integer := 0;
begin
  if not public.is_active_captain() then
    raise exception 'Yalnızca takım kaptanı görev devri yapabilir.' using errcode = '42501';
  end if;

  update public.tasks t
  set week_code = trim(p_to_week),
      week_label = trim(p_to_week_label),
      due_date = t.due_date + coalesce(p_days_shift, 7),
      updated_at = now()
  where t.week_code = trim(p_from_week)
    and t.published = true
    and not exists (
      select 1 from public.submissions s
      where s.task_id = t.id
        and s.member_id = t.assignee_id
        and s.review_status in ('submitted', 'approved')
    );

  get diagnostics v_cnt = row_count;
  return jsonb_build_object('movedCount', v_cnt, 'toWeek', trim(p_to_week));
end;
$fn$;

revoke all on function public.push_inbox_event(uuid, text, text, text, text, text) from public, anon;
revoke all on function public.mark_inbox_read(uuid) from public, anon;
revoke all on function public.mark_all_inbox_read() from public, anon;
revoke all on function public.rollover_incomplete_tasks(text, text, text, integer) from public, anon;

grant execute on function public.push_inbox_event(uuid, text, text, text, text, text) to authenticated;
grant execute on function public.mark_inbox_read(uuid) to authenticated;
grant execute on function public.mark_all_inbox_read() to authenticated;
grant execute on function public.rollover_incomplete_tasks(text, text, text, integer) to authenticated;

-- ============================================================================
-- PARÇA 3: TEKNOFEST Yarışma Kapıları (ÖTR/KTR/AHR/Saha) + Oryantasyon
-- ============================================================================

create table if not exists public.gate_checklists (
  id uuid primary key default gen_random_uuid(),
  gate_code text not null check (gate_code in ('otr', 'ktr', 'ahr', 'field')),
  title text not null check (char_length(trim(title)) between 2 and 200),
  subteam text not null default 'Genel',
  status text not null default 'not_started' check (status in ('not_started', 'in_progress', 'verified')),
  evidence_url text,
  notes text not null default '',
  sort_order integer not null default 0,
  updated_at timestamptz not null default now()
);

create index if not exists idx_gate_checklists_gate_order on public.gate_checklists(gate_code, sort_order asc);

revoke all on table public.gate_checklists from public, anon;
grant select, insert, update, delete on table public.gate_checklists to authenticated;

alter table public.gate_checklists enable row level security;
alter table public.gate_checklists force row level security;

do $do$
begin
  if not exists (select 1 from pg_policies where schemaname='public' and tablename='gate_checklists' and policyname='gate_select_active') then
    create policy gate_select_active on public.gate_checklists for select to authenticated using (public.is_active_member());
  end if;
  if not exists (select 1 from pg_policies where schemaname='public' and tablename='gate_checklists' and policyname='gate_update_active') then
    create policy gate_update_active on public.gate_checklists for update to authenticated using (public.is_active_member()) with check (public.is_active_member());
  end if;
  if not exists (select 1 from pg_policies where schemaname='public' and tablename='gate_checklists' and policyname='gate_insert_captain') then
    create policy gate_insert_captain on public.gate_checklists for insert to authenticated with check (public.is_active_captain());
  end if;
  if not exists (select 1 from pg_policies where schemaname='public' and tablename='gate_checklists' and policyname='gate_delete_captain') then
    create policy gate_delete_captain on public.gate_checklists for delete to authenticated using (public.is_active_captain());
  end if;
end $do$;

insert into public.gate_checklists (id, gate_code, title, subteam, status, notes, sort_order) values
  ('e1111111-1111-4111-8111-111111111101', 'otr', 'Genel sistem mimarisi, boy/çap ve motor seçimi', 'Yönetim', 'verified', 'ÖTR taslak parametreleri belirlendi.', 1),
  ('e1111111-1111-4111-8111-111111111102', 'otr', 'OpenRocket irtifa ve stabilite (1.5–2 cal) simülasyonu', 'Aerodinamik', 'in_progress', 'Kanatçık geometrisi optimize ediliyor.', 2),
  ('e1111111-1111-4111-8111-111111111103', 'otr', 'Çift kademeli kurtarma ve ayrılma senaryosu', 'Kurtarma', 'not_started', '', 3),
  ('e1111111-1111-4111-8111-111111111104', 'otr', 'Aviyonik blok diyagram ve link bütçesi özeti', 'Aviyonik', 'in_progress', '', 4),
  ('e1111111-1111-4111-8111-111111111105', 'ktr', 'ANSYS / SolidWorks mukavemet ve burkulma analizleri', 'Yapısal', 'not_started', '', 1),
  ('e1111111-1111-4111-8111-111111111106', 'ktr', 'Çift yedekli uçuş bilgisayarı PCB şeması ve üretimi', 'Aviyonik', 'not_started', '', 2),
  ('e1111111-1111-4111-8111-111111111107', 'ktr', 'Kurtarma fırlatma yer testi ve video kaydı', 'Kurtarma', 'not_started', '', 3),
  ('e1111111-1111-4111-8111-111111111108', 'ktr', 'Nihai CG / CP ve ağırlık bütçesi doğrulaması', 'Yapısal', 'not_started', '', 4),
  ('e1111111-1111-4111-8111-111111111109', 'ahr', 'Tam roket mekanik entegrasyon provası', 'Yapısal', 'not_started', '', 1),
  ('e1111111-1111-4111-8111-111111111110', 'ahr', 'Uzun menzil yer istasyonu telemetri doğrulaması', 'Aviyonik', 'not_started', '', 2),
  ('e1111111-1111-4111-8111-111111111111', 'ahr', 'Yedek parça ve saha çantası tam listesi', 'Yönetim', 'not_started', '', 3),
  ('e1111111-1111-4111-8111-111111111112', 'field', 'Emniyet pinleri ve kurtarma devresi süreklilik kontrolü', 'Aviyonik', 'not_started', '', 1),
  ('e1111111-1111-4111-8111-111111111113', 'field', 'Paraşüt katlama ve şok kordonu düğüm denetimi', 'Kurtarma', 'not_started', '', 2),
  ('e1111111-1111-4111-8111-111111111114', 'field', 'Motor yuvası ve rampa rayı kılavuz kontrolü', 'İtki', 'not_started', '', 3)
on conflict (id) do nothing;

create table if not exists public.onboarding_progress (
  member_id uuid not null references public.members(id) on delete cascade,
  step_key text not null check (char_length(trim(step_key)) between 2 and 60),
  completed_at timestamptz not null default now(),
  primary key (member_id, step_key)
);

revoke all on table public.onboarding_progress from public, anon;
grant select, insert, delete on table public.onboarding_progress to authenticated;

alter table public.onboarding_progress enable row level security;
alter table public.onboarding_progress force row level security;

do $do$
begin
  if not exists (select 1 from pg_policies where schemaname='public' and tablename='onboarding_progress' and policyname='onboard_select') then
    create policy onboard_select on public.onboarding_progress for select to authenticated
      using (public.is_active_captain() or (public.is_active_member() and member_id = public.current_active_member_id()));
  end if;
  if not exists (select 1 from pg_policies where schemaname='public' and tablename='onboarding_progress' and policyname='onboard_insert_own') then
    create policy onboard_insert_own on public.onboarding_progress for insert to authenticated
      with check (public.is_active_member() and member_id = public.current_active_member_id());
  end if;
  if not exists (select 1 from pg_policies where schemaname='public' and tablename='onboarding_progress' and policyname='onboard_delete_own') then
    create policy onboard_delete_own on public.onboarding_progress for delete to authenticated
      using (public.is_active_member() and member_id = public.current_active_member_id());
  end if;
end $do$;

-- ============================================================================
-- PARÇA 4: Kütle Bütçesi & BOM, Test Kayıtları ve Risk Matrisi (FMEA)
-- ============================================================================

create table if not exists public.bom_items (
  id uuid primary key default gen_random_uuid(),
  subsystem text not null default 'Genel',
  part_name text not null check (char_length(trim(part_name)) between 2 and 140),
  part_type text not null default 'cots' check (part_type in ('cots', 'srad')),
  quantity integer not null default 1 check (quantity > 0),
  unit_mass_g numeric(10,2) not null default 0 check (unit_mass_g >= 0),
  unit_cost_try numeric(12,2) not null default 0 check (unit_cost_try >= 0),
  procurement_status text not null default 'planned' check (procurement_status in ('planned', 'ordered', 'received', 'manufactured')),
  revision text not null default 'Rev A',
  supplier_url text,
  notes text not null default '',
  updated_at timestamptz not null default now()
);

create index if not exists idx_bom_items_subsystem on public.bom_items(subsystem);

revoke all on table public.bom_items from public, anon;
grant select, insert, update, delete on table public.bom_items to authenticated;

alter table public.bom_items enable row level security;
alter table public.bom_items force row level security;

do $do$
begin
  if not exists (select 1 from pg_policies where schemaname='public' and tablename='bom_items' and policyname='bom_select_active') then
    create policy bom_select_active on public.bom_items for select to authenticated using (public.is_active_member());
  end if;
  if not exists (select 1 from pg_policies where schemaname='public' and tablename='bom_items' and policyname='bom_insert_active') then
    create policy bom_insert_active on public.bom_items for insert to authenticated with check (public.is_active_member());
  end if;
  if not exists (select 1 from pg_policies where schemaname='public' and tablename='bom_items' and policyname='bom_update_active') then
    create policy bom_update_active on public.bom_items for update to authenticated using (public.is_active_member()) with check (public.is_active_member());
  end if;
  if not exists (select 1 from pg_policies where schemaname='public' and tablename='bom_items' and policyname='bom_delete_captain') then
    create policy bom_delete_captain on public.bom_items for delete to authenticated using (public.is_active_captain());
  end if;
end $do$;

create table if not exists public.test_logs (
  id uuid primary key default gen_random_uuid(),
  title text not null check (char_length(trim(title)) between 2 and 160),
  subsystem text not null default 'Genel',
  test_date date not null,
  result text not null default 'planned' check (result in ('planned', 'passed', 'partial', 'failed')),
  summary text not null default '',
  evidence_url text,
  created_at timestamptz not null default now()
);

create index if not exists idx_test_logs_date on public.test_logs(test_date desc);

revoke all on table public.test_logs from public, anon;
grant select, insert, update, delete on table public.test_logs to authenticated;

alter table public.test_logs enable row level security;
alter table public.test_logs force row level security;

do $do$
begin
  if not exists (select 1 from pg_policies where schemaname='public' and tablename='test_logs' and policyname='test_select_active') then
    create policy test_select_active on public.test_logs for select to authenticated using (public.is_active_member());
  end if;
  if not exists (select 1 from pg_policies where schemaname='public' and tablename='test_logs' and policyname='test_insert_active') then
    create policy test_insert_active on public.test_logs for insert to authenticated with check (public.is_active_member());
  end if;
  if not exists (select 1 from pg_policies where schemaname='public' and tablename='test_logs' and policyname='test_update_active') then
    create policy test_update_active on public.test_logs for update to authenticated using (public.is_active_member()) with check (public.is_active_member());
  end if;
  if not exists (select 1 from pg_policies where schemaname='public' and tablename='test_logs' and policyname='test_delete_captain') then
    create policy test_delete_captain on public.test_logs for delete to authenticated using (public.is_active_captain());
  end if;
end $do$;

create table if not exists public.risk_items (
  id uuid primary key default gen_random_uuid(),
  title text not null check (char_length(trim(title)) between 2 and 160),
  subsystem text not null default 'Genel',
  likelihood integer not null default 2 check (likelihood between 1 and 5),
  impact integer not null default 3 check (impact between 1 and 5),
  mitigation text not null default '',
  status text not null default 'open' check (status in ('open', 'mitigated', 'closed')),
  updated_at timestamptz not null default now()
);

revoke all on table public.risk_items from public, anon;
grant select, insert, update, delete on table public.risk_items to authenticated;

alter table public.risk_items enable row level security;
alter table public.risk_items force row level security;

do $do$
begin
  if not exists (select 1 from pg_policies where schemaname='public' and tablename='risk_items' and policyname='risk_select_active') then
    create policy risk_select_active on public.risk_items for select to authenticated using (public.is_active_member());
  end if;
  if not exists (select 1 from pg_policies where schemaname='public' and tablename='risk_items' and policyname='risk_insert_active') then
    create policy risk_insert_active on public.risk_items for insert to authenticated with check (public.is_active_member());
  end if;
  if not exists (select 1 from pg_policies where schemaname='public' and tablename='risk_items' and policyname='risk_update_active') then
    create policy risk_update_active on public.risk_items for update to authenticated using (public.is_active_member()) with check (public.is_active_member());
  end if;
  if not exists (select 1 from pg_policies where schemaname='public' and tablename='risk_items' and policyname='risk_delete_captain') then
    create policy risk_delete_captain on public.risk_items for delete to authenticated using (public.is_active_captain());
  end if;
end $do$;

insert into public.bom_items (id, subsystem, part_name, part_type, quantity, unit_mass_g, unit_cost_try, procurement_status, revision, notes) values
  ('f1111111-1111-4111-8111-111111111101', 'Aviyonik', 'STM32 + LoRa Uçuş Bilgisayarı PCB', 'srad', 2, 145.00, 3200.00, 'planned', 'Rev B', 'Yedekli çift kart'),
  ('f1111111-1111-4111-8111-111111111102', 'Yapısal', 'Karbon Fiber Gövde Borusu (130mm)', 'srad', 2, 1850.00, 6400.00, 'ordered', 'Rev A', 'Üst + alt gövde'),
  ('f1111111-1111-4111-8111-111111111103', 'Kurtarma', 'Ana Paraşüt (Ripstop Naylon 2.4m)', 'cots', 1, 620.00, 4100.00, 'received', 'Rev A', 'İniş hızı 6.2 m/s'),
  ('f1111111-1111-4111-8111-111111111104', 'İtki', '6061-T6 Alüminyum Motor Yuvası & Tutucu', 'srad', 1, 410.00, 2250.00, 'manufactured', 'Rev A', 'CNC işleme tamam')
on conflict (id) do nothing;

insert into public.test_logs (id, title, subsystem, test_date, result, summary) values
  ('f2222222-2222-4222-8222-222222222201', 'LoRa 868 MHz Açık Alan Menzil Testi', 'Aviyonik', '2026-12-03', 'passed', '3.2 km görüş hattında paket kaybı %1.2 altında doğrulandı.'),
  ('f2222222-2222-4222-8222-222222222202', 'Soğuk Gaz Ayrılma Mekanizması İlk Denemesi', 'Kurtarma', '2026-12-14', 'planned', 'CO2 tüpü ile burun konisi ayrılma kuvveti ölçülecek.')
on conflict (id) do nothing;

insert into public.risk_items (id, title, subsystem, likelihood, impact, mitigation, status) values
  ('f3333333-3333-4333-8333-333333333301', 'Yüksek İrtifada Telemetri Anten Polarizasyon Kaybı', 'Aviyonik', 3, 4, 'Gövde içi fiberglass pencere + yer istasyonunda dairesel polarizasyonlu yagi anten.', 'mitigated'),
  ('f3333333-3333-4333-8333-333333333302', 'Ayrılma Anında Şok Kordonu Sürtünme Hasarı', 'Kurtarma', 2, 5, 'Gövde ağzında Kevlar koruyucu kılıf ve alüminyum dudak pahı uygulaması.', 'open')
on conflict (id) do nothing;
