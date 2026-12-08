-- CORE Roket 2027 Takım Portalı v4 · Üye Profil Sayfası ve İsteğe Bağlı Takım İletişim Bilgileri
-- Üyeler kendi iletişim bilgilerini (iletişim e-postası, telefon, Discord, GitHub, LinkedIn, kısa biyografi)
-- yönetebilir; gizli Google oturum e-postası ve Drive klasör kimliği Takım Rehberine asla sızdırılmaz.

alter table public.members
  add column if not exists phone text not null default '',
  add column if not exists contact_email text not null default '',
  add column if not exists bio text not null default '',
  add column if not exists discord_handle text not null default '',
  add column if not exists github_url text not null default '',
  add column if not exists linkedin_url text not null default '',
  add column if not exists contact_visible boolean not null default true;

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
      'pickerBoundAt', v_member.picker_bound_at,
      'phone', v_member.phone,
      'contactEmail', v_member.contact_email,
      'bio', v_member.bio,
      'discordHandle', v_member.discord_handle,
      'githubUrl', v_member.github_url,
      'linkedinUrl', v_member.linkedin_url,
      'contactVisible', v_member.contact_visible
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

create or replace function public.update_my_profile(
  p_display_name text,
  p_phone text default '',
  p_contact_email text default '',
  p_bio text default '',
  p_discord_handle text default '',
  p_github_url text default '',
  p_linkedin_url text default '',
  p_contact_visible boolean default true
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := (select auth.uid());
  v_member public.members%rowtype;
  v_name text := left(trim(coalesce(p_display_name, '')), 80);
  v_phone text := left(trim(coalesce(p_phone, '')), 30);
  v_contact_email text := left(trim(coalesce(p_contact_email, '')), 120);
  v_bio text := left(trim(coalesce(p_bio, '')), 240);
  v_discord text := left(trim(coalesce(p_discord_handle, '')), 60);
  v_github text := left(trim(coalesce(p_github_url, '')), 200);
  v_linkedin text := left(trim(coalesce(p_linkedin_url, '')), 200);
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

  if char_length(v_name) < 2 then
    raise exception 'Ad soyad en az 2 karakter olmalıdır.' using errcode = '22023';
  end if;

  if v_github <> '' and v_github !~ '^https://' then
    raise exception 'GitHub bağlantısı https:// ile başlamalıdır.' using errcode = '22023';
  end if;

  if v_linkedin <> '' and v_linkedin !~ '^https://' then
    raise exception 'LinkedIn bağlantısı https:// ile başlamalıdır.' using errcode = '22023';
  end if;

  update public.members
  set display_name = v_name,
      phone = v_phone,
      contact_email = v_contact_email,
      bio = v_bio,
      discord_handle = v_discord,
      github_url = v_github,
      linkedin_url = v_linkedin,
      contact_visible = coalesce(p_contact_visible, true),
      updated_at = now()
  where id = v_member.id
  returning * into v_member;

  return jsonb_build_object(
    'id', v_member.id,
    'displayName', v_member.display_name,
    'subteam', v_member.subteam,
    'role', v_member.role,
    'phone', v_member.phone,
    'contactEmail', v_member.contact_email,
    'bio', v_member.bio,
    'discordHandle', v_member.discord_handle,
    'githubUrl', v_member.github_url,
    'linkedinUrl', v_member.linkedin_url,
    'contactVisible', v_member.contact_visible
  );
end;
$$;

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
          'role', m.role,
          'bio', m.bio,
          'contactVisible', m.contact_visible,
          'contactEmail', case when m.contact_visible then m.contact_email else '' end,
          'phone', case when m.contact_visible then m.phone else '' end,
          'discordHandle', case when m.contact_visible then m.discord_handle else '' end,
          'githubUrl', case when m.contact_visible then m.github_url else '' end,
          'linkedinUrl', case when m.contact_visible then m.linkedin_url else '' end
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

revoke all on function public.update_my_profile(text, text, text, text, text, text, text, boolean) from public, anon;
grant execute on function public.update_my_profile(text, text, text, text, text, text, text, boolean) to authenticated;