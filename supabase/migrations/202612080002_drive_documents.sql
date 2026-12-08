-- CORE Roket 2027 · Drive Belgeleri Merkezi Deposu (drive_documents)
-- Yalnızca aktif onaylı takım üyeleri okuyabilir; yalnızca kaptan ekleyebilir, güncelleyebilir ve silebilir.

create table if not exists public.drive_documents (
  id uuid primary key default gen_random_uuid(),
  title text not null check (char_length(trim(title)) between 2 and 200),
  description text not null default '',
  folder_path text not null default 'Genel',
  category text not null default 'other' check (
    category in (
      'spec',
      'annex',
      'template',
      'past_report',
      'training',
      'general',
      'weekly',
      'sponsor',
      'feedback',
      'other'
    )
  ),
  drive_file_id text,
  drive_url text not null check (char_length(trim(drive_url)) >= 8),
  mime_type text not null default 'application/pdf',
  file_size_bytes bigint not null default 0 check (file_size_bytes >= 0),
  gate_tags text[] not null default '{}'::text[],
  subteam_scope text not null default 'Tüm Takım',
  pinned boolean not null default false,
  sort_order integer not null default 100,
  created_by uuid references public.members(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_drive_documents_category_order
  on public.drive_documents(category, sort_order asc, title asc);

create index if not exists idx_drive_documents_gate_tags
  on public.drive_documents using gin(gate_tags);

create index if not exists idx_drive_documents_created_by
  on public.drive_documents(created_by);

create unique index if not exists idx_drive_documents_file_id_unique
  on public.drive_documents(drive_file_id)
  where drive_file_id is not null and drive_file_id <> '';

revoke all on table public.drive_documents from public, anon;
grant select, insert, update, delete on table public.drive_documents to authenticated;

alter table public.drive_documents enable row level security;
alter table public.drive_documents force row level security;

do $do$
begin
  if not exists (
    select 1 from pg_policies
    where schemaname = 'public' and tablename = 'drive_documents' and policyname = 'drive_documents_select_active'
  ) then
    create policy drive_documents_select_active
      on public.drive_documents for select
      to authenticated
      using (public.is_active_member());
  end if;

  if not exists (
    select 1 from pg_policies
    where schemaname = 'public' and tablename = 'drive_documents' and policyname = 'drive_documents_insert_captain'
  ) then
    create policy drive_documents_insert_captain
      on public.drive_documents for insert
      to authenticated
      with check (public.is_active_captain());
  end if;

  if not exists (
    select 1 from pg_policies
    where schemaname = 'public' and tablename = 'drive_documents' and policyname = 'drive_documents_update_captain'
  ) then
    create policy drive_documents_update_captain
      on public.drive_documents for update
      to authenticated
      using (public.is_active_captain())
      with check (public.is_active_captain());
  end if;

  if not exists (
    select 1 from pg_policies
    where schemaname = 'public' and tablename = 'drive_documents' and policyname = 'drive_documents_delete_captain'
  ) then
    create policy drive_documents_delete_captain
      on public.drive_documents for delete
      to authenticated
      using (public.is_active_captain());
  end if;
end $do$;
