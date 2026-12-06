// CORE Roket 2027 · Veri ve Yetki İstemci Katmanı
// Hem GitHub Pages + Supabase (Google OAuth + Postgres RLS + Edge Function) üretim modunu
// hem de localhost üzerindeki tam yetki/RLS doğrulamalı yerel test sunucusunu aynı arayüzle çalıştırır.

const SUPABASE_SESSION_KEY = 'core_roket_2027_sb_session';
const LOCAL_SESSION_KEY = 'core_roket_2027_local_session';

function mapTaskFromDb(row) {
  return {
    id: row.id,
    weekCode: row.week_code ?? row.weekCode,
    weekLabel: row.week_label ?? row.weekLabel,
    assigneeId: row.assignee_id ?? row.assigneeId,
    title: row.title,
    expectedOutput: row.expected_output ?? row.expectedOutput,
    dueDate: row.due_date ?? row.dueDate,
    resourceLinks: Array.isArray(row.resource_links ?? row.resourceLinks)
      ? (row.resource_links ?? row.resourceLinks)
      : [],
    published: row.published !== false,
    updatedAt: row.updated_at ?? row.updatedAt,
  };
}

function mapSubmissionFromDb(row) {
  return {
    id: row.id,
    taskId: row.task_id ?? row.taskId,
    memberId: row.member_id ?? row.memberId,
    clientUploadKey: row.client_upload_key ?? row.clientUploadKey,
    driveFileId: row.drive_file_id ?? row.driveFileId,
    driveFolderId: row.drive_folder_id ?? row.driveFolderId,
    fileName: row.file_name ?? row.fileName,
    mimeType: row.mime_type ?? row.mimeType,
    fileSizeBytes: Number(row.file_size_bytes ?? row.fileSizeBytes ?? 0),
    driveWebUrl: row.drive_web_url ?? row.driveWebUrl,
    submittedAt: row.submitted_at ?? row.submittedAt,
  };
}

function mapMemberFromDb(row) {
  return {
    id: row.id,
    email: row.email,
    displayName: row.display_name ?? row.displayName,
    subteam: row.subteam ?? 'Genel',
    role: row.role,
    status: row.status,
    driveFolderId: row.drive_folder_id ?? row.driveFolderId ?? '',
    driveFolderLabel: row.drive_folder_label ?? row.driveFolderLabel ?? '',
    pickerBoundAt: row.picker_bound_at ?? row.pickerBoundAt ?? null,
  };
}

function mapSharedItemFromDb(row) {
  return {
    id: row.id,
    category: row.category,
    title: row.title,
    summary: row.summary ?? '',
    eventLabel: row.event_label ?? row.eventLabel ?? '',
    externalUrl: row.external_url ?? row.externalUrl ?? '',
    pinned: Boolean(row.pinned),
    createdAt: row.created_at ?? row.createdAt,
  };
}

class SupabasePortalBackend {
  constructor(runtimeConfig) {
    this.mode = 'supabase';
    this.supabaseUrl = String(runtimeConfig.supabaseUrl || '').replace(/\/+$/, '');
    this.anonKey = String(runtimeConfig.supabaseAnonKey || '');
    this.edgeVerifySubmissionUrl = runtimeConfig.edgeVerifySubmissionUrl || '';
    this.session = this.#loadStoredSession();
    this.#captureHashCallback();
  }

  #loadStoredSession() {
    try {
      const raw = sessionStorage.getItem(SUPABASE_SESSION_KEY);
      return raw ? JSON.parse(raw) : null;
    } catch {
      return null;
    }
  }

  #saveSession(session) {
    this.session = session;
    try {
      if (session) {
        sessionStorage.setItem(SUPABASE_SESSION_KEY, JSON.stringify(session));
      } else {
        sessionStorage.removeItem(SUPABASE_SESSION_KEY);
      }
    } catch {
      // sessionStorage kapalıysa yalnızca bellek içi tut
    }
  }

  #captureHashCallback() {
    const hash = globalThis.location?.hash ?? '';
    if (!hash.includes('access_token=')) return;
    const params = new URLSearchParams(hash.slice(1));
    const accessToken = params.get('access_token');
    const refreshToken = params.get('refresh_token');
    const expiresIn = Number(params.get('expires_in') || 3600);
    if (accessToken) {
      this.#saveSession({
        accessToken,
        refreshToken: refreshToken || '',
        expiresAt: Date.now() + expiresIn * 1000,
      });
      globalThis.history?.replaceState(null, '', globalThis.location.pathname + globalThis.location.search);
    }
  }

  async #ensureValidToken() {
    if (!this.session?.accessToken) return null;
    if (this.session.expiresAt > Date.now() + 30000) {
      return this.session.accessToken;
    }
    if (!this.session.refreshToken) {
      this.#saveSession(null);
      return null;
    }
    const res = await fetch(`${this.supabaseUrl}/auth/v1/token?grant_type=refresh_token`, {
      method: 'POST',
      headers: {
        apikey: this.anonKey,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ refresh_token: this.session.refreshToken }),
    });
    if (!res.ok) {
      this.#saveSession(null);
      return null;
    }
    const data = await res.json();
    this.#saveSession({
      accessToken: data.access_token,
      refreshToken: data.refresh_token || this.session.refreshToken,
      expiresAt: Date.now() + Number(data.expires_in || 3600) * 1000,
    });
    return data.access_token;
  }

  async #rest(path, options = {}) {
    const token = await this.#ensureValidToken();
    if (!token) {
      const err = new Error('Oturum süresi doldu. Yeniden giriş yap.');
      err.status = 401;
      throw err;
    }
    const headers = new Headers(options.headers);
    headers.set('apikey', this.anonKey);
    headers.set('Authorization', `Bearer ${token}`);
    if (options.body && !headers.has('Content-Type')) {
      headers.set('Content-Type', 'application/json');
    }

    const res = await fetch(`${this.supabaseUrl}${path}`, {
      ...options,
      headers,
    });
    if (!res.ok) {
      let detail = `Sunucu yanıtı (${res.status})`;
      try {
        const body = await res.json();
        detail = body.message || body.error_description || body.error || detail;
      } catch {
        // yoksay
      }
      const err = new Error(detail);
      err.status = res.status;
      throw err;
    }
    if (res.status === 204) return null;
    return res.json();
  }

  isConfigured() {
    return (
      Boolean(this.supabaseUrl) &&
      !this.supabaseUrl.includes('YOUR_PROJECT_REF') &&
      Boolean(this.anonKey) &&
      !this.anonKey.includes('YOUR_SUPABASE')
    );
  }

  startGoogleSignIn() {
    if (!this.isConfigured()) {
      throw new Error('Supabase bağlantı bilgileri henüz tanımlanmadı.');
    }
    const redirectTo = `${globalThis.location.origin}${globalThis.location.pathname}`;
    const authUrl = new URL(`${this.supabaseUrl}/auth/v1/authorize`);
    authUrl.searchParams.set('provider', 'google');
    authUrl.searchParams.set('redirect_to', redirectTo);
    globalThis.location.assign(authUrl.toString());
  }

  async signOut() {
    const token = this.session?.accessToken;
    this.#saveSession(null);
    if (token && this.isConfigured()) {
      try {
        await fetch(`${this.supabaseUrl}/auth/v1/logout`, {
          method: 'POST',
          headers: {
            apikey: this.anonKey,
            Authorization: `Bearer ${token}`,
          },
        });
      } catch {
        // yoksay
      }
    }
  }

  async getSessionContext() {
    if (!this.isConfigured()) {
      return { authenticated: false, unconfigured: true };
    }
    const token = await this.#ensureValidToken();
    if (!token) {
      return { authenticated: false };
    }
    return this.#rest('/rest/v1/rpc/get_my_portal_context', {
      method: 'POST',
      body: JSON.stringify({}),
    });
  }

  async loadWorkspaceData(role) {
    const requests = [
      this.#rest('/rest/v1/tasks?select=*&order=due_date.asc,created_at.desc'),
      this.#rest('/rest/v1/submissions?select=*&order=submitted_at.desc'),
      this.#rest('/rest/v1/shared_items?select=*&order=pinned.desc,created_at.desc'),
    ];
    if (role === 'captain') {
      requests.push(this.#rest('/rest/v1/members?select=*&order=display_name.asc'));
    }
    const [tasks, submissions, sharedItems, members = []] = await Promise.all(requests);
    return {
      tasks: (tasks ?? []).map(mapTaskFromDb),
      submissions: (submissions ?? []).map(mapSubmissionFromDb),
      sharedItems: (sharedItems ?? []).map(mapSharedItemFromDb),
      members: (members ?? []).map(mapMemberFromDb),
    };
  }

  async bindPickerFolder(selectedFolderId) {
    return this.#rest('/rest/v1/rpc/bind_my_picker_folder', {
      method: 'POST',
      body: JSON.stringify({ p_selected_folder_id: selectedFolderId }),
    });
  }

  async recordSubmission(payload, driveAccessToken = '') {
    if (this.edgeVerifySubmissionUrl && !this.edgeVerifySubmissionUrl.includes('YOUR_PROJECT_REF')) {
      const token = await this.#ensureValidToken();
      const res = await fetch(this.edgeVerifySubmissionUrl, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          taskId: payload.taskId,
          clientUploadKey: payload.clientUploadKey,
          driveFileId: payload.driveFileId,
          driveAccessToken,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        const err = new Error(data?.error || 'Teslim doğrulanamadı.');
        err.status = res.status;
        throw err;
      }
      return mapSubmissionFromDb(data.submission);
    }

    const row = await this.#rest('/rest/v1/rpc/record_verified_submission', {
      method: 'POST',
      body: JSON.stringify({
        p_task_id: payload.taskId,
        p_client_upload_key: payload.clientUploadKey,
        p_drive_file_id: payload.driveFileId,
        p_drive_folder_id: payload.driveFolderId,
        p_file_name: payload.fileName,
        p_mime_type: payload.mimeType,
        p_file_size_bytes: payload.fileSizeBytes,
      }),
    });
    return mapSubmissionFromDb(row);
  }

  async saveTask(taskInput) {
    const dbPayload = {
      week_code: taskInput.weekCode,
      week_label: taskInput.weekLabel,
      assignee_id: taskInput.assigneeId,
      title: taskInput.title,
      expected_output: taskInput.expectedOutput,
      due_date: taskInput.dueDate,
      resource_links: taskInput.resourceLinks ?? [],
      published: taskInput.published !== false,
      updated_at: new Date().toISOString(),
    };
    if (taskInput.id) {
      const rows = await this.#rest(`/rest/v1/tasks?id=eq.${encodeURIComponent(taskInput.id)}`, {
        method: 'PATCH',
        headers: { Prefer: 'return=representation' },
        body: JSON.stringify(dbPayload),
      });
      return mapTaskFromDb(rows[0]);
    }
    const rows = await this.#rest('/rest/v1/tasks', {
      method: 'POST',
      headers: { Prefer: 'return=representation' },
      body: JSON.stringify(dbPayload),
    });
    return mapTaskFromDb(rows[0]);
  }

  async saveMember(memberInput) {
    const dbPayload = {
      email: memberInput.email.trim().toLowerCase(),
      display_name: memberInput.displayName.trim(),
      subteam: (memberInput.subteam || 'Genel').trim(),
      role: memberInput.role || 'member',
      status: memberInput.status || 'active',
      drive_folder_id: memberInput.driveFolderId?.trim() || null,
      drive_folder_label: memberInput.driveFolderLabel?.trim() || null,
      updated_at: new Date().toISOString(),
    };
    if (memberInput.id) {
      const rows = await this.#rest(`/rest/v1/members?id=eq.${encodeURIComponent(memberInput.id)}`, {
        method: 'PATCH',
        headers: { Prefer: 'return=representation' },
        body: JSON.stringify(dbPayload),
      });
      return mapMemberFromDb(rows[0]);
    }
    const rows = await this.#rest('/rest/v1/members', {
      method: 'POST',
      headers: { Prefer: 'return=representation' },
      body: JSON.stringify(dbPayload),
    });
    return mapMemberFromDb(rows[0]);
  }

  async saveSharedItem(itemInput) {
    const dbPayload = {
      category: itemInput.category,
      title: itemInput.title.trim(),
      summary: (itemInput.summary || '').trim(),
      event_label: itemInput.eventLabel?.trim() || null,
      external_url: itemInput.externalUrl?.trim() || null,
      pinned: Boolean(itemInput.pinned),
    };
    const rows = await this.#rest('/rest/v1/shared_items', {
      method: 'POST',
      headers: { Prefer: 'return=representation' },
      body: JSON.stringify(dbPayload),
    });
    return mapSharedItemFromDb(rows[0]);
  }
}

class LocalApiPortalBackend {
  constructor(runtimeConfig = {}) {
    this.mode = 'local';
    this.hasGoogleSandbox = Boolean(runtimeConfig.hasGoogleSandbox);
    this.googleClientId = runtimeConfig.googleClientId || '';
    this.personas = Array.isArray(runtimeConfig.personas) ? runtimeConfig.personas : [];
    this.sessionToken = this.#loadToken();
  }

  #loadToken() {
    try {
      return sessionStorage.getItem(LOCAL_SESSION_KEY) || '';
    } catch {
      return '';
    }
  }

  #saveToken(token) {
    this.sessionToken = token || '';
    try {
      if (token) {
        sessionStorage.setItem(LOCAL_SESSION_KEY, token);
      } else {
        sessionStorage.removeItem(LOCAL_SESSION_KEY);
      }
    } catch {
      // yoksay
    }
  }

  async #api(path, options = {}) {
    const headers = new Headers(options.headers);
    if (this.sessionToken) {
      headers.set('Authorization', `Bearer ${this.sessionToken}`);
    }
    if (options.body && !headers.has('Content-Type')) {
      headers.set('Content-Type', 'application/json');
    }
    const res = await fetch(path, { ...options, headers });
    const data = res.status === 204 ? null : await res.json().catch(() => ({}));
    if (!res.ok) {
      const err = new Error(data?.error || `İstek başarısız (${res.status}).`);
      err.status = res.status;
      throw err;
    }
    return data;
  }

  isConfigured() {
    return true;
  }

  async signInWithPersona(personaKey) {
    const data = await this.#api('/api/auth/local-signin', {
      method: 'POST',
      body: JSON.stringify({ personaKey }),
    });
    this.#saveToken(data.sessionToken);
    return data;
  }

  async signInWithGoogleAccessToken(googleAccessToken) {
    const data = await this.#api('/api/auth/google-sandbox-signin', {
      method: 'POST',
      body: JSON.stringify({ googleAccessToken }),
    });
    this.#saveToken(data.sessionToken);
    return data;
  }

  async signOut() {
    if (this.sessionToken) {
      try {
        await this.#api('/api/auth/signout', { method: 'POST', body: '{}' });
      } catch {
        // yoksay
      }
    }
    this.#saveToken('');
  }

  async getSessionContext() {
    if (!this.sessionToken) {
      return { authenticated: false };
    }
    try {
      return await this.#api('/api/context');
    } catch (err) {
      if (err.status === 401) {
        this.#saveToken('');
        return { authenticated: false };
      }
      throw err;
    }
  }

  async loadWorkspaceData(role) {
    const requests = [
      this.#api('/api/tasks'),
      this.#api('/api/submissions'),
      this.#api('/api/shared-items'),
    ];
    if (role === 'captain') {
      requests.push(this.#api('/api/members'));
    }
    const [tasksRes, subsRes, sharedRes, membersRes] = await Promise.all(requests);
    return {
      tasks: (tasksRes.tasks ?? []).map(mapTaskFromDb),
      submissions: (subsRes.submissions ?? []).map(mapSubmissionFromDb),
      sharedItems: (sharedRes.sharedItems ?? []).map(mapSharedItemFromDb),
      members: (membersRes?.members ?? []).map(mapMemberFromDb),
    };
  }

  async bindPickerFolder(selectedFolderId) {
    return this.#api('/api/picker-bind', {
      method: 'POST',
      body: JSON.stringify({ selectedFolderId }),
    });
  }

  async recordSubmission(payload, driveAccessToken = '') {
    const res = await this.#api('/api/submissions', {
      method: 'POST',
      body: JSON.stringify({ ...payload, driveAccessToken }),
    });
    return mapSubmissionFromDb(res.submission);
  }

  async saveTask(taskInput) {
    const res = await this.#api(
      taskInput.id ? `/api/tasks/${encodeURIComponent(taskInput.id)}` : '/api/tasks',
      {
        method: taskInput.id ? 'PATCH' : 'POST',
        body: JSON.stringify(taskInput),
      },
    );
    return mapTaskFromDb(res.task);
  }

  async saveMember(memberInput) {
    const res = await this.#api(
      memberInput.id ? `/api/members/${encodeURIComponent(memberInput.id)}` : '/api/members',
      {
        method: memberInput.id ? 'PATCH' : 'POST',
        body: JSON.stringify(memberInput),
      },
    );
    return mapMemberFromDb(res.member);
  }

  async saveSharedItem(itemInput) {
    const res = await this.#api('/api/shared-items', {
      method: 'POST',
      body: JSON.stringify(itemInput),
    });
    return mapSharedItemFromDb(res.sharedItem);
  }
}

export async function createPortalBackend() {
  try {
    const res = await fetch('./runtime-config.json', { cache: 'no-store' });
    if (res.ok) {
      const cfg = await res.json();
      if (cfg?.mode === 'local') {
        return new LocalApiPortalBackend(cfg);
      }
      if (cfg?.mode === 'supabase') {
        return new SupabasePortalBackend(cfg);
      }
    }
  } catch {
    // runtime-config.json yoksa üretim istemcisi yapılandırma bekliyor demektir
  }
  return new SupabasePortalBackend({});
}
