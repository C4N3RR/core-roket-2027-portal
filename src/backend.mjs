// CORE Roket 2027 · Veri ve Yetki İstemci Katmanı
// Hem GitHub Pages + Supabase (Google OAuth + Postgres RLS + Edge Function) üretim modunu
// hem de localhost üzerindeki tam yetki/RLS doğrulamalı yerel test sunucusunu aynı arayüzle çalıştırır.

const SUPABASE_SESSION_KEY = 'core_roket_2027_sb_session';
const LOCAL_SESSION_KEY = 'core_roket_2027_local_session';

function safeStorageGet(storage, key) {
  try {
    return storage?.getItem?.(key) ?? null;
  } catch {
    return null;
  }
}

function safeStorageSet(storage, key, value) {
  try {
    storage?.setItem?.(key, value);
    return true;
  } catch {
    return false;
  }
}

function safeStorageRemove(storage, key) {
  try {
    storage?.removeItem?.(key);
  } catch {
    // yoksay
  }
}

function readPersistentValue(key) {
  const localVal = safeStorageGet(globalThis.localStorage, key);
  if (localVal) return localVal;

  const legacySessionVal = safeStorageGet(globalThis.sessionStorage, key);
  if (legacySessionVal) {
    // Eski sekme içi oturumu kalıcı depoya taşı
    if (safeStorageSet(globalThis.localStorage, key, legacySessionVal)) {
      safeStorageRemove(globalThis.sessionStorage, key);
    }
    return legacySessionVal;
  }
  return null;
}

function writePersistentValue(key, value) {
  if (value === null || value === undefined || value === '') {
    safeStorageRemove(globalThis.localStorage, key);
    safeStorageRemove(globalThis.sessionStorage, key);
    return;
  }
  safeStorageSet(globalThis.localStorage, key, value);
  safeStorageRemove(globalThis.sessionStorage, key);
}

function mapTaskFromDb(row) {
  return {
    id: row.id,
    taskCode: row.task_code ?? row.taskCode ?? '',
    weekCode: row.week_code ?? row.weekCode,
    weekLabel: row.week_label ?? row.weekLabel,
    assigneeId: row.assignee_id ?? row.assigneeId,
    title: row.title,
    description: row.description ?? '',
    expectedOutput: row.expected_output ?? row.expectedOutput,
    dueDate: row.due_date ?? row.dueDate,
    priority: row.priority ?? 'normal',
    subteamTag: row.subteam_tag ?? row.subteamTag ?? '',
    checklist: Array.isArray(row.checklist) ? row.checklist : [],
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
    memberNote: row.member_note ?? row.memberNote ?? '',
    reviewStatus: row.review_status ?? row.reviewStatus ?? 'submitted',
    reviewNote: row.review_note ?? row.reviewNote ?? '',
    versionNumber: Number(row.version_number ?? row.versionNumber ?? 1),
    checklistResults: Array.isArray(row.checklist_results ?? row.checklistResults)
      ? (row.checklist_results ?? row.checklistResults)
      : [],
    reviewedAt: row.reviewed_at ?? row.reviewedAt ?? null,
    reviewedBy: row.reviewed_by ?? row.reviewedBy ?? null,
    submittedAt: row.submitted_at ?? row.submittedAt,
    updatedAt: row.updated_at ?? row.updatedAt ?? null,
  };
}

function mapSubmissionVersionFromDb(row) {
  return {
    id: row.id,
    submissionId: row.submission_id ?? row.submissionId,
    taskId: row.task_id ?? row.taskId,
    memberId: row.member_id ?? row.memberId,
    versionNumber: Number(row.version_number ?? row.versionNumber ?? 1),
    driveFileId: row.drive_file_id ?? row.driveFileId,
    fileName: row.file_name ?? row.fileName,
    fileSizeBytes: Number(row.file_size_bytes ?? row.fileSizeBytes ?? 0),
    driveWebUrl: row.drive_web_url ?? row.driveWebUrl,
    memberNote: row.member_note ?? row.memberNote ?? '',
    reviewStatus: row.review_status ?? row.reviewStatus ?? 'submitted',
    reviewNote: row.review_note ?? row.reviewNote ?? '',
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
    phone: row.phone ?? '',
    contactEmail: row.contact_email ?? row.contactEmail ?? '',
    bio: row.bio ?? '',
    discordHandle: row.discord_handle ?? row.discordHandle ?? '',
    githubUrl: row.github_url ?? row.githubUrl ?? '',
    linkedinUrl: row.linkedin_url ?? row.linkedinUrl ?? '',
    contactVisible: row.contact_visible !== false && row.contactVisible !== false,
  };
}

function mapSharedItemFromDb(row) {
  const rawDecisions = row.decisions ?? [];
  return {
    id: row.id,
    category: row.category,
    title: row.title,
    summary: row.summary ?? '',
    eventLabel: row.event_label ?? row.eventLabel ?? '',
    eventDate: row.event_date ?? row.eventDate ?? '',
    subteamScope: row.subteam_scope ?? row.subteamScope ?? 'Tüm Takım',
    decisions: Array.isArray(rawDecisions) ? rawDecisions : [],
    externalUrl: row.external_url ?? row.externalUrl ?? '',
    pinned: Boolean(row.pinned),
    createdAt: row.created_at ?? row.createdAt,
  };
}

function mapCommentFromDb(row) {
  return {
    id: row.id,
    taskId: row.task_id ?? row.taskId,
    authorId: row.author_id ?? row.authorId,
    authorName: row.author_name ?? row.authorName,
    authorRole: row.author_role ?? row.authorRole ?? 'member',
    body: row.body,
    createdAt: row.created_at ?? row.createdAt,
  };
}

function mapInboxEventFromDb(row) {
  return {
    id: row.id,
    recipientId: row.recipient_id ?? row.recipientId,
    actorName: row.actor_name ?? row.actorName ?? 'Portal',
    eventType: row.event_type ?? row.eventType ?? 'info',
    title: row.title,
    body: row.body ?? '',
    targetTab: row.target_tab ?? row.targetTab ?? 'my-tasks',
    targetId: row.target_id ?? row.targetId ?? '',
    isRead: Boolean(row.is_read ?? row.isRead),
    createdAt: row.created_at ?? row.createdAt,
  };
}

function mapGateItemFromDb(row) {
  return {
    id: row.id,
    gateCode: row.gate_code ?? row.gateCode,
    title: row.title,
    subteam: row.subteam ?? 'Genel',
    status: row.status ?? 'not_started',
    evidenceUrl: row.evidence_url ?? row.evidenceUrl ?? '',
    notes: row.notes ?? '',
    sortOrder: Number(row.sort_order ?? row.sortOrder ?? 0),
    updatedAt: row.updated_at ?? row.updatedAt ?? null,
  };
}

function mapBomItemFromDb(row) {
  return {
    id: row.id,
    subsystem: row.subsystem ?? 'Genel',
    partName: row.part_name ?? row.partName,
    partType: row.part_type ?? row.partType ?? 'cots',
    quantity: Number(row.quantity ?? 1),
    unitMassG: Number(row.unit_mass_g ?? row.unitMassG ?? 0),
    unitCostTry: Number(row.unit_cost_try ?? row.unitCostTry ?? 0),
    procurementStatus: row.procurement_status ?? row.procurementStatus ?? 'planned',
    revision: row.revision ?? 'Rev A',
    supplierUrl: row.supplier_url ?? row.supplierUrl ?? '',
    notes: row.notes ?? '',
    updatedAt: row.updated_at ?? row.updatedAt ?? null,
  };
}

function mapTestLogFromDb(row) {
  return {
    id: row.id,
    title: row.title,
    subsystem: row.subsystem ?? 'Genel',
    testDate: row.test_date ?? row.testDate,
    result: row.result ?? 'planned',
    summary: row.summary ?? '',
    evidenceUrl: row.evidence_url ?? row.evidenceUrl ?? '',
    createdAt: row.created_at ?? row.createdAt ?? null,
  };
}

function mapRiskItemFromDb(row) {
  return {
    id: row.id,
    title: row.title,
    subsystem: row.subsystem ?? 'Genel',
    likelihood: Number(row.likelihood ?? 2),
    impact: Number(row.impact ?? 3),
    mitigation: row.mitigation ?? '',
    status: row.status ?? 'open',
    updatedAt: row.updated_at ?? row.updatedAt ?? null,
  };
}

function mapDriveDocumentFromDb(row) {
  return {
    id: row.id,
    title: row.title,
    description: row.description ?? '',
    folderPath: row.folder_path ?? row.folderPath ?? 'Genel',
    category: row.category ?? 'other',
    driveFileId: row.drive_file_id ?? row.driveFileId ?? '',
    driveUrl: row.drive_url ?? row.driveUrl ?? '',
    mimeType: row.mime_type ?? row.mimeType ?? 'application/pdf',
    fileSizeBytes: Number(row.file_size_bytes ?? row.fileSizeBytes ?? 0),
    gateTags: Array.isArray(row.gate_tags ?? row.gateTags) ? (row.gate_tags ?? row.gateTags) : [],
    subteamScope: row.subteam_scope ?? row.subteamScope ?? 'Tüm Takım',
    pinned: Boolean(row.pinned),
    sortOrder: Number(row.sort_order ?? row.sortOrder ?? 100),
    createdAt: row.created_at ?? row.createdAt ?? null,
    updatedAt: row.updated_at ?? row.updatedAt ?? null,
  };
}

function toDriveDocumentDbPayload(docInput) {
  return {
    title: docInput.title.trim(),
    description: (docInput.description || '').trim(),
    folder_path: (docInput.folderPath || 'Genel').trim(),
    category: docInput.category || 'other',
    drive_file_id: docInput.driveFileId?.trim() || null,
    drive_url: docInput.driveUrl.trim(),
    mime_type: (docInput.mimeType || 'application/pdf').trim(),
    file_size_bytes: Math.max(0, Number(docInput.fileSizeBytes ?? 0)),
    gate_tags: Array.isArray(docInput.gateTags) ? docInput.gateTags : [],
    subteam_scope: (docInput.subteamScope || 'Tüm Takım').trim(),
    pinned: Boolean(docInput.pinned),
    sort_order: Number(docInput.sortOrder ?? 100),
    updated_at: new Date().toISOString(),
  };
}

function toTaskDbPayload(taskInput) {
  return {
    task_code: taskInput.taskCode?.trim() || null,
    week_code: taskInput.weekCode,
    week_label: taskInput.weekLabel,
    assignee_id: taskInput.assigneeId,
    title: taskInput.title,
    description: (taskInput.description || '').trim(),
    expected_output: taskInput.expectedOutput,
    due_date: taskInput.dueDate,
    priority: taskInput.priority || 'normal',
    subteam_tag: taskInput.subteamTag?.trim() || null,
    checklist: Array.isArray(taskInput.checklist) ? taskInput.checklist : [],
    resource_links: taskInput.resourceLinks ?? [],
    published: taskInput.published !== false,
    updated_at: new Date().toISOString(),
  };
}

function toSharedItemDbPayload(itemInput) {
  return {
    category: itemInput.category,
    title: itemInput.title.trim(),
    summary: (itemInput.summary || '').trim(),
    event_label: itemInput.eventLabel?.trim() || null,
    event_date: itemInput.eventDate?.trim() || null,
    subteam_scope: (itemInput.subteamScope || 'Tüm Takım').trim(),
    decisions: Array.isArray(itemInput.decisions) ? itemInput.decisions : [],
    external_url: itemInput.externalUrl?.trim() || null,
    pinned: Boolean(itemInput.pinned),
    updated_at: new Date().toISOString(),
  };
}

export class SupabasePortalBackend {
  constructor(runtimeConfig) {
    this.mode = 'supabase';
    this.supabaseUrl = String(runtimeConfig.supabaseUrl || '').replace(/\/+$/, '');
    this.anonKey = String(runtimeConfig.supabaseAnonKey || '');
    this.edgeVerifySubmissionUrl = runtimeConfig.edgeVerifySubmissionUrl || '';
    this._refreshPromise = null;
    this.session = this.#loadStoredSession();
    this.#captureHashCallback();
    this.#listenCrossTabSync();
  }

  #listenCrossTabSync() {
    globalThis.addEventListener?.('storage', (event) => {
      if (event?.key !== SUPABASE_SESSION_KEY) return;
      this.session = this.#loadStoredSession();
    });
  }

  #loadStoredSession() {
    try {
      const raw = readPersistentValue(SUPABASE_SESSION_KEY);
      return raw ? JSON.parse(raw) : null;
    } catch {
      return null;
    }
  }

  #saveSession(session) {
    this.session = session;
    writePersistentValue(SUPABASE_SESSION_KEY, session ? JSON.stringify(session) : null);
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

  async #ensureValidToken({ forceRefresh = false } = {}) {
    const previousAccess = this.session?.accessToken;
    const latest = this.#loadStoredSession();
    if (latest?.accessToken && (!previousAccess || latest.expiresAt > (this.session?.expiresAt || 0))) {
      this.session = latest;
    }

    if (!this.session?.accessToken) return null;
    const adoptedFresherToken = Boolean(
      latest?.accessToken &&
      previousAccess &&
      latest.accessToken !== previousAccess &&
      latest.expiresAt > Date.now() + 30000,
    );
    if ((!forceRefresh || adoptedFresherToken) && this.session.expiresAt > Date.now() + 30000) {
      return this.session.accessToken;
    }

    if (this._refreshPromise) {
      return this._refreshPromise;
    }

    const currentRefreshToken = this.session.refreshToken;
    if (!currentRefreshToken) {
      this.#saveSession(null);
      return null;
    }

    this._refreshPromise = (async () => {
      let res;
      try {
        res = await fetch(`${this.supabaseUrl}/auth/v1/token?grant_type=refresh_token`, {
          method: 'POST',
          headers: {
            apikey: this.anonKey,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({ refresh_token: currentRefreshToken }),
        });
      } catch {
        const err = new Error('Bağlantı sorunu nedeniyle oturum yenilenemedi. İnternet bağlantını kontrol edip yeniden dene.');
        err.transient = true;
        throw err;
      }

      if (!res.ok) {
        if (res.status === 400 || res.status === 401 || res.status === 403) {
          this.#saveSession(null);
          return null;
        }
        const err = new Error('Bağlantı sorunu nedeniyle oturum yenilenemedi. İnternet bağlantını kontrol edip yeniden dene.');
        err.status = res.status;
        err.transient = true;
        throw err;
      }

      const data = await res.json();
      const updated = {
        accessToken: data.access_token,
        refreshToken: data.refresh_token || currentRefreshToken,
        expiresAt: Date.now() + Number(data.expires_in || 3600) * 1000,
      };
      this.#saveSession(updated);
      return updated.accessToken;
    })();

    try {
      return await this._refreshPromise;
    } finally {
      this._refreshPromise = null;
    }
  }

  async #rest(path, options = {}, _retried = false) {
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
    if (res.status === 401 && !_retried && this.session?.refreshToken) {
      const refreshedToken = await this.#ensureValidToken({ forceRefresh: true });
      if (refreshedToken) {
        return this.#rest(path, options, true);
      }
    }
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
    const text = await res.text();
    return text ? JSON.parse(text) : null;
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
      this.#rest('/rest/v1/submission_versions?select=*&order=version_number.desc'),
      this.#rest('/rest/v1/shared_items?select=*&order=pinned.desc,created_at.desc'),
      this.#rest('/rest/v1/task_comments?select=*&order=created_at.asc'),
      this.#rest('/rest/v1/rpc/get_team_directory', { method: 'POST', body: '{}' }),
      this.#rest('/rest/v1/inbox_events?select=*&order=created_at.desc&limit=80'),
      this.#rest('/rest/v1/gate_checklists?select=*&order=sort_order.asc,title.asc'),
      this.#rest('/rest/v1/bom_items?select=*&order=subsystem.asc,part_name.asc'),
      this.#rest('/rest/v1/test_logs?select=*&order=test_date.desc'),
      this.#rest('/rest/v1/risk_items?select=*&order=updated_at.desc'),
      this.#rest('/rest/v1/onboarding_progress?select=step_key,completed_at'),
      this.#rest('/rest/v1/drive_documents?select=*&order=pinned.desc,sort_order.asc,title.asc'),
    ];
    if (role === 'captain') {
      requests.push(this.#rest('/rest/v1/members?select=*&order=display_name.asc'));
    }
    const [
      tasks,
      submissions,
      submissionVersions,
      sharedItems,
      taskComments,
      teamDirectory,
      inboxEvents,
      gateChecklists,
      bomItems,
      testLogs,
      riskItems,
      onboardingRows,
      driveDocuments,
      members = [],
    ] = await Promise.all(requests);

    return {
      tasks: (tasks ?? []).map(mapTaskFromDb),
      submissions: (submissions ?? []).map(mapSubmissionFromDb),
      submissionVersions: (submissionVersions ?? []).map(mapSubmissionVersionFromDb),
      sharedItems: (sharedItems ?? []).map(mapSharedItemFromDb),
      taskComments: (taskComments ?? []).map(mapCommentFromDb),
      teamDirectory: Array.isArray(teamDirectory) ? teamDirectory : [],
      inboxEvents: (inboxEvents ?? []).map(mapInboxEventFromDb),
      gateChecklists: (gateChecklists ?? []).map(mapGateItemFromDb),
      bomItems: (bomItems ?? []).map(mapBomItemFromDb),
      testLogs: (testLogs ?? []).map(mapTestLogFromDb),
      riskItems: (riskItems ?? []).map(mapRiskItemFromDb),
      onboardingSteps: (onboardingRows ?? []).map((r) => r.step_key),
      driveDocuments: (driveDocuments ?? []).map(mapDriveDocumentFromDb),
      members: (members ?? []).map(mapMemberFromDb),
    };
  }

  async bindPickerFolder(selectedFolderId) {
    return this.#rest('/rest/v1/rpc/bind_my_picker_folder', {
      method: 'POST',
      body: JSON.stringify({ p_selected_folder_id: selectedFolderId }),
    });
  }

  async recordSubmission(payload, driveAccessToken = '', memberNote = '') {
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
          memberNote,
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
        p_member_note: memberNote,
      }),
    });
    return mapSubmissionFromDb(row);
  }

  async reviewSubmission(submissionId, reviewStatus, reviewNote = '', checklistResults = null) {
    const row = await this.#rest('/rest/v1/rpc/review_submission_v2', {
      method: 'POST',
      body: JSON.stringify({
        p_submission_id: submissionId,
        p_review_status: reviewStatus,
        p_review_note: reviewNote,
        p_checklist_results: checklistResults,
      }),
    });
    return mapSubmissionFromDb(row);
  }

  async saveTask(taskInput) {
    const dbPayload = toTaskDbPayload(taskInput);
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

  async createTasksBulk(taskInputs) {
    const rows = await this.#rest('/rest/v1/tasks', {
      method: 'POST',
      headers: { Prefer: 'return=representation' },
      body: JSON.stringify(taskInputs.map(toTaskDbPayload)),
    });
    return (rows ?? []).map(mapTaskFromDb);
  }

  async deleteTask(taskId) {
    await this.#rest(`/rest/v1/tasks?id=eq.${encodeURIComponent(taskId)}`, {
      method: 'DELETE',
    });
  }

  async addTaskComment(taskId, body) {
    const row = await this.#rest('/rest/v1/rpc/add_task_comment', {
      method: 'POST',
      body: JSON.stringify({ p_task_id: taskId, p_body: body }),
    });
    return mapCommentFromDb(row);
  }

  async deleteTaskComment(commentId) {
    await this.#rest(`/rest/v1/task_comments?id=eq.${encodeURIComponent(commentId)}`, {
      method: 'DELETE',
    });
  }

  async pushInboxEvent({ recipientId, eventType, title, body = '', targetTab = 'my-tasks', targetId = '' }) {
    if (!recipientId) return null;
    try {
      const row = await this.#rest('/rest/v1/rpc/push_inbox_event', {
        method: 'POST',
        body: JSON.stringify({
          p_recipient_id: recipientId,
          p_event_type: eventType,
          p_title: title,
          p_body: body,
          p_target_tab: targetTab,
          p_target_id: targetId || null,
        }),
      });
      return row ? mapInboxEventFromDb(row) : null;
    } catch {
      return null;
    }
  }

  async markInboxRead(eventId) {
    await this.#rest('/rest/v1/rpc/mark_inbox_read', {
      method: 'POST',
      body: JSON.stringify({ p_event_id: eventId }),
    });
  }

  async markAllInboxRead() {
    await this.#rest('/rest/v1/rpc/mark_all_inbox_read', {
      method: 'POST',
      body: '{}',
    });
  }

  async rolloverIncompleteTasks({ fromWeek, toWeek, toWeekLabel, daysShift = 7 }) {
    return this.#rest('/rest/v1/rpc/rollover_incomplete_tasks', {
      method: 'POST',
      body: JSON.stringify({
        p_from_week: fromWeek,
        p_to_week: toWeek,
        p_to_week_label: toWeekLabel,
        p_days_shift: daysShift,
      }),
    });
  }

  async saveGateItem(item) {
    const payload = {
      gate_code: item.gateCode,
      title: item.title.trim(),
      subteam: item.subteam || 'Genel',
      status: item.status || 'not_started',
      evidence_url: item.evidenceUrl?.trim() || null,
      notes: (item.notes || '').trim(),
      sort_order: Number(item.sortOrder ?? 0),
      updated_at: new Date().toISOString(),
    };
    if (item.id) {
      const rows = await this.#rest(`/rest/v1/gate_checklists?id=eq.${encodeURIComponent(item.id)}`, {
        method: 'PATCH',
        headers: { Prefer: 'return=representation' },
        body: JSON.stringify(payload),
      });
      return mapGateItemFromDb(rows[0]);
    }
    const rows = await this.#rest('/rest/v1/gate_checklists', {
      method: 'POST',
      headers: { Prefer: 'return=representation' },
      body: JSON.stringify(payload),
    });
    return mapGateItemFromDb(rows[0]);
  }

  async deleteGateItem(id) {
    await this.#rest(`/rest/v1/gate_checklists?id=eq.${encodeURIComponent(id)}`, {
      method: 'DELETE',
    });
  }

  async toggleOnboardingStep(memberId, stepKey, completed) {
    if (completed) {
      await this.#rest('/rest/v1/onboarding_progress', {
        method: 'POST',
        headers: { Prefer: 'resolution=ignore-duplicates' },
        body: JSON.stringify({ member_id: memberId, step_key: stepKey }),
      });
    } else {
      await this.#rest(
        `/rest/v1/onboarding_progress?member_id=eq.${encodeURIComponent(memberId)}&step_key=eq.${encodeURIComponent(stepKey)}`,
        { method: 'DELETE' },
      );
    }
  }

  async saveBomItem(item) {
    const payload = {
      subsystem: item.subsystem || 'Genel',
      part_name: item.partName.trim(),
      part_type: item.partType || 'cots',
      quantity: Math.max(1, Number(item.quantity || 1)),
      unit_mass_g: Math.max(0, Number(item.unitMassG || 0)),
      unit_cost_try: Math.max(0, Number(item.unitCostTry || 0)),
      procurement_status: item.procurementStatus || 'planned',
      revision: (item.revision || 'Rev A').trim(),
      supplier_url: item.supplierUrl?.trim() || null,
      notes: (item.notes || '').trim(),
      updated_at: new Date().toISOString(),
    };
    if (item.id) {
      const rows = await this.#rest(`/rest/v1/bom_items?id=eq.${encodeURIComponent(item.id)}`, {
        method: 'PATCH',
        headers: { Prefer: 'return=representation' },
        body: JSON.stringify(payload),
      });
      return mapBomItemFromDb(rows[0]);
    }
    const rows = await this.#rest('/rest/v1/bom_items', {
      method: 'POST',
      headers: { Prefer: 'return=representation' },
      body: JSON.stringify(payload),
    });
    return mapBomItemFromDb(rows[0]);
  }

  async deleteBomItem(id) {
    await this.#rest(`/rest/v1/bom_items?id=eq.${encodeURIComponent(id)}`, { method: 'DELETE' });
  }

  async saveTestLog(item) {
    const payload = {
      title: item.title.trim(),
      subsystem: item.subsystem || 'Genel',
      test_date: item.testDate,
      result: item.result || 'planned',
      summary: (item.summary || '').trim(),
      evidence_url: item.evidenceUrl?.trim() || null,
    };
    if (item.id) {
      const rows = await this.#rest(`/rest/v1/test_logs?id=eq.${encodeURIComponent(item.id)}`, {
        method: 'PATCH',
        headers: { Prefer: 'return=representation' },
        body: JSON.stringify(payload),
      });
      return mapTestLogFromDb(rows[0]);
    }
    const rows = await this.#rest('/rest/v1/test_logs', {
      method: 'POST',
      headers: { Prefer: 'return=representation' },
      body: JSON.stringify(payload),
    });
    return mapTestLogFromDb(rows[0]);
  }

  async deleteTestLog(id) {
    await this.#rest(`/rest/v1/test_logs?id=eq.${encodeURIComponent(id)}`, { method: 'DELETE' });
  }

  async saveRiskItem(item) {
    const payload = {
      title: item.title.trim(),
      subsystem: item.subsystem || 'Genel',
      likelihood: Math.min(5, Math.max(1, Number(item.likelihood || 2))),
      impact: Math.min(5, Math.max(1, Number(item.impact || 3))),
      mitigation: (item.mitigation || '').trim(),
      status: item.status || 'open',
      updated_at: new Date().toISOString(),
    };
    if (item.id) {
      const rows = await this.#rest(`/rest/v1/risk_items?id=eq.${encodeURIComponent(item.id)}`, {
        method: 'PATCH',
        headers: { Prefer: 'return=representation' },
        body: JSON.stringify(payload),
      });
      return mapRiskItemFromDb(rows[0]);
    }
    const rows = await this.#rest('/rest/v1/risk_items', {
      method: 'POST',
      headers: { Prefer: 'return=representation' },
      body: JSON.stringify(payload),
    });
    return mapRiskItemFromDb(rows[0]);
  }

  async deleteRiskItem(id) {
    await this.#rest(`/rest/v1/risk_items?id=eq.${encodeURIComponent(id)}`, { method: 'DELETE' });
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
    const dbPayload = toSharedItemDbPayload(itemInput);
    if (itemInput.id) {
      const rows = await this.#rest(`/rest/v1/shared_items?id=eq.${encodeURIComponent(itemInput.id)}`, {
        method: 'PATCH',
        headers: { Prefer: 'return=representation' },
        body: JSON.stringify(dbPayload),
      });
      return mapSharedItemFromDb(rows[0]);
    }
    const rows = await this.#rest('/rest/v1/shared_items', {
      method: 'POST',
      headers: { Prefer: 'return=representation' },
      body: JSON.stringify(dbPayload),
    });
    return mapSharedItemFromDb(rows[0]);
  }

  async deleteSharedItem(itemId) {
    await this.#rest(`/rest/v1/shared_items?id=eq.${encodeURIComponent(itemId)}`, {
      method: 'DELETE',
    });
  }

  async saveDriveDocument(docInput) {
    const dbPayload = toDriveDocumentDbPayload(docInput);
    if (docInput.id) {
      const rows = await this.#rest(`/rest/v1/drive_documents?id=eq.${encodeURIComponent(docInput.id)}`, {
        method: 'PATCH',
        headers: { Prefer: 'return=representation' },
        body: JSON.stringify(dbPayload),
      });
      return mapDriveDocumentFromDb(rows[0]);
    }
    const rows = await this.#rest('/rest/v1/drive_documents', {
      method: 'POST',
      headers: { Prefer: 'return=representation' },
      body: JSON.stringify(dbPayload),
    });
    return mapDriveDocumentFromDb(rows[0]);
  }

  async deleteDriveDocument(docId) {
    await this.#rest(`/rest/v1/drive_documents?id=eq.${encodeURIComponent(docId)}`, {
      method: 'DELETE',
    });
  }

  async updateActiveWeek(weekCode) {
    return this.#rest('/rest/v1/rpc/update_portal_week', {
      method: 'POST',
      body: JSON.stringify({ p_week_code: weekCode }),
    });
  }

  async updateMyProfile(profileInput) {
    return this.#rest('/rest/v1/rpc/update_my_profile', {
      method: 'POST',
      body: JSON.stringify({
        p_display_name: profileInput.displayName,
        p_phone: profileInput.phone || '',
        p_contact_email: profileInput.contactEmail || '',
        p_bio: profileInput.bio || '',
        p_discord_handle: profileInput.discordHandle || '',
        p_github_url: profileInput.githubUrl || '',
        p_linkedin_url: profileInput.linkedinUrl || '',
        p_contact_visible: profileInput.contactVisible !== false,
      }),
    });
  }
}

export class LocalApiPortalBackend {
  constructor(runtimeConfig = {}) {
    this.mode = 'local';
    this.hasGoogleSandbox = Boolean(runtimeConfig.hasGoogleSandbox);
    this.googleClientId = runtimeConfig.googleClientId || '';
    this.personas = Array.isArray(runtimeConfig.personas) ? runtimeConfig.personas : [];
    this.sessionToken = this.#loadToken();
    this.#listenCrossTabSync();
  }

  #listenCrossTabSync() {
    globalThis.addEventListener?.('storage', (event) => {
      if (event?.key !== LOCAL_SESSION_KEY) return;
      this.sessionToken = this.#loadToken();
    });
  }

  #loadToken() {
    return readPersistentValue(LOCAL_SESSION_KEY) || '';
  }

  #saveToken(token) {
    this.sessionToken = token || '';
    writePersistentValue(LOCAL_SESSION_KEY, this.sessionToken || null);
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
      this.#api('/api/submission-versions'),
      this.#api('/api/shared-items'),
      this.#api('/api/task-comments'),
      this.#api('/api/team-directory'),
      this.#api('/api/inbox'),
      this.#api('/api/gates'),
      this.#api('/api/bom'),
      this.#api('/api/tests'),
      this.#api('/api/risks'),
      this.#api('/api/onboarding'),
      this.#api('/api/documents'),
    ];
    if (role === 'captain') {
      requests.push(this.#api('/api/members'));
    }
    const [
      tasksRes,
      subsRes,
      versionsRes,
      sharedRes,
      commentsRes,
      dirRes,
      inboxRes,
      gatesRes,
      bomRes,
      testsRes,
      risksRes,
      onboardRes,
      docsRes,
      membersRes,
    ] = await Promise.all(requests);

    return {
      tasks: (tasksRes.tasks ?? []).map(mapTaskFromDb),
      submissions: (subsRes.submissions ?? []).map(mapSubmissionFromDb),
      submissionVersions: (versionsRes.versions ?? []).map(mapSubmissionVersionFromDb),
      sharedItems: (sharedRes.sharedItems ?? []).map(mapSharedItemFromDb),
      taskComments: (commentsRes.comments ?? []).map(mapCommentFromDb),
      teamDirectory: dirRes.directory ?? [],
      inboxEvents: (inboxRes.events ?? []).map(mapInboxEventFromDb),
      gateChecklists: (gatesRes.gates ?? []).map(mapGateItemFromDb),
      bomItems: (bomRes.items ?? []).map(mapBomItemFromDb),
      testLogs: (testsRes.tests ?? []).map(mapTestLogFromDb),
      riskItems: (risksRes.risks ?? []).map(mapRiskItemFromDb),
      onboardingSteps: onboardRes.steps ?? [],
      driveDocuments: (docsRes.documents ?? []).map(mapDriveDocumentFromDb),
      members: (membersRes?.members ?? []).map(mapMemberFromDb),
    };
  }

  async bindPickerFolder(selectedFolderId) {
    return this.#api('/api/picker-bind', {
      method: 'POST',
      body: JSON.stringify({ selectedFolderId }),
    });
  }

  async recordSubmission(payload, driveAccessToken = '', memberNote = '') {
    const res = await this.#api('/api/submissions', {
      method: 'POST',
      body: JSON.stringify({ ...payload, driveAccessToken, memberNote }),
    });
    return mapSubmissionFromDb(res.submission);
  }

  async reviewSubmission(submissionId, reviewStatus, reviewNote = '', checklistResults = null) {
    const res = await this.#api(`/api/submissions/${encodeURIComponent(submissionId)}/review`, {
      method: 'POST',
      body: JSON.stringify({ reviewStatus, reviewNote, checklistResults }),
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

  async createTasksBulk(taskInputs) {
    const res = await this.#api('/api/tasks/bulk', {
      method: 'POST',
      body: JSON.stringify({ tasks: taskInputs }),
    });
    return (res.tasks ?? []).map(mapTaskFromDb);
  }

  async deleteTask(taskId) {
    await this.#api(`/api/tasks/${encodeURIComponent(taskId)}`, {
      method: 'DELETE',
    });
  }

  async addTaskComment(taskId, body) {
    const res = await this.#api('/api/task-comments', {
      method: 'POST',
      body: JSON.stringify({ taskId, body }),
    });
    return mapCommentFromDb(res.comment);
  }

  async deleteTaskComment(commentId) {
    await this.#api(`/api/task-comments/${encodeURIComponent(commentId)}`, {
      method: 'DELETE',
    });
  }

  async pushInboxEvent(payload) {
    try {
      const res = await this.#api('/api/inbox', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      return res.event ? mapInboxEventFromDb(res.event) : null;
    } catch {
      return null;
    }
  }

  async markInboxRead(eventId) {
    await this.#api(`/api/inbox/${encodeURIComponent(eventId)}/read`, {
      method: 'POST',
      body: '{}',
    });
  }

  async markAllInboxRead() {
    await this.#api('/api/inbox/read-all', {
      method: 'POST',
      body: '{}',
    });
  }

  async rolloverIncompleteTasks(payload) {
    return this.#api('/api/tasks/rollover', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  }

  async saveGateItem(item) {
    const res = await this.#api(
      item.id ? `/api/gates/${encodeURIComponent(item.id)}` : '/api/gates',
      { method: item.id ? 'PATCH' : 'POST', body: JSON.stringify(item) },
    );
    return mapGateItemFromDb(res.gate);
  }

  async deleteGateItem(id) {
    await this.#api(`/api/gates/${encodeURIComponent(id)}`, { method: 'DELETE' });
  }

  async toggleOnboardingStep(_memberId, stepKey, completed) {
    await this.#api('/api/onboarding', {
      method: 'POST',
      body: JSON.stringify({ stepKey, completed }),
    });
  }

  async saveBomItem(item) {
    const res = await this.#api(
      item.id ? `/api/bom/${encodeURIComponent(item.id)}` : '/api/bom',
      { method: item.id ? 'PATCH' : 'POST', body: JSON.stringify(item) },
    );
    return mapBomItemFromDb(res.item);
  }

  async deleteBomItem(id) {
    await this.#api(`/api/bom/${encodeURIComponent(id)}`, { method: 'DELETE' });
  }

  async saveTestLog(item) {
    const res = await this.#api(
      item.id ? `/api/tests/${encodeURIComponent(item.id)}` : '/api/tests',
      { method: item.id ? 'PATCH' : 'POST', body: JSON.stringify(item) },
    );
    return mapTestLogFromDb(res.test);
  }

  async deleteTestLog(id) {
    await this.#api(`/api/tests/${encodeURIComponent(id)}`, { method: 'DELETE' });
  }

  async saveRiskItem(item) {
    const res = await this.#api(
      item.id ? `/api/risks/${encodeURIComponent(item.id)}` : '/api/risks',
      { method: item.id ? 'PATCH' : 'POST', body: JSON.stringify(item) },
    );
    return mapRiskItemFromDb(res.risk);
  }

  async deleteRiskItem(id) {
    await this.#api(`/api/risks/${encodeURIComponent(id)}`, { method: 'DELETE' });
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
    const res = await this.#api(
      itemInput.id ? `/api/shared-items/${encodeURIComponent(itemInput.id)}` : '/api/shared-items',
      {
        method: itemInput.id ? 'PATCH' : 'POST',
        body: JSON.stringify(itemInput),
      },
    );
    return mapSharedItemFromDb(res.sharedItem);
  }

  async deleteSharedItem(itemId) {
    await this.#api(`/api/shared-items/${encodeURIComponent(itemId)}`, {
      method: 'DELETE',
    });
  }

  async saveDriveDocument(docInput) {
    const res = await this.#api(
      docInput.id ? `/api/documents/${encodeURIComponent(docInput.id)}` : '/api/documents',
      {
        method: docInput.id ? 'PATCH' : 'POST',
        body: JSON.stringify(docInput),
      },
    );
    return mapDriveDocumentFromDb(res.document);
  }

  async deleteDriveDocument(docId) {
    await this.#api(`/api/documents/${encodeURIComponent(docId)}`, {
      method: 'DELETE',
    });
  }

  async updateActiveWeek(weekCode) {
    return this.#api('/api/portal-settings/week', {
      method: 'PATCH',
      body: JSON.stringify({ weekCode }),
    });
  }

  async updateMyProfile(profileInput) {
    const res = await this.#api('/api/profile', {
      method: 'PATCH',
      body: JSON.stringify(profileInput),
    });
    return res.profile;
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
