-- CORE Roket 2027 Takım Portalı v2 · Genişletilmiş Takım Özellikleri ve İnceleme Akışı
-- Tüm yeni tablo ve işlevler en sıkı RLS + SECURITY DEFINER + search_path kurallarıyla tanımlanır.

-- 1. Görevler tablosuna açıklama, öncelik ve alt ekip etiketi ekle
alter table public.tasks
  add column if not exists description text not null default '',
  add column if not exists priority text not null default 'normal',
  add column if not exists subteam_tag text;

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.tasks'::regclass
      and conname = 'tasks_priority_check'
  ) then
    alter table public.tasks
      add constraint tasks_priority_check check (priority in ('low', 'normal', 'high'));
  end if;
end $$;

-- 2. Teslimler tablosuna üye notu ve kaptan inceleme (onay / revizyon) alanları ekle
alter table public.submissions
  add column if not exists member_note text not null default '',
  add column if not exists review_status text not null default 'submitted',
  add column if not exists review_note text not null default '',
  add column if not exists reviewed_at timestamptz,
  add column if not exists reviewed_by uuid references public.members(id) on delete set null;

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.submissions'::regclass
      and conname = 'submissions_review_status_check'
  ) then
    alter table public.submissions
      add constraint submissions_review_status_check
      check (review_status in ('submitted', 'approved', 'revision_requested'));
  end if;
end $$;

create index if not exists idx_submissions_reviewed_by on public.submissions(reviewed_by);
create index if not exists idx_submissions_review_status on public.submissions(review_status);

-- 3. record_verified_submission: p_member_note destekli 8 parametreli sürüm (benzersiz imza)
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
as $$
declare
  v_uid uuid := (select auth.uid());
  v_member public.members%rowtype;
  v_task public.tasks%rowtype;
  v_submission public.submissions%rowtype;
  v_url text;
  v_clean_note text := left(trim(coalesce(p_member_note, '')), 500);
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
    member_note,
    review_status,
    review_note,
    reviewed_at,
    reviewed_by,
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
    v_clean_note,
    'submitted',
    '',
    null,
    null,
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
    member_note = case
      when public.submissions.client_upload_key = excluded.client_upload_key
        or public.submissions.drive_file_id = excluded.drive_file_id
      then coalesce(nullif(v_clean_note, ''), public.submissions.member_note)
      else v_clean_note
    end,
    review_status = case
      when public.submissions.client_upload_key = excluded.client_upload_key
        or public.submissions.drive_file_id = excluded.drive_file_id
      then public.submissions.review_status
      else 'submitted'
    end,
    review_note = case
      when public.submissions.client_upload_key = excluded.client_upload_key
        or public.submissions.drive_file_id = excluded.drive_file_id
      then public.submissions.review_note
      else ''
    end,
    reviewed_at = case
      when public.submissions.client_upload_key = excluded.client_upload_key
        or public.submissions.drive_file_id = excluded.drive_file_id
      then public.submissions.reviewed_at
      else null
    end,
    reviewed_by = case
      when public.submissions.client_upload_key = excluded.client_upload_key
        or public.submissions.drive_file_id = excluded.drive_file_id
      then public.submissions.reviewed_by
      else null
    end,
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

-- 4. Kaptan teslim inceleme (Onayla / Revizyon iste) RPC
create or replace function public.review_submission(
  p_submission_id uuid,
  p_review_status text,
  p_review_note text default ''
)
returns public.submissions
language plpgsql
security definer
set search_path = public
as $$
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
      reviewed_at = case when p_review_status = 'submitted' then null else now() end,
      reviewed_by = case when p_review_status = 'submitted' then null else v_captain_id end,
      updated_at = now()
  where id = p_submission_id
  returning * into v_updated;

  if not found then
    raise exception 'Teslim kaydı bulunamadı.' using errcode = 'P0002';
  end if;

  return v_updated;
end;
$$;

-- 5. Görev İçi Soru-Cevap / Yorumlar tablosu
create table if not exists public.task_comments (
  id uuid primary key default gen_random_uuid(),
  task_id uuid not null references public.tasks(id) on delete cascade,
  author_id uuid not null references public.members(id) on delete cascade,
  author_name text not null check (char_length(trim(author_name)) between 1 and 80),
  author_role text not null check (author_role in ('member', 'captain')),
  body text not null check (char_length(trim(body)) between 1 and 1000),
  created_at timestamptz not null default now()
);

create index if not exists idx_task_comments_task_created on public.task_comments(task_id, created_at asc);
create index if not exists idx_task_comments_author on public.task_comments(author_id);

revoke all on table public.task_comments from public, anon;
grant select, delete on table public.task_comments to authenticated;

alter table public.task_comments enable row level security;
alter table public.task_comments force row level security;

create policy task_comments_select_policy
  on public.task_comments for select
  to authenticated
  using (
    public.is_active_captain()
    or (
      public.is_active_member()
      and exists (
        select 1 from public.tasks t
        where t.id = task_id
          and t.published = true
          and t.assignee_id = public.current_active_member_id()
      )
    )
  );

create policy task_comments_delete_policy
  on public.task_comments for delete
  to authenticated
  using (
    public.is_active_captain()
    or (
      public.is_active_member()
      and author_id = public.current_active_member_id()
    )
  );

create or replace function public.add_task_comment(
  p_task_id uuid,
  p_body text
)
returns public.task_comments
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := (select auth.uid());
  v_member public.members%rowtype;
  v_task public.tasks%rowtype;
  v_clean_body text := left(trim(coalesce(p_body, '')), 1000);
  v_comment public.task_comments%rowtype;
begin
  if v_uid is null then
    raise exception 'Oturum doğrulanamadı.' using errcode = '42501';
  end if;

  if char_length(v_clean_body) = 0 then
    raise exception 'Yorum metni boş olamaz.' using errcode = '22023';
  end if;

  select * into v_member
  from public.members
  where user_id = v_uid
    and status = 'active'
  limit 1;

  if not found then
    raise exception 'Aktif üyelik doğrulanamadı.' using errcode = '42501';
  end if;

  select * into v_task
  from public.tasks
  where id = p_task_id
  limit 1;

  if not found then
    raise exception 'Görev bulunamadı.' using errcode = 'P0002';
  end if;

  if v_member.role <> 'captain' and (not v_task.published or v_task.assignee_id <> v_member.id) then
    raise exception 'Bu göreve yorum ekleme yetkin yok.' using errcode = '42501';
  end if;

  insert into public.task_comments (
    task_id,
    author_id,
    author_name,
    author_role,
    body
  )
  values (
    v_task.id,
    v_member.id,
    v_member.display_name,
    v_member.role,
    v_clean_body
  )
  returning * into v_comment;

  return v_comment;
end;
$$;

-- 6. Ortak Alanı genişlet: kilometre taşları, toplantı kararları, etkinlik tarihi ve alt ekip kapsamı
alter table public.shared_items
  add column if not exists event_date date,
  add column if not exists subteam_scope text not null default 'Tüm Takım',
  add column if not exists decisions jsonb not null default '[]'::jsonb,
  add column if not exists updated_at timestamptz not null default now();

do $$
declare
  v_constraint_name text;
begin
  select conname into v_constraint_name
  from pg_constraint
  where conrelid = 'public.shared_items'::regclass
    and contype = 'c'
    and pg_get_constraintdef(oid) ilike '%category%';
  if v_constraint_name is not null then
    execute format('alter table public.shared_items drop constraint %I', v_constraint_name);
  end if;
end $$;

alter table public.shared_items
  add constraint shared_items_category_check
  check (category in ('calendar', 'announcement', 'spec', 'training', 'weekly_pdf', 'meeting', 'milestone'));

create index if not exists idx_shared_items_category_date
  on public.shared_items(category, event_date asc nulls last);

-- 7. Üye Takım Rehberi RPC (yalnızca aktif üyelere isim, alt ekip ve rol döner; e-posta ve Drive ID asla dönülmez)
create or replace function public.get_team_directory()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if not public.is_active_member() then
    raise exception 'Bu listeyi görüntülemek için aktif üyelik gerekir.' using errcode = '42501';
  end if;

  return coalesce(
    (
      select jsonb_agg(
        jsonb_build_object(
          'id', m.id,
          'displayName', m.display_name,
          'subteam', m.subteam,
          'role', m.role
        )
        order by
          case when m.role = 'captain' then 0 else 1 end,
          m.subteam asc,
          m.display_name asc
      )
      from public.members m
      where m.status = 'active'
    ),
    '[]'::jsonb
  );
end;
$$;

-- 8. Aktif hafta kodunu güncelleyen kaptan RPC'si
create or replace function public.update_portal_week(p_week_code text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_clean text := trim(coalesce(p_week_code, ''));
begin
  if not public.is_active_captain() then
    raise exception 'Yalnızca takım kaptanı aktif haftayı değiştirebilir.' using errcode = '42501';
  end if;

  if char_length(v_clean) < 4 or char_length(v_clean) > 24 then
    raise exception 'Geçerli bir hafta kodu gir (ör. 2026-W50).' using errcode = '22023';
  end if;

  update public.portal_runtime_settings
  set current_week_code = v_clean,
      updated_at = now()
  where id = 1;

  return jsonb_build_object('currentWeekCode', v_clean);
end;
$$;

-- 9. SECURITY DEFINER işlev yetkileri: anon ve public tamamen kapalı
revoke all on function public.record_verified_submission(uuid, text, text, text, text, text, bigint, text) from public, anon;
revoke all on function public.review_submission(uuid, text, text) from public, anon;
revoke all on function public.add_task_comment(uuid, text) from public, anon;
revoke all on function public.get_team_directory() from public, anon;
revoke all on function public.update_portal_week(text) from public, anon;

grant execute on function public.record_verified_submission(uuid, text, text, text, text, text, bigint, text) to authenticated;
grant execute on function public.review_submission(uuid, text, text) to authenticated;
grant execute on function public.add_task_comment(uuid, text) to authenticated;
grant execute on function public.get_team_directory() to authenticated;
grant execute on function public.update_portal_week(text) to authenticated;

-- 10. Mevcut takvim test kaydını tarihle ve örnek kilometre taşı / toplantı notu ekle
update public.shared_items
set event_date = '2026-12-12',
    subteam_scope = 'Tüm Takım'
where id = 'd3333333-3333-4333-8333-333333333302'
  and event_date is null;

insert into public.shared_items (id, category, title, summary, event_label, event_date, subteam_scope, decisions, pinned, created_at)
values
  (
    'd3333333-3333-4333-8333-333333333306',
    'milestone',
    'Ön Tasarım Raporu (ÖTR) Teslimi',
    'Tüm alt ekiplerin hesaplama, CAD ve sistem mimarisi bölümlerinin birleştirilmesi.',
    '15 Şubat 2027',
    '2027-02-15',
    'Tüm Takım',
    '[]'::jsonb,
    true,
    '2026-12-06T12:00:00Z'
  ),
  (
    'd3333333-3333-4333-8333-333333333307',
    'meeting',
    'Hafta 50 Genel Koordinasyon Toplantısı',
    'Haftalık görev dağılımı ve alt sistem arayüz kararları.',
    '6 Aralık · 20:00',
    '2026-12-06',
    'Tüm Takım',
    '["Aviyonik ve kurtarma arayüz şemaları cuma akşamına kadar kesinleşecek","Haftalık çıktılar yalnızca portal üzerinden kişisel Drive klasörüne yüklenecek","ÖTR şablon başlıkları alt ekip liderlerince paylaşılacak"]'::jsonb,
    false,
    '2026-12-06T17:00:00Z'
  )
on conflict (id) do nothing;
