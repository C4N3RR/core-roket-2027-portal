// CORE Roket 2027 · Portal Ana Uygulama Denetleyicisi

import { createPortalBackend } from './backend.mjs';
import {
  clearUploadAttempt,
  pickAssignedGoogleFolder,
  requestGoogleDriveToken,
  uploadTaskDeliverable,
  verifyAssignedFolder,
  verifyDriveAccount,
} from './drive.mjs';
import {
  CATEGORY_LABELS,
  SHARED_CATEGORIES,
  computeTaskStatus,
  formatBytes,
  formatDateTimeShort,
  formatShortDate,
  parseResourceLines,
  serializeResourceLines,
} from './ui-helpers.mjs';

const state = {
  backend: null,
  context: null,
  activeTab: 'my-tasks',
  tasks: [],
  submissions: [],
  sharedItems: [],
  members: [],
  expandedTaskId: null,
  selectedFiles: new Map(), // taskId -> File
  taskErrors: new Map(), // taskId -> string
  taskRetryable: new Set(), // taskId
  uploadingTaskId: null,
  sharedCategory: 'all',
  filters: {
    week: 'all',
    member: 'all',
    status: 'all',
  },
  drive: {
    accessToken: '',
    expiresAt: 0,
    folderVerified: false,
  },
};

const els = {
  rolePill: document.querySelector('#role-pill'),
  primaryNav: document.querySelector('#primary-nav'),
  themeToggle: document.querySelector('#theme-toggle'),
  themeIcon: document.querySelector('#theme-toggle-icon'),
  themeLabel: document.querySelector('#theme-toggle-label'),
  signoutBtn: document.querySelector('#signout-btn'),
  globalBanner: document.querySelector('#global-banner'),
  loadingView: document.querySelector('#loading-view'),
  authView: document.querySelector('#auth-view'),
  googleSigninBtn: document.querySelector('#google-signin-btn'),
  authError: document.querySelector('#auth-error'),
  localPersonaBox: document.querySelector('#local-persona-box'),
  localPersonaList: document.querySelector('#local-persona-list'),
  gateView: document.querySelector('#gate-view'),
  gateBadge: document.querySelector('#gate-badge'),
  gateHeading: document.querySelector('#gate-heading'),
  gateCopy: document.querySelector('#gate-copy'),
  gateAccount: document.querySelector('#gate-account'),
  gateRefreshBtn: document.querySelector('#gate-refresh-btn'),
  gateSignoutBtn: document.querySelector('#gate-signout-btn'),
  myTasksView: document.querySelector('#my-tasks-view'),
  myTasksSubtitle: document.querySelector('#my-tasks-subtitle'),
  folderChip: document.querySelector('#folder-connection-chip'),
  myTasksList: document.querySelector('#my-tasks-list'),
  sharedView: document.querySelector('#shared-view'),
  openSharedModalBtn: document.querySelector('#open-shared-modal-btn'),
  sharedCategoryBar: document.querySelector('#shared-category-bar'),
  sharedForm: document.querySelector('#shared-form'),
  cancelSharedFormBtn: document.querySelector('#cancel-shared-form-btn'),
  sharedItemsList: document.querySelector('#shared-items-list'),
  captainSubmissionsView: document.querySelector('#captain-submissions-view'),
  submissionsSummary: document.querySelector('#submissions-summary'),
  quickAssignBtn: document.querySelector('#quick-assign-btn'),
  filterWeek: document.querySelector('#filter-week'),
  filterMember: document.querySelector('#filter-member'),
  filterStatus: document.querySelector('#filter-status'),
  captainSubmissionsTbody: document.querySelector('#captain-submissions-tbody'),
  captainTasksView: document.querySelector('#captain-tasks-view'),
  newTaskBtn: document.querySelector('#new-task-btn'),
  taskEditorForm: document.querySelector('#task-editor-form'),
  taskFormTitle: document.querySelector('#task-form-title'),
  cancelTaskFormBtn: document.querySelector('#cancel-task-form-btn'),
  taskAssigneeSelect: document.querySelector('#task-assignee-select'),
  saveTaskSubmitBtn: document.querySelector('#save-task-submit-btn'),
  captainTasksList: document.querySelector('#captain-tasks-list'),
  captainMembersView: document.querySelector('#captain-members-view'),
  newMemberBtn: document.querySelector('#new-member-btn'),
  memberEditorForm: document.querySelector('#member-editor-form'),
  memberFormTitle: document.querySelector('#member-form-title'),
  cancelMemberFormBtn: document.querySelector('#cancel-member-form-btn'),
  captainMembersList: document.querySelector('#captain-members-list'),
};

function el(tag, className = '', text = '') {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== '') node.textContent = text;
  return node;
}

function showBanner(message, tone = 'info') {
  if (!message) {
    els.globalBanner.hidden = true;
    els.globalBanner.textContent = '';
    return;
  }
  els.globalBanner.dataset.tone = tone;
  els.globalBanner.textContent = message;
  els.globalBanner.hidden = false;
}

function syncThemeControls() {
  const isDark = document.documentElement.dataset.theme === 'dark';
  els.themeToggle.setAttribute('aria-pressed', String(isDark));
  els.themeIcon.textContent = isDark ? '☀' : '◐';
  els.themeLabel.textContent = isDark ? 'Açık' : 'Koyu';
}

function toggleTheme() {
  const next = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
  document.documentElement.dataset.theme = next;
  try {
    localStorage.setItem('core_roket_theme', next);
  } catch {
    // yoksay
  }
  syncThemeControls();
}

function hideAllViews() {
  els.loadingView.hidden = true;
  els.authView.hidden = true;
  els.gateView.hidden = true;
  els.myTasksView.hidden = true;
  els.sharedView.hidden = true;
  els.captainSubmissionsView.hidden = true;
  els.captainTasksView.hidden = true;
  els.captainMembersView.hidden = true;
}

function resetDriveSession() {
  state.drive = {
    accessToken: '',
    expiresAt: 0,
    folderVerified: false,
  };
}

function getDriveRequestConfig() {
  const localOrigin = state.context?.driveConfig?.localDriveOrigin;
  return localOrigin ? { driveOrigin: localOrigin } : {};
}

function hasValidDriveToken() {
  return Boolean(state.drive.accessToken && state.drive.expiresAt > Date.now() + 10000);
}

async function ensureAssignedFolderConnected() {
  const member = state.context?.member;
  const driveCfg = state.context?.driveConfig ?? {};

  if (!member?.driveFolderId) {
    throw new Error('Hesabına henüz kişisel Drive teslim klasörü atanmamış. Kaptan ile iletişime geç.');
  }

  const reqConfig = getDriveRequestConfig();

  // 1. Yerel doğrulama simülatörü oturumu (yalnızca localhost sentetik profil testi)
  if (driveCfg.simulatedDriveToken && driveCfg.localDriveOrigin) {
    const token = driveCfg.simulatedDriveToken;
    if (!member.pickerBoundAt) {
      await verifyAssignedFolder(
        token,
        member.driveFolderId,
        member.driveFolderId,
        driveCfg.sandboxParentId || null,
        reqConfig,
      );
      const bindRes = await state.backend.bindPickerFolder(member.driveFolderId);
      member.pickerBoundAt = bindRes.pickerBoundAt || new Date().toISOString();
    } else {
      await verifyAssignedFolder(
        token,
        member.driveFolderId,
        member.driveFolderId,
        driveCfg.sandboxParentId || null,
        reqConfig,
      );
    }
    state.drive = {
      accessToken: token,
      expiresAt: Date.now() + 3600_000,
      folderVerified: true,
    };
    renderFolderChip();
    return token;
  }

  // 2. Gerçek Google OAuth (drive.file) + Google Picker akışı
  let token = hasValidDriveToken() ? state.drive.accessToken : '';
  if (!token) {
    const tokenResult = await requestGoogleDriveToken({
      clientId: driveCfg.clientId,
      loginHint: member.email,
    });
    await verifyDriveAccount(tokenResult.accessToken, member.email, reqConfig);
    token = tokenResult.accessToken;
    state.drive.accessToken = token;
    state.drive.expiresAt = tokenResult.expiresAt;
  }

  // Daha önce Picker ile bağlanmışsa doğrudan yetki kontrolü dene; değilse Google Picker aç
  if (member.pickerBoundAt) {
    try {
      await verifyAssignedFolder(
        token,
        member.driveFolderId,
        member.driveFolderId,
        driveCfg.sandboxParentId || null,
        reqConfig,
      );
      state.drive.folderVerified = true;
      renderFolderChip();
      return token;
    } catch {
      // Picker yetkisi düşmüş olabilir; yeniden Picker ile seçtir
    }
  }

  const folderHint = (member.driveFolderLabel || '').split('/').pop()?.trim() || '';
  const pickedFolderId = await pickAssignedGoogleFolder({
    accessToken: token,
    projectNumber: driveCfg.projectNumber,
    pickerKey: driveCfg.pickerKey,
    folderQueryHint: folderHint,
  });

  await verifyAssignedFolder(
    token,
    member.driveFolderId,
    pickedFolderId,
    driveCfg.sandboxParentId || null,
    reqConfig,
  );
  const bindRes = await state.backend.bindPickerFolder(pickedFolderId);
  member.pickerBoundAt = bindRes.pickerBoundAt || new Date().toISOString();
  state.drive.folderVerified = true;
  renderFolderChip();
  return token;
}

function getSubmissionByTask(taskId) {
  return state.submissions.find((s) => s.taskId === taskId) ?? null;
}

function getNavigationTabs() {
  const role = state.context?.member?.role;
  if (role === 'captain') {
    const tabs = [
      { id: 'captain-submissions', label: 'Teslimler' },
      { id: 'captain-tasks', label: 'Görevler' },
      { id: 'shared', label: 'Ortak Alan' },
      { id: 'captain-members', label: 'Üyeler' },
    ];
    const hasOwnTasks = state.tasks.some((t) => t.assigneeId === state.context.member.id);
    if (hasOwnTasks) {
      tabs.splice(2, 0, { id: 'my-tasks', label: 'Görevlerim' });
    }
    return tabs;
  }
  return [
    { id: 'my-tasks', label: 'Görevlerim' },
    { id: 'shared', label: 'Ortak Alan' },
  ];
}

function renderTopbar() {
  const activeMember = state.context?.status === 'active' ? state.context.member : null;
  if (!activeMember) {
    els.primaryNav.hidden = true;
    els.rolePill.hidden = true;
    els.signoutBtn.hidden = !state.context?.authenticated;
    return;
  }

  els.signoutBtn.hidden = false;
  els.rolePill.hidden = false;
  els.rolePill.textContent = activeMember.role === 'captain'
    ? `Kaptan · ${activeMember.displayName}`
    : activeMember.displayName;

  const tabs = getNavigationTabs();
  if (!tabs.some((t) => t.id === state.activeTab)) {
    state.activeTab = activeMember.role === 'captain' ? 'captain-submissions' : 'my-tasks';
  }

  els.primaryNav.replaceChildren();
  for (const tab of tabs) {
    const btn = el('button', 'nav-tab', tab.label);
    btn.type = 'button';
    if (tab.id === state.activeTab) {
      btn.setAttribute('aria-current', 'page');
    }
    btn.addEventListener('click', () => {
      state.activeTab = tab.id;
      showBanner('');
      renderActiveSection();
      renderTopbar();
    });
    els.primaryNav.append(btn);
  }
  els.primaryNav.hidden = false;
}

function renderAuthView() {
  hideAllViews();
  renderTopbar();
  els.authView.hidden = false;
  els.authError.hidden = true;

  if (state.backend.mode === 'local' && state.backend.personas.length > 0) {
    els.localPersonaList.replaceChildren();
    for (const persona of state.backend.personas) {
      const btn = el('button', 'persona-btn');
      btn.type = 'button';
      btn.dataset.personaKey = persona.key;
      const nameSpan = el('strong', '', persona.label);
      const descSmall = el('small', '', persona.note);
      btn.append(nameSpan, descSmall);
      btn.addEventListener('click', async () => {
        btn.disabled = true;
        try {
          await state.backend.signInWithPersona(persona.key);
          resetDriveSession();
          await refreshSession();
        } catch (err) {
          els.authError.textContent = err.message;
          els.authError.hidden = false;
        } finally {
          btn.disabled = false;
        }
      });
      els.localPersonaList.append(btn);
    }
    els.localPersonaBox.hidden = false;
  } else {
    els.localPersonaBox.hidden = true;
  }

  if (state.backend.mode === 'supabase' && !state.backend.isConfigured()) {
    els.authError.textContent = 'Portal sunucu bağlantısı (runtime-config.json) yapılandırılmadı.';
    els.authError.hidden = false;
  }
}

function renderGateView() {
  hideAllViews();
  renderTopbar();
  const isRevoked = state.context?.status === 'revoked';
  els.gateBadge.dataset.tone = isRevoked ? 'revoked' : 'pending';
  els.gateBadge.textContent = isRevoked ? 'Erişim kapalı' : 'Onay bekliyor';
  els.gateHeading.textContent = isRevoked
    ? 'Portal erişimin kaldırıldı'
    : 'Üyelik onayı bekleniyor';
  els.gateCopy.textContent = isRevoked
    ? 'Bu hesabın takım portalı yetkisi sonlandırılmış. Yanlışlık olduğunu düşünüyorsan kaptanla iletişime geç.'
    : 'Hesabın henüz aktif üye listesinde onaylanmadı. Kaptan onaylayıp Drive klasörünü bağladığında görevler ve ortak alan açılır.';
  els.gateAccount.textContent = state.context?.email ? `Hesap: ${state.context.email}` : '';
  els.gateView.hidden = false;
}

function renderFolderChip() {
  const member = state.context?.member;
  els.folderChip.replaceChildren();
  if (!member) return;

  if (!member.driveFolderId) {
    els.folderChip.textContent = 'Drive klasörü henüz atanmadı';
    return;
  }

  const labelText = member.driveFolderLabel || 'Kişisel Drive klasörü';
  if (state.drive.folderVerified && hasValidDriveToken()) {
    const dot = el('span', 'status-pill', 'Klasör bağlı');
    dot.dataset.tone = 'submitted';
    const text = el('span', '', labelText);
    els.folderChip.append(dot, text);
    return;
  }

  const text = el('span', '', member.pickerBoundAt ? `${labelText} · Hazır` : 'İlk teslimde klasörü bağla');
  const connectBtn = el('button', 'secondary-btn compact-btn', 'Klasörü bağla');
  connectBtn.type = 'button';
  connectBtn.addEventListener('click', async () => {
    connectBtn.disabled = true;
    showBanner('');
    try {
      await ensureAssignedFolderConnected();
      showBanner('Kişisel teslim klasörü doğrulandı.', 'success');
      renderMyTasks();
    } catch (err) {
      showBanner(err.message, 'error');
    } finally {
      connectBtn.disabled = false;
    }
  });
  els.folderChip.append(text, connectBtn);
}

function renderMyTasks() {
  const member = state.context.member;
  const currentWeek = state.context.driveConfig?.currentWeekCode || '';
  const myTasks = state.tasks.filter((t) => t.assigneeId === member.id && t.published !== false);

  renderFolderChip();
  els.myTasksList.replaceChildren();

  if (!myTasks.length) {
    els.myTasksSubtitle.textContent = 'Atanmış aktif görev bulunmuyor';
    els.myTasksList.append(el('div', 'card empty-state', 'Bu hafta için henüz kişisel görev atanmadı.'));
    return;
  }

  const firstWeekLabel = myTasks.find((t) => t.weekCode === currentWeek)?.weekLabel || myTasks[0].weekLabel;
  els.myTasksSubtitle.textContent = firstWeekLabel;

  let lastWeek = '';
  for (const task of myTasks) {
    if (task.weekLabel !== lastWeek && myTasks.some((t) => t.weekLabel !== firstWeekLabel)) {
      lastWeek = task.weekLabel;
      els.myTasksList.append(el('p', 'week-group-label', task.weekLabel));
    }

    const submission = getSubmissionByTask(task.id);
    const statusInfo = computeTaskStatus(task, submission);
    const isExpanded = state.expandedTaskId === task.id;

    const card = el('article', 'task-card');
    card.setAttribute('role', 'listitem');
    card.dataset.expanded = String(isExpanded);
    card.dataset.taskId = task.id;

    // Tek satır özet: görev adı, son tarih ve okunaklı yazılı durum + eylem düğmesi
    const row = el('div', 'task-row');
    const rowMain = el('div', 'task-row-main');

    const titleBtn = el('button', 'task-title-btn', task.title);
    titleBtn.type = 'button';
    titleBtn.setAttribute('aria-expanded', String(isExpanded));

    const meta = el('span', 'task-meta-inline');
    const dueText = el('span', '', formatShortDate(task.dueDate));
    const sep = el('span', '', '·');
    sep.setAttribute('aria-hidden', 'true');
    const pill = el('span', 'status-pill', statusInfo.label);
    pill.dataset.tone = statusInfo.tone;
    meta.append(dueText, sep, pill);

    rowMain.append(titleBtn, meta);

    const toggleActionBtn = el(
      'button',
      submission ? 'secondary-btn compact-btn' : 'primary-btn compact-btn',
      isExpanded ? 'Kapat' : (submission ? 'Teslimi gör' : 'Teslim yükle'),
    );
    toggleActionBtn.type = 'button';

    const toggleExpand = () => {
      state.expandedTaskId = state.expandedTaskId === task.id ? null : task.id;
      renderMyTasks();
    };
    titleBtn.addEventListener('click', toggleExpand);
    toggleActionBtn.addEventListener('click', toggleExpand);

    row.append(rowMain, toggleActionBtn);
    card.append(row);

    if (isExpanded) {
      const detail = el('div', 'task-detail');

      const infoGrid = el('div', 'detail-grid');
      const outCol = el('div');
      outCol.append(
        el('span', 'detail-label', 'Beklenen çıktı'),
        el('p', 'detail-value', task.expectedOutput),
      );
      const dueCol = el('div');
      dueCol.append(
        el('span', 'detail-label', 'Son teslim tarihi'),
        el('p', 'detail-value', `${formatShortDate(task.dueDate)} (${task.weekLabel})`),
      );
      infoGrid.append(outCol, dueCol);
      detail.append(infoGrid);

      if (task.resourceLinks?.length) {
        const resWrap = el('div');
        resWrap.append(el('span', 'detail-label', 'İlgili kaynaklar'));
        const ul = el('ul', 'resource-list');
        for (const link of task.resourceLinks) {
          const li = el('li');
          const a = el('a', 'resource-link', link.title || 'Kaynağı aç');
          a.href = link.url;
          a.target = '_blank';
          a.rel = 'noopener noreferrer';
          li.append(a);
          ul.append(li);
        }
        resWrap.append(ul);
        detail.append(resWrap);
      }

      if (submission) {
        const receipt = el('div', 'submission-receipt');
        const info = el(
          'span',
          '',
          `${submission.fileName} (${formatBytes(submission.fileSizeBytes)}) · ${formatDateTimeShort(submission.submittedAt)}`,
        );
        const openLink = el('a', '', 'Drive’da aç');
        openLink.href = submission.driveWebUrl;
        openLink.target = '_blank';
        openLink.rel = 'noopener noreferrer';
        receipt.append(info, openLink);
        detail.append(receipt);
      }

      // Dosya seçme ve Drive klasörüne yükleme kutusu
      const uploadBox = el('div', 'upload-box');
      const targetHint = el(
        'span',
        'detail-label',
        submission ? 'Teslimi güncelle (kişisel Drive klasörüne yüklenir)' : 'Kişisel Drive klasörüne teslim yükle',
      );
      uploadBox.append(targetHint);

      const controls = el('div', 'upload-controls');
      const fileInput = document.createElement('input');
      fileInput.type = 'file';
      fileInput.setAttribute('aria-label', `${task.title} için teslim dosyası seç`);

      const existingSelected = state.selectedFiles.get(task.id);
      const isUploading = state.uploadingTaskId === task.id;
      const isRetry = state.taskRetryable.has(task.id);

      const uploadBtn = el(
        'button',
        'primary-btn compact-btn',
        isUploading
          ? 'Drive’a yükleniyor…'
          : isRetry
            ? 'Yeniden dene'
            : 'Teslim yükle',
      );
      uploadBtn.type = 'button';
      uploadBtn.disabled = isUploading || (!existingSelected && !fileInput.files?.length);

      fileInput.addEventListener('change', () => {
        const chosen = fileInput.files?.[0] ?? null;
        if (chosen) {
          state.selectedFiles.set(task.id, chosen);
          state.taskErrors.delete(task.id);
          state.taskRetryable.delete(task.id);
          uploadBtn.disabled = false;
          uploadBtn.textContent = 'Teslim yükle';
        } else {
          state.selectedFiles.delete(task.id);
          uploadBtn.disabled = true;
        }
      });

      if (existingSelected) {
        const selectedLabel = el('small', 'muted-copy', `Seçili dosya: ${existingSelected.name} (${formatBytes(existingSelected.size)})`);
        uploadBox.append(selectedLabel);
      }

      uploadBtn.addEventListener('click', () => handleTaskUpload(task.id));

      controls.append(fileInput, uploadBtn);
      uploadBox.append(controls);

      const taskErr = state.taskErrors.get(task.id);
      if (taskErr) {
        const errNode = el('p', 'inline-feedback error-text', taskErr);
        errNode.setAttribute('role', 'alert');
        uploadBox.append(errNode);
      }

      detail.append(uploadBox);
      card.append(detail);
    }

    els.myTasksList.append(card);
  }
}

async function handleTaskUpload(taskId) {
  const file = state.selectedFiles.get(taskId);
  if (!file) {
    state.taskErrors.set(taskId, 'Önce yüklenecek dosyayı seç.');
    renderMyTasks();
    return;
  }

  state.uploadingTaskId = taskId;
  state.taskErrors.delete(taskId);
  renderMyTasks();

  const member = state.context.member;
  const driveCfg = state.context.driveConfig ?? {};

  try {
    const accessToken = await ensureAssignedFolderConnected();
    const verifiedUpload = await uploadTaskDeliverable({
      token: accessToken,
      memberId: member.id,
      taskId,
      folderId: member.driveFolderId,
      expectedParentId: driveCfg.sandboxParentId || null,
      file,
      config: getDriveRequestConfig(),
    });

    const savedSubmission = await state.backend.recordSubmission(verifiedUpload, accessToken);
    clearUploadAttempt(verifiedUpload.signature);

    // Bellekteki teslim listesini tekilleştirerek güncelle
    const idx = state.submissions.findIndex((s) => s.taskId === taskId && s.memberId === member.id);
    if (idx >= 0) {
      state.submissions[idx] = savedSubmission;
    } else {
      state.submissions.unshift(savedSubmission);
    }

    state.selectedFiles.delete(taskId);
    state.taskRetryable.delete(taskId);
    state.taskErrors.delete(taskId);
    showBanner(`${savedSubmission.fileName} doğrulandı ve teslim edildi olarak kaydedildi.`, 'success');
  } catch (err) {
    if (err.status === 401 || err.status === 403) {
      resetDriveSession();
      state.taskRetryable.delete(taskId);
    } else {
      state.taskRetryable.add(taskId);
    }
    state.taskErrors.set(taskId, err.message || 'Yükleme tamamlanamadı.');
  } finally {
    state.uploadingTaskId = null;
    renderMyTasks();
  }
}

function renderSharedView() {
  const isCaptain = state.context?.member?.role === 'captain';
  els.openSharedModalBtn.hidden = !isCaptain;

  els.sharedCategoryBar.replaceChildren();
  for (const cat of SHARED_CATEGORIES) {
    const pill = el('button', 'filter-pill', cat.label);
    pill.type = 'button';
    pill.setAttribute('aria-pressed', String(state.sharedCategory === cat.id));
    pill.addEventListener('click', () => {
      state.sharedCategory = cat.id;
      renderSharedView();
    });
    els.sharedCategoryBar.append(pill);
  }

  const visibleItems = state.sharedCategory === 'all'
    ? state.sharedItems
    : state.sharedItems.filter((item) => item.category === state.sharedCategory);

  els.sharedItemsList.replaceChildren();
  if (!visibleItems.length) {
    els.sharedItemsList.append(el('div', 'card empty-state', 'Bu kategoride henüz kayıt yok.'));
    return;
  }

  for (const item of visibleItems) {
    const card = el('article', 'card shared-card');
    const top = el('div', 'shared-card-top');
    const catTag = el('span', 'category-tag', CATEGORY_LABELS[item.category] || item.category);
    const dateTag = el('span', '', item.eventLabel || formatShortDate(item.createdAt));
    top.append(catTag, dateTag);

    const title = el('h2', '', item.title);
    card.append(top, title);

    if (item.summary) {
      card.append(el('p', 'muted-copy', item.summary));
    }

    if (item.externalUrl) {
      const link = el('a', 'table-link', 'Belgeyi aç →');
      link.href = item.externalUrl;
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      card.append(link);
    }

    els.sharedItemsList.append(card);
  }
}

function populateCaptainFilters() {
  const weeks = [];
  const seenWeeks = new Set();
  for (const t of state.tasks) {
    if (!seenWeeks.has(t.weekCode)) {
      seenWeeks.add(t.weekCode);
      weeks.push({ code: t.weekCode, label: t.weekLabel });
    }
  }

  const prevWeek = state.filters.week;
  els.filterWeek.replaceChildren();
  els.filterWeek.append(new Option('Tüm haftalar', 'all'));
  for (const w of weeks) {
    els.filterWeek.append(new Option(w.label, w.code));
  }
  els.filterWeek.value = seenWeeks.has(prevWeek) ? prevWeek : 'all';
  state.filters.week = els.filterWeek.value;

  const activeMembers = state.members.filter((m) => m.status === 'active');
  const prevMember = state.filters.member;
  els.filterMember.replaceChildren();
  els.filterMember.append(new Option('Tüm üyeler', 'all'));
  for (const m of activeMembers) {
    els.filterMember.append(new Option(m.displayName, m.id));
  }
  els.filterMember.value = activeMembers.some((m) => m.id === prevMember) ? prevMember : 'all';
  state.filters.member = els.filterMember.value;

  els.filterStatus.value = state.filters.status;
}

function renderCaptainSubmissions() {
  populateCaptainFilters();

  const memberMap = new Map(state.members.map((m) => [m.id, m]));
  const rows = state.tasks
    .map((task) => {
      const member = memberMap.get(task.assigneeId);
      const submission = state.submissions.find((s) => s.taskId === task.id && s.memberId === task.assigneeId) ?? null;
      const statusInfo = computeTaskStatus(task, submission);
      return { task, member, submission, statusInfo };
    })
    .filter((entry) => {
      if (state.filters.week !== 'all' && entry.task.weekCode !== state.filters.week) return false;
      if (state.filters.member !== 'all' && entry.task.assigneeId !== state.filters.member) return false;
      if (state.filters.status !== 'all' && entry.statusInfo.code !== state.filters.status) return false;
      return true;
    });

  const submittedCount = rows.filter((r) => r.submission).length;
  els.submissionsSummary.textContent = `${rows.length} görev · ${submittedCount} teslim edildi`;

  els.captainSubmissionsTbody.replaceChildren();
  if (!rows.length) {
    const tr = el('tr');
    const td = el('td', 'empty-state', 'Seçili filtrelere uyan görev veya teslim bulunamadı.');
    td.colSpan = 5;
    tr.append(td);
    els.captainSubmissionsTbody.append(tr);
    return;
  }

  for (const { task, member, submission, statusInfo } of rows) {
    const tr = el('tr');

    const tdMember = el('td', '', member?.displayName || 'Üye');
    tdMember.dataset.label = 'Üye';

    const tdTask = el('td', '', task.title);
    tdTask.dataset.label = 'Görev';

    const tdDue = el('td', '', `${task.weekCode} · ${formatShortDate(task.dueDate)}`);
    tdDue.dataset.label = 'Son Tarih';

    const tdStatus = el('td');
    tdStatus.dataset.label = 'Durum';
    const pill = el('span', 'status-pill', statusInfo.label);
    pill.dataset.tone = statusInfo.tone;
    tdStatus.append(pill);

    const tdFile = el('td');
    tdFile.dataset.label = 'Teslim';
    if (submission) {
      const link = el('a', 'table-link', `${submission.fileName} (${formatDateTimeShort(submission.submittedAt)})`);
      link.href = submission.driveWebUrl;
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      tdFile.append(link);
    } else {
      tdFile.append(el('span', 'muted-copy', '—'));
    }

    tr.append(tdMember, tdTask, tdDue, tdStatus, tdFile);
    els.captainSubmissionsTbody.append(tr);
  }
}

function openTaskEditor(task = null) {
  const assignable = state.members.filter((m) => m.status === 'active');
  els.taskAssigneeSelect.replaceChildren();
  for (const m of assignable) {
    els.taskAssigneeSelect.append(new Option(`${m.displayName} (${m.subteam})`, m.id));
  }

  const form = els.taskEditorForm;
  form.reset();
  form.elements.id.value = task?.id || '';
  form.elements.weekCode.value = task?.weekCode || state.context?.driveConfig?.currentWeekCode || '2026-W50';
  form.elements.weekLabel.value = task?.weekLabel || 'Bu hafta · 7–13 Aralık';
  if (task?.assigneeId) {
    form.elements.assigneeId.value = task.assigneeId;
  }
  form.elements.dueDate.value = task?.dueDate || '2026-12-11';
  form.elements.title.value = task?.title || '';
  form.elements.expectedOutput.value = task?.expectedOutput || '';
  form.elements.resourcesRaw.value = serializeResourceLines(task?.resourceLinks || []);

  els.taskFormTitle.textContent = task ? 'Görevi düzenle' : 'Haftalık görev ata';
  els.saveTaskSubmitBtn.textContent = task ? 'Değişiklikleri kaydet' : 'Görevi yayımla';
  form.hidden = false;
  form.elements.title.focus();
}

function renderCaptainTasks() {
  const memberMap = new Map(state.members.map((m) => [m.id, m]));
  els.captainTasksList.replaceChildren();

  if (!state.tasks.length) {
    els.captainTasksList.append(el('div', 'card empty-state', 'Henüz yayımlanmış görev yok.'));
    return;
  }

  for (const task of state.tasks) {
    const assignee = memberMap.get(task.assigneeId);
    const submission = state.submissions.find((s) => s.taskId === task.id && s.memberId === task.assigneeId);
    const statusInfo = computeTaskStatus(task, submission);

    const card = el('article', 'task-card');
    const row = el('div', 'task-row');
    const main = el('div', 'task-row-main');

    const title = el('strong', '', `${task.title} — ${assignee?.displayName || 'Üye'}`);
    const meta = el('span', 'task-meta-inline');
    const statusBadge = el('span', 'status-pill', statusInfo.label);
    statusBadge.dataset.tone = statusInfo.tone;
    meta.append(
      el('span', '', `${task.weekLabel} · Son: ${formatShortDate(task.dueDate)}`),
      statusBadge,
    );

    main.append(title, meta);

    const editBtn = el('button', 'secondary-btn compact-btn', 'Düzenle');
    editBtn.type = 'button';
    editBtn.addEventListener('click', () => openTaskEditor(task));

    row.append(main, editBtn);
    card.append(row);
    els.captainTasksList.append(card);
  }
}

function openMemberEditor(member = null) {
  const form = els.memberEditorForm;
  form.reset();
  form.elements.id.value = member?.id || '';
  form.elements.displayName.value = member?.displayName || '';
  form.elements.email.value = member?.email || '';
  form.elements.subteam.value = member?.subteam || 'Genel';
  form.elements.status.value = member?.status || 'active';
  form.elements.driveFolderId.value = member?.driveFolderId || '';
  form.elements.driveFolderLabel.value = member?.driveFolderLabel || '';
  form.elements.role.value = member?.role || 'member';

  els.memberFormTitle.textContent = member ? 'Üye ve klasör yetkisini düzenle' : 'Yeni üye ekle';
  form.hidden = false;
  form.elements.displayName.focus();
}

function renderCaptainMembers() {
  els.captainMembersList.replaceChildren();

  for (const m of state.members) {
    const card = el('article', 'card member-card');
    const info = el('div', 'member-info');
    info.append(
      el('strong', '', `${m.displayName} (${m.subteam})`),
      el('small', '', `${m.email} · ${m.driveFolderLabel || (m.driveFolderId ? 'Klasör eşlendi' : 'Klasör atanmadı')}`),
    );

    const actions = el('div', 'row-actions');
    const statusMap = {
      active: { label: m.role === 'captain' ? 'Kaptan · Aktif' : 'Onaylı', tone: 'active' },
      pending: { label: 'Onay bekliyor', tone: 'pending' },
      revoked: { label: 'Erişim kapalı', tone: 'revoked' },
    };
    const st = statusMap[m.status] || statusMap.pending;
    const pill = el('span', 'status-pill', st.label);
    pill.dataset.tone = st.tone;

    const editBtn = el('button', 'secondary-btn compact-btn', m.status === 'pending' ? 'Onayla / Eşle' : 'Düzenle');
    editBtn.type = 'button';
    editBtn.addEventListener('click', () => openMemberEditor(m));

    actions.append(pill, editBtn);

    if (m.id !== state.context.member.id && m.status === 'active') {
      const revokeBtn = el('button', 'danger-btn compact-btn', 'Erişimi kaldır');
      revokeBtn.type = 'button';
      revokeBtn.addEventListener('click', async () => {
        revokeBtn.disabled = true;
        try {
          const updated = await state.backend.saveMember({ ...m, status: 'revoked' });
          const idx = state.members.findIndex((item) => item.id === m.id);
          if (idx >= 0) state.members[idx] = updated;
          showBanner(`${m.displayName} için portal erişimi kaldırıldı.`, 'info');
          renderCaptainMembers();
        } catch (err) {
          showBanner(err.message, 'error');
          revokeBtn.disabled = false;
        }
      });
      actions.append(revokeBtn);
    }

    card.append(info, actions);
    els.captainMembersList.append(card);
  }
}

function renderActiveSection() {
  hideAllViews();
  renderTopbar();

  switch (state.activeTab) {
    case 'my-tasks':
      renderMyTasks();
      els.myTasksView.hidden = false;
      break;
    case 'shared':
      renderSharedView();
      els.sharedView.hidden = false;
      break;
    case 'captain-submissions':
      renderCaptainSubmissions();
      els.captainSubmissionsView.hidden = false;
      break;
    case 'captain-tasks':
      renderCaptainTasks();
      els.captainTasksView.hidden = false;
      break;
    case 'captain-members':
      renderCaptainMembers();
      els.captainMembersView.hidden = false;
      break;
    default:
      renderMyTasks();
      els.myTasksView.hidden = false;
  }
}

async function refreshSession() {
  hideAllViews();
  els.loadingView.hidden = false;
  showBanner('');

  try {
    const context = await state.backend.getSessionContext();
    state.context = context;

    if (!context?.authenticated) {
      renderAuthView();
      return;
    }

    if (context.status !== 'active' || !context.member) {
      renderGateView();
      return;
    }

    const data = await state.backend.loadWorkspaceData(context.member.role);
    state.tasks = data.tasks;
    state.submissions = data.submissions;
    state.sharedItems = data.sharedItems;
    state.members = data.members;

    state.activeTab = context.member.role === 'captain' ? 'captain-submissions' : 'my-tasks';
    renderActiveSection();
  } catch (err) {
    renderAuthView();
    els.authError.textContent = err.message || 'Oturum yüklenemedi.';
    els.authError.hidden = false;
  }
}

function bindEvents() {
  els.themeToggle.addEventListener('click', toggleTheme);

  const doSignOut = async () => {
    resetDriveSession();
    state.expandedTaskId = null;
    state.selectedFiles.clear();
    state.taskErrors.clear();
    state.taskRetryable.clear();
    await state.backend.signOut();
    await refreshSession();
  };

  els.signoutBtn.addEventListener('click', doSignOut);
  els.gateSignoutBtn.addEventListener('click', doSignOut);
  els.gateRefreshBtn.addEventListener('click', refreshSession);

  els.googleSigninBtn.addEventListener('click', async () => {
    els.authError.hidden = true;
    if (state.backend.mode === 'supabase') {
      try {
        state.backend.startGoogleSignIn();
      } catch (err) {
        els.authError.textContent = err.message;
        els.authError.hidden = false;
      }
      return;
    }

    // Local modda gerçek Google test istemcisi tanımlıysa GIS ile oturum aç
    if (state.backend.hasGoogleSandbox && state.backend.googleClientId) {
      els.googleSigninBtn.disabled = true;
      try {
        const tokenRes = await requestGoogleDriveToken({ clientId: state.backend.googleClientId });
        await state.backend.signInWithGoogleAccessToken(tokenRes.accessToken);
        state.drive.accessToken = tokenRes.accessToken;
        state.drive.expiresAt = tokenRes.expiresAt;
        await refreshSession();
      } catch (err) {
        els.authError.textContent = err.message;
        els.authError.hidden = false;
      } finally {
        els.googleSigninBtn.disabled = false;
      }
    } else {
      els.authError.textContent = 'Google istemcisi tanımlı değil; aşağıdaki yerel doğrulama profillerinden birini seç.';
      els.authError.hidden = false;
    }
  });

  // Kaptan filtreleri
  els.filterWeek.addEventListener('change', () => {
    state.filters.week = els.filterWeek.value;
    renderCaptainSubmissions();
  });
  els.filterMember.addEventListener('change', () => {
    state.filters.member = els.filterMember.value;
    renderCaptainSubmissions();
  });
  els.filterStatus.addEventListener('change', () => {
    state.filters.status = els.filterStatus.value;
    renderCaptainSubmissions();
  });

  // Kaptan hızlı görev ata
  els.quickAssignBtn.addEventListener('click', () => {
    state.activeTab = 'captain-tasks';
    renderActiveSection();
    openTaskEditor(null);
  });

  els.newTaskBtn.addEventListener('click', () => openTaskEditor(null));
  els.cancelTaskFormBtn.addEventListener('click', () => {
    els.taskEditorForm.hidden = true;
  });

  els.taskEditorForm.addEventListener('submit', async (event) => {
    event.preventDefault();
    const form = els.taskEditorForm;
    const submitBtn = els.saveTaskSubmitBtn;
    submitBtn.disabled = true;

    try {
      const saved = await state.backend.saveTask({
        id: form.elements.id.value || undefined,
        weekCode: form.elements.weekCode.value.trim(),
        weekLabel: form.elements.weekLabel.value.trim(),
        assigneeId: form.elements.assigneeId.value,
        dueDate: form.elements.dueDate.value,
        title: form.elements.title.value.trim(),
        expectedOutput: form.elements.expectedOutput.value.trim(),
        resourceLinks: parseResourceLines(form.elements.resourcesRaw.value),
        published: true,
      });

      const idx = state.tasks.findIndex((t) => t.id === saved.id);
      if (idx >= 0) {
        state.tasks[idx] = saved;
      } else {
        state.tasks.unshift(saved);
      }

      form.hidden = true;
      showBanner('Haftalık görev kaydedildi.', 'success');
      renderCaptainTasks();
    } catch (err) {
      showBanner(err.message, 'error');
    } finally {
      submitBtn.disabled = false;
    }
  });

  // Kaptan üye yönetimi
  els.newMemberBtn.addEventListener('click', () => openMemberEditor(null));
  els.cancelMemberFormBtn.addEventListener('click', () => {
    els.memberEditorForm.hidden = true;
  });

  els.memberEditorForm.addEventListener('submit', async (event) => {
    event.preventDefault();
    const form = els.memberEditorForm;
    try {
      const saved = await state.backend.saveMember({
        id: form.elements.id.value || undefined,
        displayName: form.elements.displayName.value,
        email: form.elements.email.value,
        subteam: form.elements.subteam.value,
        status: form.elements.status.value,
        driveFolderId: form.elements.driveFolderId.value,
        driveFolderLabel: form.elements.driveFolderLabel.value,
        role: form.elements.role.value || 'member',
      });
      const idx = state.members.findIndex((m) => m.id === saved.id);
      if (idx >= 0) {
        state.members[idx] = saved;
      } else {
        state.members.push(saved);
      }
      form.hidden = true;
      showBanner(`${saved.displayName} kaydı güncellendi.`, 'success');
      renderCaptainMembers();
    } catch (err) {
      showBanner(err.message, 'error');
    }
  });

  // Ortak Alan içerik formu
  els.openSharedModalBtn.addEventListener('click', () => {
    els.sharedForm.reset();
    els.sharedForm.hidden = false;
    els.sharedForm.elements.title.focus();
  });
  els.cancelSharedFormBtn.addEventListener('click', () => {
    els.sharedForm.hidden = true;
  });

  els.sharedForm.addEventListener('submit', async (event) => {
    event.preventDefault();
    const form = els.sharedForm;
    try {
      const saved = await state.backend.saveSharedItem({
        category: form.elements.category.value,
        eventLabel: form.elements.eventLabel.value,
        title: form.elements.title.value,
        summary: form.elements.summary.value,
        externalUrl: form.elements.externalUrl.value,
        pinned: form.elements.pinned.checked,
      });
      state.sharedItems.unshift(saved);
      form.hidden = true;
      showBanner('Ortak alan kaydı yayımlandı.', 'success');
      renderSharedView();
    } catch (err) {
      showBanner(err.message, 'error');
    }
  });
}

async function init() {
  syncThemeControls();
  bindEvents();
  state.backend = await createPortalBackend();
  await refreshSession();
}

init();
