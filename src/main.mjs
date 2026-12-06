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
import { icon } from './icons.mjs';
import {
  CATEGORY_LABELS,
  PRIORITY_META,
  SHARED_CATEGORIES,
  SUBTEAM_OPTIONS,
  buildSubmissionsCsv,
  computeCountdown,
  computeTaskStatus,
  extractDriveFolderId,
  formatBytes,
  formatDateTimeShort,
  formatShortDate,
  getInitials,
  getSubteamTone,
  getWeekPresets,
  parseLinesList,
  parseResourceLines,
  serializeLinesList,
  serializeResourceLines,
} from './ui-helpers.mjs';

const state = {
  backend: null,
  context: null,
  activeTab: 'my-tasks',
  tasks: [],
  submissions: [],
  sharedItems: [],
  taskComments: [],
  teamDirectory: [],
  members: [],
  expandedTaskId: null,
  selectedFiles: new Map(), // taskId -> File
  taskNotes: new Map(), // taskId -> string
  taskErrors: new Map(), // taskId -> string
  taskRetryable: new Set(), // taskId
  uploadingTaskId: null,
  myTasksFilter: 'all',
  sharedCategory: 'all',
  sharedSearch: '',
  filters: {
    week: 'all',
    subteam: 'all',
    member: 'all',
    status: 'all',
    search: '',
  },
  captainTasksFilters: {
    week: 'all',
    priority: 'all',
    search: '',
  },
  memberFilters: {
    status: 'all',
    subteam: 'all',
    search: '',
  },
  drive: {
    accessToken: '',
    expiresAt: 0,
    folderVerified: false,
  },
};

const els = {
  sidebar: document.querySelector('#app-sidebar'),
  sidebarNav: document.querySelector('#sidebar-nav'),
  sidebarUserCard: document.querySelector('#sidebar-user-card'),
  mobileTabbar: document.querySelector('#mobile-tabbar'),
  topbarContext: document.querySelector('#topbar-context'),
  topbarSectionTitle: document.querySelector('#topbar-section-title'),
  topbarWeekChip: document.querySelector('#topbar-week-chip'),
  rolePill: document.querySelector('#role-pill'),
  themeToggle: document.querySelector('#theme-toggle'),
  themeIcon: document.querySelector('#theme-toggle-icon'),
  themeLabel: document.querySelector('#theme-toggle-label'),
  signoutBtn: document.querySelector('#signout-btn'),
  signoutIcon: document.querySelector('#signout-icon'),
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
  captainOverviewView: document.querySelector('#captain-overview-view'),
  overviewSubtitle: document.querySelector('#overview-subtitle'),
  overviewActions: document.querySelector('#overview-actions'),
  overviewBody: document.querySelector('#overview-body'),
  myTasksView: document.querySelector('#my-tasks-view'),
  myTasksSubtitle: document.querySelector('#my-tasks-subtitle'),
  folderChip: document.querySelector('#folder-connection-chip'),
  myTasksSummary: document.querySelector('#my-tasks-summary'),
  myTasksFilters: document.querySelector('#my-tasks-filters'),
  myTasksList: document.querySelector('#my-tasks-list'),
  sharedView: document.querySelector('#shared-view'),
  openSharedModalBtn: document.querySelector('#open-shared-modal-btn'),
  sharedUpcomingStrip: document.querySelector('#shared-upcoming-strip'),
  sharedSearch: document.querySelector('#shared-search'),
  sharedCategoryBar: document.querySelector('#shared-category-bar'),
  sharedItemsList: document.querySelector('#shared-items-list'),
  teamDirectoryView: document.querySelector('#team-directory-view'),
  directorySubtitle: document.querySelector('#directory-subtitle'),
  teamDirectoryList: document.querySelector('#team-directory-list'),
  captainSubmissionsView: document.querySelector('#captain-submissions-view'),
  submissionsSummary: document.querySelector('#submissions-summary'),
  exportCsvBtn: document.querySelector('#export-csv-btn'),
  quickAssignBtn: document.querySelector('#quick-assign-btn'),
  submissionsSearch: document.querySelector('#submissions-search'),
  filterWeek: document.querySelector('#filter-week'),
  filterSubteam: document.querySelector('#filter-subteam'),
  filterMember: document.querySelector('#filter-member'),
  filterStatus: document.querySelector('#filter-status'),
  captainSubmissionsTbody: document.querySelector('#captain-submissions-tbody'),
  captainTasksView: document.querySelector('#captain-tasks-view'),
  newTaskBtn: document.querySelector('#new-task-btn'),
  captainTasksSearch: document.querySelector('#captain-tasks-search'),
  captainTasksWeekFilter: document.querySelector('#captain-tasks-week-filter'),
  captainTasksPriorityFilter: document.querySelector('#captain-tasks-priority-filter'),
  captainTasksList: document.querySelector('#captain-tasks-list'),
  captainMembersView: document.querySelector('#captain-members-view'),
  newMemberBtn: document.querySelector('#new-member-btn'),
  membersSearch: document.querySelector('#members-search'),
  membersStatusFilter: document.querySelector('#members-status-filter'),
  membersSubteamFilter: document.querySelector('#members-subteam-filter'),
  captainMembersList: document.querySelector('#captain-members-list'),
  modalBackdrop: document.querySelector('#modal-backdrop'),
  modalDialog: document.querySelector('#modal-dialog'),
  modalTitle: document.querySelector('#modal-title'),
  modalBody: document.querySelector('#modal-body'),
  modalCloseBtn: document.querySelector('#modal-close-btn'),
  toastRegion: document.querySelector('#toast-region'),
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

function showToast(message, tone = 'info') {
  const toast = el('div', 'toast');
  toast.dataset.tone = tone;
  const msg = el('span', '', message);
  const close = el('button', 'ghost-btn icon-only-btn');
  close.type = 'button';
  close.setAttribute('aria-label', 'Bildirimi kapat');
  close.append(icon('close', 'ui-icon'));
  const remove = () => toast.remove();
  close.addEventListener('click', remove);
  toast.append(msg, close);
  els.toastRegion.append(toast);
  setTimeout(remove, 4600);
}

function openModal(title, renderBody) {
  els.modalTitle.textContent = title;
  els.modalBody.replaceChildren();
  renderBody(els.modalBody);
  els.modalBackdrop.hidden = false;
  const firstInput = els.modalBody.querySelector('input:not([type="hidden"]), select, textarea, button');
  if (firstInput) {
    setTimeout(() => firstInput.focus(), 10);
  }
}

function closeModal() {
  els.modalBackdrop.hidden = true;
  els.modalBody.replaceChildren();
}

function syncThemeControls() {
  const isDark = document.documentElement.dataset.theme === 'dark';
  els.themeToggle.setAttribute('aria-pressed', String(isDark));
  els.themeIcon.replaceChildren(icon(isDark ? 'sun' : 'moon', 'ui-icon'));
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

function hydrateStaticIcons() {
  els.signoutIcon.replaceChildren(icon('logout', 'ui-icon'));
  for (const slot of document.querySelectorAll('.search-icon-slot')) {
    slot.replaceChildren(icon('search', 'ui-icon'));
  }
}

function hideAllViews() {
  els.loadingView.hidden = true;
  els.authView.hidden = true;
  els.gateView.hidden = true;
  els.captainOverviewView.hidden = true;
  els.myTasksView.hidden = true;
  els.sharedView.hidden = true;
  els.teamDirectoryView.hidden = true;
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

  if (driveCfg.simulatedDriveToken && driveCfg.localDriveOrigin) {
    const token = driveCfg.simulatedDriveToken;
    await verifyAssignedFolder(
      token,
      member.driveFolderId,
      member.driveFolderId,
      driveCfg.sandboxParentId || null,
      reqConfig,
    );
    if (!member.pickerBoundAt) {
      const bindRes = await state.backend.bindPickerFolder(member.driveFolderId);
      member.pickerBoundAt = bindRes.pickerBoundAt || new Date().toISOString();
    }
    state.drive = {
      accessToken: token,
      expiresAt: Date.now() + 3600_000,
      folderVerified: true,
    };
    renderShellChrome();
    renderFolderChip();
    return token;
  }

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
      renderShellChrome();
      renderFolderChip();
      return token;
    } catch {
      // Picker yetkisi yenilenecek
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
  renderShellChrome();
  renderFolderChip();
  return token;
}

function getSubmissionByTask(taskId) {
  return state.submissions.find((s) => s.taskId === taskId) ?? null;
}

function getCommentsByTask(taskId) {
  return state.taskComments.filter((c) => c.taskId === taskId);
}

function getNavigationTabs() {
  const member = state.context?.member;
  if (!member) return [];

  if (member.role === 'captain') {
    const awaitingReview = state.submissions.filter((s) => s.reviewStatus === 'submitted').length;
    const pendingMembers = state.members.filter((m) => m.status === 'pending').length;
    const tabs = [
      { id: 'captain-overview', label: 'Genel Bakış', shortLabel: 'Bakış', iconName: 'dashboard' },
      {
        id: 'captain-submissions',
        label: 'Teslimler',
        shortLabel: 'Teslimler',
        iconName: 'inbox',
        badge: awaitingReview,
        badgeTone: awaitingReview > 0 ? 'alert' : 'neutral',
      },
      { id: 'captain-tasks', label: 'Görevler', shortLabel: 'Görevler', iconName: 'tasks' },
      { id: 'shared', label: 'Ortak Alan', shortLabel: 'Ortak', iconName: 'calendar' },
      {
        id: 'captain-members',
        label: 'Üyeler',
        shortLabel: 'Üyeler',
        iconName: 'users',
        badge: pendingMembers,
        badgeTone: pendingMembers > 0 ? 'alert' : 'neutral',
      },
    ];
    const hasOwnTasks = state.tasks.some((t) => t.assigneeId === member.id && t.published !== false);
    if (hasOwnTasks) {
      tabs.splice(3, 0, { id: 'my-tasks', label: 'Görevlerim', shortLabel: 'Görevim', iconName: 'folder' });
    }
    return tabs;
  }

  const openTaskCount = state.tasks
    .filter((t) => t.assigneeId === member.id && t.published !== false)
    .filter((t) => {
      const sub = getSubmissionByTask(t.id);
      const st = computeTaskStatus(t, sub);
      return st.code !== 'approved' && st.code !== 'submitted';
    }).length;

  return [
    {
      id: 'my-tasks',
      label: 'Görevlerim',
      shortLabel: 'Görevlerim',
      iconName: 'tasks',
      badge: openTaskCount,
      badgeTone: openTaskCount > 0 ? 'alert' : 'neutral',
    },
    { id: 'shared', label: 'Ortak Alan', shortLabel: 'Ortak Alan', iconName: 'calendar' },
    { id: 'team-directory', label: 'Takım', shortLabel: 'Takım', iconName: 'users' },
  ];
}

function switchTab(tabId) {
  state.activeTab = tabId;
  showBanner('');
  renderActiveSection();
}

function renderShellChrome() {
  const activeMember = state.context?.status === 'active' ? state.context.member : null;
  document.body.dataset.shell = activeMember ? 'portal' : 'guest';

  if (!activeMember) {
    els.sidebar.hidden = true;
    els.mobileTabbar.hidden = true;
    els.topbarContext.hidden = true;
    els.rolePill.hidden = true;
    els.signoutBtn.hidden = !state.context?.authenticated;
    return;
  }

  els.sidebar.hidden = false;
  els.mobileTabbar.hidden = false;
  els.topbarContext.hidden = false;
  els.signoutBtn.hidden = false;

  const tabs = getNavigationTabs();
  if (!tabs.some((t) => t.id === state.activeTab)) {
    state.activeTab = activeMember.role === 'captain' ? 'captain-overview' : 'my-tasks';
  }
  const activeTabObj = tabs.find((t) => t.id === state.activeTab) ?? tabs[0];

  els.topbarSectionTitle.textContent = activeTabObj?.label || 'Takım Portalı';
  const currentWeek = state.context?.driveConfig?.currentWeekCode || '';
  if (currentWeek) {
    els.topbarWeekChip.textContent = currentWeek;
    els.topbarWeekChip.hidden = false;
  } else {
    els.topbarWeekChip.hidden = true;
  }

  els.rolePill.hidden = false;
  els.rolePill.textContent = activeMember.role === 'captain'
    ? `Kaptan · ${activeMember.displayName}`
    : `${activeMember.subteam || 'Üye'} · ${activeMember.displayName}`;

  // Masaüstü Sol Menü
  els.sidebarNav.replaceChildren();
  for (const tab of tabs) {
    const btn = el('button', 'sidebar-link');
    btn.type = 'button';
    if (tab.id === state.activeTab) {
      btn.setAttribute('aria-current', 'page');
    }
    const left = el('span', 'sidebar-link-main');
    left.append(icon(tab.iconName, 'ui-icon'), el('span', '', tab.label));
    btn.append(left);

    if (tab.badge > 0) {
      const count = el('span', 'nav-count', String(tab.badge));
      count.dataset.tone = tab.badgeTone || 'neutral';
      btn.append(count);
    }

    btn.addEventListener('click', () => switchTab(tab.id));
    els.sidebarNav.append(btn);
  }

  // Kenar Çubuğu Kullanıcı Kartı
  els.sidebarUserCard.replaceChildren();
  const cardRow = el('div', 'user-card-row');
  const avatar = el('div', 'avatar-circle', getInitials(activeMember.displayName));
  const meta = el('div', 'user-card-meta');
  meta.append(
    el('strong', '', activeMember.displayName),
    el('small', '', activeMember.role === 'captain' ? 'Takım Kaptanı' : `${activeMember.subteam} Üyesi`),
  );
  cardRow.append(avatar, meta);
  els.sidebarUserCard.append(cardRow);

  if (activeMember.driveFolderId) {
    const driveRow = el('div', 'drive-dot-row');
    const dot = el('span', 'dot');
    const isConnected = state.drive.folderVerified && hasValidDriveToken();
    dot.dataset.tone = isConnected ? 'ok' : (activeMember.pickerBoundAt ? 'ok' : 'warn');
    const driveText = isConnected
      ? 'Drive klasörü bağlı'
      : activeMember.pickerBoundAt
        ? 'Drive klasörü hazır'
        : 'İlk teslimde klasör bağlanır';
    driveRow.append(dot, el('span', '', driveText));
    els.sidebarUserCard.append(driveRow);
  }

  // Mobil Alt Sekme Çubuğu
  els.mobileTabbar.replaceChildren();
  for (const tab of tabs) {
    const btn = el('button', 'mobile-tab-btn');
    btn.type = 'button';
    if (tab.id === state.activeTab) {
      btn.setAttribute('aria-current', 'page');
    }
    btn.append(icon(tab.iconName, 'ui-icon'), el('span', '', tab.shortLabel));
    if (tab.badge > 0) {
      btn.append(el('span', 'mobile-tab-badge', String(tab.badge)));
    }
    btn.addEventListener('click', () => switchTab(tab.id));
    els.mobileTabbar.append(btn);
  }
}

function renderAuthView() {
  hideAllViews();
  renderShellChrome();
  els.authView.hidden = false;
  els.authError.hidden = true;

  if (state.backend.mode === 'local' && state.backend.personas.length > 0) {
    els.localPersonaList.replaceChildren();
    for (const persona of state.backend.personas) {
      const btn = el('button', 'persona-btn');
      btn.type = 'button';
      btn.dataset.personaKey = persona.key;
      btn.append(el('strong', '', persona.label), el('small', '', persona.note));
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
  renderShellChrome();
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
    els.folderChip.append(icon('folder', 'ui-icon'), el('span', '', 'Drive klasörü henüz atanmadı'));
    return;
  }

  const labelText = member.driveFolderLabel || 'Kişisel Drive klasörü';
  if (state.drive.folderVerified && hasValidDriveToken()) {
    const dot = el('span', 'status-pill', 'Klasör bağlı');
    dot.dataset.tone = 'approved';
    els.folderChip.append(dot, el('span', '', labelText));
    return;
  }

  const text = el('span', '', member.pickerBoundAt ? `${labelText} · Hazır` : 'İlk teslimde klasörü bağla');
  const connectBtn = el('button', 'secondary-btn compact-btn', 'Klasörü bağla');
  connectBtn.type = 'button';
  connectBtn.addEventListener('click', async () => {
    connectBtn.disabled = true;
    try {
      await ensureAssignedFolderConnected();
      showToast('Kişisel teslim klasörü doğrulandı.', 'success');
      renderMyTasks();
    } catch (err) {
      showBanner(err.message, 'error');
    } finally {
      connectBtn.disabled = false;
    }
  });
  els.folderChip.append(icon('folder', 'ui-icon'), text, connectBtn);
}

/* ------------------ KAPTAN GENEL BAKIŞ (DASHBOARD) ------------------ */
function renderCaptainOverview() {
  const currentWeek = state.context?.driveConfig?.currentWeekCode || '2026-W50';
  const activeMembers = state.members.filter((m) => m.status === 'active');
  const pendingMembers = state.members.filter((m) => m.status === 'pending');

  const weekTasks = state.tasks.filter((t) => t.weekCode === currentWeek && t.published !== false);
  const scopedTasks = weekTasks.length ? weekTasks : state.tasks.filter((t) => t.published !== false);
  const memberMap = new Map(state.members.map((m) => [m.id, m]));

  let completedCount = 0;
  let awaitingReviewCount = 0;
  let attentionCount = 0;

  for (const task of scopedTasks) {
    const sub = state.submissions.find((s) => s.taskId === task.id && s.memberId === task.assigneeId) ?? null;
    const st = computeTaskStatus(task, sub);
    if (st.code === 'approved' || st.code === 'submitted') completedCount += 1;
    if (st.code === 'submitted') awaitingReviewCount += 1;
    if (st.code === 'overdue' || st.code === 'revision_requested') attentionCount += 1;
  }

  const completionPct = scopedTasks.length ? Math.round((completedCount / scopedTasks.length) * 100) : 0;

  els.overviewSubtitle.textContent = `Aktif çalışma haftası: ${currentWeek} · ${activeMembers.length} aktif üye`;

  // Üst Hızlı Eylemler
  els.overviewActions.replaceChildren();
  const weekForm = el('form', 'row-actions');
  const weekInput = document.createElement('input');
  weekInput.type = 'text';
  weekInput.value = currentWeek;
  weekInput.setAttribute('aria-label', 'Aktif hafta kodu');
  weekInput.style.width = '118px';
  weekInput.className = 'mono';
  const weekSaveBtn = el('button', 'secondary-btn compact-btn', 'Haftayı ayarla');
  weekSaveBtn.type = 'submit';
  weekForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    weekSaveBtn.disabled = true;
    try {
      const res = await state.backend.updateActiveWeek(weekInput.value.trim());
      state.context.driveConfig.currentWeekCode = res.currentWeekCode || weekInput.value.trim();
      showToast(`Aktif hafta ${state.context.driveConfig.currentWeekCode} olarak güncellendi.`, 'success');
      renderShellChrome();
      renderCaptainOverview();
    } catch (err) {
      showBanner(err.message, 'error');
    } finally {
      weekSaveBtn.disabled = false;
    }
  });
  weekForm.append(weekInput, weekSaveBtn);

  const assignBtn = el('button', 'primary-btn');
  assignBtn.type = 'button';
  assignBtn.append(icon('plus', 'ui-icon'), el('span', '', 'Görev ata'));
  assignBtn.addEventListener('click', () => openTaskEditorModal(null));

  const sharedBtn = el('button', 'secondary-btn');
  sharedBtn.type = 'button';
  sharedBtn.append(icon('megaphone', 'ui-icon'), el('span', '', 'Duyuru / Toplantı'));
  sharedBtn.addEventListener('click', () => openSharedItemModal(null));

  els.overviewActions.append(weekForm, sharedBtn, assignBtn);

  els.overviewBody.replaceChildren();

  // 1. KPI Grid
  const kpiGrid = el('div', 'kpi-grid');

  const kpi1 = el('button', 'card kpi-card');
  kpi1.type = 'button';
  const k1Top = el('div', 'kpi-top');
  k1Top.append(el('span', '', 'Haftalık Teslim'), icon('check', 'ui-icon'));
  const track = el('div', 'progress-track');
  const fill = el('div', 'progress-fill');
  fill.style.width = `${completionPct}%`;
  track.append(fill);
  kpi1.append(k1Top, el('div', 'kpi-value', `%${completionPct}`), track, el('div', 'kpi-foot', `${completedCount} / ${scopedTasks.length} görev teslim edildi`));
  kpi1.addEventListener('click', () => switchTab('captain-submissions'));

  const totalAwaiting = state.submissions.filter((s) => s.reviewStatus === 'submitted').length;
  const kpi2 = el('button', 'card kpi-card');
  kpi2.type = 'button';
  const k2Top = el('div', 'kpi-top');
  k2Top.append(el('span', '', 'İnceleme Bekleyen'), icon('inbox', 'ui-icon'));
  kpi2.append(k2Top, el('div', 'kpi-value', String(totalAwaiting)), el('div', 'kpi-foot', totalAwaiting ? 'Onay veya revizyon bekliyor' : 'Bekleyen teslim yok'));
  kpi2.addEventListener('click', () => {
    state.filters.status = 'submitted';
    switchTab('captain-submissions');
  });

  const kpi3 = el('button', 'card kpi-card');
  kpi3.type = 'button';
  const k3Top = el('div', 'kpi-top');
  k3Top.append(el('span', '', 'Geciken / Revizyon'), icon('alert', 'ui-icon'));
  kpi3.append(k3Top, el('div', 'kpi-value', String(attentionCount)), el('div', 'kpi-foot', attentionCount ? 'Takip gerektiren görevler' : 'Tüm görevler yolunda'));
  kpi3.addEventListener('click', () => {
    state.filters.status = 'overdue';
    switchTab('captain-submissions');
  });

  const kpi4 = el('button', 'card kpi-card');
  kpi4.type = 'button';
  const k4Top = el('div', 'kpi-top');
  k4Top.append(el('span', '', 'Onay Bekleyen Üye'), icon('users', 'ui-icon'));
  kpi4.append(k4Top, el('div', 'kpi-value', String(pendingMembers.length)), el('div', 'kpi-foot', `${activeMembers.length} aktif üye`));
  kpi4.addEventListener('click', () => switchTab('captain-members'));

  kpiGrid.append(kpi1, kpi2, kpi3, kpi4);
  els.overviewBody.append(kpiGrid);

  // 2. İki Sütunlu Alt Bölüm: Alt Ekip İlerlemesi + Son Teslimler + Yaklaşan Kilometre Taşları
  const cols = el('div', 'dashboard-columns');

  // Alt Ekip İlerlemesi
  const subteamPanel = el('section', 'card panel-card');
  const spHead = el('div', 'panel-header');
  spHead.append(el('h2', '', 'Alt Ekip İlerlemesi'), el('span', 'muted-copy', weekTasks.length ? currentWeek : 'Tüm haftalar'));
  subteamPanel.append(spHead);

  const subteamStats = new Map();
  for (const task of scopedTasks) {
    const member = memberMap.get(task.assigneeId);
    const subteam = task.subteamTag || member?.subteam || 'Genel';
    const cur = subteamStats.get(subteam) || { total: 0, done: 0 };
    cur.total += 1;
    const sub = state.submissions.find((s) => s.taskId === task.id && s.memberId === task.assigneeId);
    if (sub && sub.reviewStatus !== 'revision_requested') cur.done += 1;
    subteamStats.set(subteam, cur);
  }

  if (!subteamStats.size) {
    subteamPanel.append(el('p', 'muted-copy', 'Henüz alt ekip görev verisi yok.'));
  } else {
    const barList = el('div', 'subteam-bar-list');
    for (const [team, stat] of subteamStats.entries()) {
      const pct = Math.round((stat.done / stat.total) * 100);
      const item = el('div', 'subteam-bar-item');
      const row = el('div', 'subteam-bar-row');
      row.append(el('strong', '', team), el('span', 'muted-copy', `${stat.done}/${stat.total} (%${pct})`));
      const t = el('div', 'progress-track');
      const f = el('div', 'progress-fill');
      f.style.width = `${pct}%`;
      t.append(f);
      item.append(row, t);
      barList.append(item);
    }
    subteamPanel.append(barList);
  }

  // Son Gelen Teslimler
  const recentPanel = el('section', 'card panel-card');
  const rpHead = el('div', 'panel-header');
  rpHead.append(el('h2', '', 'Son Gelen Teslimler'));
  const allSubsBtn = el('button', 'ghost-btn compact-btn', 'Tümünü gör →');
  allSubsBtn.type = 'button';
  allSubsBtn.addEventListener('click', () => switchTab('captain-submissions'));
  rpHead.append(allSubsBtn);
  recentPanel.append(rpHead);

  const recentSubs = [...state.submissions]
    .sort((a, b) => String(b.submittedAt).localeCompare(String(a.submittedAt)))
    .slice(0, 4);

  if (!recentSubs.length) {
    recentPanel.append(el('p', 'muted-copy', 'Henüz yüklenmiş teslim bulunmuyor.'));
  } else {
    const list = el('div', 'compact-list');
    for (const sub of recentSubs) {
      const task = state.tasks.find((t) => t.id === sub.taskId);
      const member = memberMap.get(sub.memberId);
      const st = computeTaskStatus(task || {}, sub);
      const item = el('div', 'compact-item');
      const main = el('div', 'compact-item-main');
      main.append(
        el('strong', '', `${member?.displayName || 'Üye'} · ${task?.title || 'Görev'}`),
        el('small', '', `${sub.fileName} · ${formatDateTimeShort(sub.submittedAt)}`),
      );
      const right = el('div', 'row-actions');
      const pill = el('span', 'status-pill', st.label);
      pill.dataset.tone = st.tone;
      const reviewBtn = el('button', 'secondary-btn compact-btn', 'İncele');
      reviewBtn.type = 'button';
      reviewBtn.addEventListener('click', () => openReviewModal(sub, task, member));
      right.append(pill, reviewBtn);
      item.append(main, right);
      list.append(item);
    }
    recentPanel.append(list);
  }

  // Yaklaşan Kilometre Taşları ve Etkinlikler
  const upcomingPanel = el('section', 'card panel-card');
  const upHead = el('div', 'panel-header');
  upHead.append(el('h2', '', 'Yaklaşan Takvim & Kilometre Taşları'));
  const goSharedBtn = el('button', 'ghost-btn compact-btn', 'Ortak Alan →');
  goSharedBtn.type = 'button';
  goSharedBtn.addEventListener('click', () => switchTab('shared'));
  upHead.append(goSharedBtn);
  upcomingPanel.append(upHead);

  const datedItems = state.sharedItems
    .filter((i) => i.eventDate)
    .sort((a, b) => String(a.eventDate).localeCompare(String(b.eventDate)))
    .slice(0, 4);

  if (!datedItems.length) {
    upcomingPanel.append(el('p', 'muted-copy', 'Tarihli kilometre taşı veya toplantı eklenmemiş.'));
  } else {
    const list = el('div', 'compact-list');
    for (const item of datedItems) {
      const cd = computeCountdown(item.eventDate);
      const row = el('div', 'compact-item');
      const main = el('div', 'compact-item-main');
      main.append(
        el('strong', '', item.title),
        el('small', '', `${CATEGORY_LABELS[item.category] || item.category} · ${formatShortDate(item.eventDate)}`),
      );
      row.append(main);
      if (cd) {
        const badge = el('span', 'countdown-pill', cd.label);
        badge.dataset.tone = cd.tone;
        row.append(badge);
      }
      list.append(row);
    }
    upcomingPanel.append(list);
  }

  cols.append(subteamPanel, recentPanel, upcomingPanel);
  els.overviewBody.append(cols);
}

/* ------------------ ÜYE GÖREVLERİM EKRANI ------------------ */
function renderMyTasks() {
  const member = state.context.member;
  const currentWeek = state.context.driveConfig?.currentWeekCode || '';
  const myTasks = state.tasks.filter((t) => t.assigneeId === member.id && t.published !== false);

  renderFolderChip();
  els.myTasksSummary.replaceChildren();
  els.myTasksFilters.replaceChildren();
  els.myTasksList.replaceChildren();

  if (!myTasks.length) {
    els.myTasksSummary.hidden = true;
    els.myTasksSubtitle.textContent = 'Atanmış aktif görev bulunmuyor';
    els.myTasksList.append(el('div', 'card empty-state', 'Bu hafta için henüz kişisel görev atanmadı.'));
    return;
  }

  const firstWeekLabel = myTasks.find((t) => t.weekCode === currentWeek)?.weekLabel || myTasks[0].weekLabel;
  els.myTasksSubtitle.textContent = firstWeekLabel;

  // Özet şeridi
  let approvedOrSubmitted = 0;
  let revisionCount = 0;
  let openUrgentTask = null;

  for (const t of myTasks) {
    const sub = getSubmissionByTask(t.id);
    const st = computeTaskStatus(t, sub);
    if (st.code === 'approved' || st.code === 'submitted') approvedOrSubmitted += 1;
    if (st.code === 'revision_requested') revisionCount += 1;
    if (!sub && (!openUrgentTask || String(t.dueDate).localeCompare(String(openUrgentTask.dueDate)) < 0)) {
      openUrgentTask = t;
    }
  }

  const pct = Math.round((approvedOrSubmitted / myTasks.length) * 100);
  const progressTile = el('div', 'card summary-tile');
  progressTile.append(
    el('span', 'detail-label', 'Haftalık İlerleme'),
    el('strong', '', `${approvedOrSubmitted} / ${myTasks.length} görev teslim edildi (%${pct})`),
  );
  const track = el('div', 'progress-track');
  const fill = el('div', 'progress-fill');
  fill.style.width = `${pct}%`;
  track.append(fill);
  progressTile.append(track);
  els.myTasksSummary.append(progressTile);

  if (revisionCount > 0) {
    const revTile = el('div', 'card summary-tile');
    revTile.dataset.tone = 'revision';
    revTile.append(
      el('span', 'detail-label', 'Dikkat'),
      el('strong', '', `${revisionCount} görevde revizyon istendi`),
      el('small', '', 'Geri bildirim notunu okuyup güncel dosyayı yükle.'),
    );
    els.myTasksSummary.append(revTile);
  } else if (openUrgentTask) {
    const cd = computeCountdown(openUrgentTask.dueDate);
    const dueTile = el('div', 'card summary-tile');
    dueTile.append(
      el('span', 'detail-label', 'En Yakın Son Tarih'),
      el('strong', '', openUrgentTask.title),
      el('small', 'muted-copy', `${formatShortDate(openUrgentTask.dueDate)}${cd ? ` · ${cd.label}` : ''}`),
    );
    els.myTasksSummary.append(dueTile);
  }

  const latestPinned = state.sharedItems.find((i) => i.pinned);
  if (latestPinned) {
    const annTile = el('div', 'card summary-tile');
    annTile.dataset.tone = 'announcement';
    annTile.append(
      el('span', 'detail-label', CATEGORY_LABELS[latestPinned.category] || 'Sabitli Kayıt'),
      el('strong', '', latestPinned.title),
      el('small', 'muted-copy', latestPinned.eventLabel || latestPinned.summary),
    );
    els.myTasksSummary.append(annTile);
  }
  els.myTasksSummary.hidden = false;

  // Hızlı Durum Filtreleri
  const statusFilters = [
    { id: 'all', label: `Tümü (${myTasks.length})` },
    { id: 'open', label: 'Bekleyen' },
    { id: 'revision', label: 'Revizyon' },
    { id: 'done', label: 'Teslim Edilen' },
  ];
  for (const f of statusFilters) {
    const pill = el('button', 'filter-pill', f.label);
    pill.type = 'button';
    pill.setAttribute('aria-pressed', String(state.myTasksFilter === f.id));
    pill.addEventListener('click', () => {
      state.myTasksFilter = f.id;
      renderMyTasks();
    });
    els.myTasksFilters.append(pill);
  }

  const visibleTasks = myTasks.filter((t) => {
    const sub = getSubmissionByTask(t.id);
    const st = computeTaskStatus(t, sub);
    if (state.myTasksFilter === 'open') return st.code === 'pending' || st.code === 'overdue';
    if (state.myTasksFilter === 'revision') return st.code === 'revision_requested';
    if (state.myTasksFilter === 'done') return st.code === 'submitted' || st.code === 'approved';
    return true;
  });

  if (!visibleTasks.length) {
    els.myTasksList.append(el('div', 'card empty-state', 'Bu süzgeçte gösterilecek görev yok.'));
    return;
  }

  let lastWeek = '';
  for (const task of visibleTasks) {
    if (task.weekLabel !== lastWeek && visibleTasks.some((t) => t.weekLabel !== firstWeekLabel)) {
      lastWeek = task.weekLabel;
      els.myTasksList.append(el('p', 'week-group-label', task.weekLabel));
    }

    const submission = getSubmissionByTask(task.id);
    const statusInfo = computeTaskStatus(task, submission);
    const countdown = submission ? null : computeCountdown(task.dueDate);
    const comments = getCommentsByTask(task.id);
    const isExpanded = state.expandedTaskId === task.id;
    const priorityInfo = PRIORITY_META[task.priority] || PRIORITY_META.normal;

    const card = el('article', 'task-card');
    card.setAttribute('role', 'listitem');
    card.dataset.expanded = String(isExpanded);
    card.dataset.taskId = task.id;

    const row = el('div', 'task-row');
    const rowMain = el('div', 'task-row-main');

    const titleLine = el('div', 'task-title-line');
    const titleBtn = el('button', 'task-title-btn', task.title);
    titleBtn.type = 'button';
    titleBtn.setAttribute('aria-expanded', String(isExpanded));
    titleLine.append(titleBtn);

    if (task.priority === 'high') {
      const pBadge = el('span', 'meta-pill', `${priorityInfo.label} öncelik`);
      pBadge.dataset.priority = 'high';
      titleLine.append(pBadge);
    }
    if (task.subteamTag) {
      titleLine.append(el('span', 'meta-pill', task.subteamTag));
    }

    const meta = el('div', 'task-meta-inline');
    meta.append(el('span', '', formatShortDate(task.dueDate)));
    if (countdown) {
      const cdPill = el('span', 'countdown-pill', countdown.label);
      cdPill.dataset.tone = countdown.tone;
      meta.append(cdPill);
    }
    const pill = el('span', 'status-pill', statusInfo.label);
    pill.dataset.tone = statusInfo.tone;
    meta.append(pill);

    if (comments.length > 0) {
      const cPill = el('span', 'meta-pill');
      cPill.append(icon('comment', 'ui-icon'), el('span', '', String(comments.length)));
      meta.append(cPill);
    }

    rowMain.append(titleLine, meta);

    const actionLabel = isExpanded
      ? 'Kapat'
      : statusInfo.code === 'revision_requested'
        ? 'Revize et'
        : submission
          ? 'Teslimi gör'
          : 'Teslim yükle';
    const toggleActionBtn = el(
      'button',
      submission && statusInfo.code !== 'revision_requested' ? 'secondary-btn compact-btn' : 'primary-btn compact-btn',
      actionLabel,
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
      outCol.append(el('span', 'detail-label', 'Beklenen çıktı'), el('p', 'detail-value', task.expectedOutput));
      const dueCol = el('div');
      dueCol.append(el('span', 'detail-label', 'Son teslim tarihi'), el('p', 'detail-value', `${formatShortDate(task.dueDate)} (${task.weekLabel})`));
      infoGrid.append(outCol, dueCol);
      detail.append(infoGrid);

      if (task.description) {
        const descBlock = el('div');
        descBlock.append(el('span', 'detail-label', 'Görev açıklaması'), el('p', 'detail-value', task.description));
        detail.append(descBlock);
      }

      if (task.resourceLinks?.length) {
        const resWrap = el('div');
        resWrap.append(el('span', 'detail-label', 'İlgili kaynaklar'));
        const ul = el('ul', 'resource-list');
        for (const link of task.resourceLinks) {
          const li = el('li');
          const a = el('a', 'resource-link');
          a.href = link.url;
          a.target = '_blank';
          a.rel = 'noopener noreferrer';
          a.append(el('span', '', link.title || 'Kaynağı aç'), icon('external', 'ui-icon'));
          li.append(a);
          ul.append(li);
        }
        resWrap.append(ul);
        detail.append(resWrap);
      }

      // Kaptan İnceleme Notu (Onaylandı veya Revizyon İstendi)
      if (submission && submission.reviewStatus !== 'submitted') {
        const callout = el('div', 'review-callout');
        callout.dataset.tone = submission.reviewStatus === 'approved' ? 'approved' : 'revision';
        const headingText = submission.reviewStatus === 'approved'
          ? `Kaptan tarafından onaylandı${submission.reviewedAt ? ` · ${formatDateTimeShort(submission.reviewedAt)}` : ''}`
          : `Revizyon istendi${submission.reviewedAt ? ` · ${formatDateTimeShort(submission.reviewedAt)}` : ''}`;
        callout.append(el('strong', '', headingText));
        if (submission.reviewNote) {
          callout.append(el('span', '', submission.reviewNote));
        }
        detail.append(callout);
      }

      if (submission) {
        const receipt = el('div', 'submission-receipt');
        const info = el(
          'span',
          '',
          `${submission.fileName} (${formatBytes(submission.fileSizeBytes)}) · ${formatDateTimeShort(submission.submittedAt)}`,
        );
        const openLink = el('a', '');
        openLink.href = submission.driveWebUrl;
        openLink.target = '_blank';
        openLink.rel = 'noopener noreferrer';
        openLink.textContent = 'Drive’da aç →';
        receipt.append(info, openLink);
        detail.append(receipt);
      }

      // Sürükle-bırak + Teslim notu ile yükleme kutusu
      const uploadBox = el('div', 'upload-box');
      uploadBox.append(
        el(
          'span',
          'detail-label',
          submission ? 'Teslimi güncelle (kişisel Drive klasörüne yüklenir)' : 'Kişisel Drive klasörüne teslim yükle',
        ),
      );

      const dropzone = el('label', 'dropzone');
      const dzInfo = el('div', 'dropzone-info');
      dzInfo.append(icon('upload', 'ui-icon'), el('span', '', 'Dosyayı buraya sürükle ya da seçmek için dokun'));
      const fileInput = document.createElement('input');
      fileInput.type = 'file';
      fileInput.setAttribute('aria-label', `${task.title} için teslim dosyası seç`);
      dropzone.append(dzInfo, el('span', 'secondary-btn compact-btn', 'Dosya seç'), fileInput);

      dropzone.addEventListener('dragover', (e) => {
        e.preventDefault();
        dropzone.dataset.dragging = 'true';
      });
      dropzone.addEventListener('dragleave', () => {
        dropzone.dataset.dragging = 'false';
      });
      dropzone.addEventListener('drop', (e) => {
        e.preventDefault();
        dropzone.dataset.dragging = 'false';
        const dropped = e.dataTransfer?.files?.[0];
        if (dropped) {
          state.selectedFiles.set(task.id, dropped);
          state.taskErrors.delete(task.id);
          state.taskRetryable.delete(task.id);
          renderMyTasks();
        }
      });

      fileInput.addEventListener('change', () => {
        const chosen = fileInput.files?.[0] ?? null;
        if (chosen) {
          state.selectedFiles.set(task.id, chosen);
          state.taskErrors.delete(task.id);
          state.taskRetryable.delete(task.id);
        } else {
          state.selectedFiles.delete(task.id);
        }
        renderMyTasks();
      });

      uploadBox.append(dropzone);

      const existingSelected = state.selectedFiles.get(task.id);
      if (existingSelected) {
        const chip = el('div', 'selected-file-chip');
        chip.append(el('span', '', `Seçili: ${existingSelected.name} (${formatBytes(existingSelected.size)})`));
        const clearBtn = el('button', 'ghost-btn compact-btn', 'Kaldır');
        clearBtn.type = 'button';
        clearBtn.addEventListener('click', () => {
          state.selectedFiles.delete(task.id);
          renderMyTasks();
        });
        chip.append(clearBtn);
        uploadBox.append(chip);
      }

      const submitRow = el('div', 'upload-submit-row');
      const noteWrap = el('label', 'upload-note-wrap');
      noteWrap.append(el('span', 'detail-label', 'Teslim notu (isteğe bağlı)'));
      const noteInput = document.createElement('input');
      noteInput.type = 'text';
      noteInput.maxLength = 500;
      noteInput.placeholder = 'Örn. Revizyon sonrası güncel analiz tablosu eklendi';
      noteInput.value = state.taskNotes.get(task.id) ?? (submission?.memberNote || '');
      noteInput.addEventListener('input', () => {
        state.taskNotes.set(task.id, noteInput.value);
      });
      noteWrap.append(noteInput);

      const isUploading = state.uploadingTaskId === task.id;
      const isRetry = state.taskRetryable.has(task.id);
      const uploadBtn = el(
        'button',
        'primary-btn',
        isUploading ? 'Drive’a yükleniyor…' : isRetry ? 'Yeniden dene' : submission ? 'Revize teslim yükle' : 'Teslim yükle',
      );
      uploadBtn.type = 'button';
      uploadBtn.disabled = isUploading || !existingSelected;
      uploadBtn.addEventListener('click', () => handleTaskUpload(task.id));

      submitRow.append(noteWrap, uploadBtn);
      uploadBox.append(submitRow);

      const taskErr = state.taskErrors.get(task.id);
      if (taskErr) {
        const errNode = el('p', 'inline-feedback error-text', taskErr);
        errNode.setAttribute('role', 'alert');
        uploadBox.append(errNode);
      }
      detail.append(uploadBox);

      // Görev Yorumları / Soru-Cevap
      detail.append(buildTaskCommentsBlock(task.id, comments));

      card.append(detail);
    }

    els.myTasksList.append(card);
  }
}

function buildTaskCommentsBlock(taskId, comments) {
  const box = el('div', 'comments-box');
  box.append(el('span', 'detail-label', `Görev Notları ve Soru-Cevap (${comments.length})`));

  if (comments.length > 0) {
    const list = el('div', 'comment-list');
    for (const c of comments) {
      const item = el('div', 'comment-item');
      const head = el('div', 'comment-head');
      const authorSpan = el('span', 'comment-author', `${c.authorName}${c.authorRole === 'captain' ? ' · Kaptan' : ''}`);
      const right = el('span', 'row-actions');
      right.append(el('span', '', formatDateTimeShort(c.createdAt)));
      if (c.authorId === state.context.member.id || state.context.member.role === 'captain') {
        const delBtn = el('button', 'ghost-btn compact-btn', 'Sil');
        delBtn.type = 'button';
        delBtn.addEventListener('click', async () => {
          delBtn.disabled = true;
          try {
            await state.backend.deleteTaskComment(c.id);
            state.taskComments = state.taskComments.filter((x) => x.id !== c.id);
            renderActiveSection();
          } catch (err) {
            showBanner(err.message, 'error');
            delBtn.disabled = false;
          }
        });
        right.append(delBtn);
      }
      head.append(authorSpan, right);
      item.append(head, el('div', 'detail-value', c.body));
      list.append(item);
    }
    box.append(list);
  }

  const form = el('form', 'comment-form');
  const input = document.createElement('input');
  input.type = 'text';
  input.maxLength = 1000;
  input.required = true;
  input.placeholder = 'Kaptana soru sor veya görev notu ekle…';
  input.setAttribute('aria-label', 'Görev yorumu');
  const sendBtn = el('button', 'secondary-btn compact-btn', 'Gönder');
  sendBtn.type = 'submit';

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const text = input.value.trim();
    if (!text) return;
    sendBtn.disabled = true;
    try {
      const created = await state.backend.addTaskComment(taskId, text);
      state.taskComments.push(created);
      input.value = '';
      showToast('Not eklendi.', 'success');
      renderActiveSection();
    } catch (err) {
      showBanner(err.message, 'error');
    } finally {
      sendBtn.disabled = false;
    }
  });

  form.append(input, sendBtn);
  box.append(form);
  return box;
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
  const memberNote = (state.taskNotes.get(taskId) || '').trim();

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

    const savedSubmission = await state.backend.recordSubmission(verifiedUpload, accessToken, memberNote);
    clearUploadAttempt(verifiedUpload.signature);

    const idx = state.submissions.findIndex((s) => s.taskId === taskId && s.memberId === member.id);
    if (idx >= 0) {
      state.submissions[idx] = savedSubmission;
    } else {
      state.submissions.unshift(savedSubmission);
    }

    state.selectedFiles.delete(taskId);
    state.taskNotes.delete(taskId);
    state.taskRetryable.delete(taskId);
    state.taskErrors.delete(taskId);
    renderShellChrome();
    showToast(`${savedSubmission.fileName} doğrulandı ve teslim edildi.`, 'success');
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

/* ------------------ ORTAK ALAN ------------------ */
function renderSharedView() {
  const isCaptain = state.context?.member?.role === 'captain';
  els.openSharedModalBtn.hidden = !isCaptain;

  // Üstte Yaklaşan Kilometre Taşları ve Takvim Geri Sayımı
  const upcomingDated = state.sharedItems
    .filter((i) => i.eventDate && ['milestone', 'calendar', 'meeting'].includes(i.category))
    .sort((a, b) => String(a.eventDate).localeCompare(String(b.eventDate)))
    .slice(0, 3);

  els.sharedUpcomingStrip.replaceChildren();
  if (upcomingDated.length > 0) {
    for (const item of upcomingDated) {
      const card = el('div', 'card milestone-card');
      const top = el('div', 'shared-card-top');
      top.append(el('span', 'category-tag', CATEGORY_LABELS[item.category] || item.category));
      const cd = computeCountdown(item.eventDate);
      if (cd) {
        const badge = el('span', 'countdown-pill', cd.label);
        badge.dataset.tone = cd.tone;
        top.append(badge);
      }
      card.append(top, el('strong', '', item.title), el('small', 'muted-copy', `${formatShortDate(item.eventDate)} · ${item.subteamScope || 'Tüm Takım'}`));
      els.sharedUpcomingStrip.append(card);
    }
    els.sharedUpcomingStrip.hidden = false;
  } else {
    els.sharedUpcomingStrip.hidden = true;
  }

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

  const q = state.sharedSearch.trim().toLowerCase();
  const visibleItems = state.sharedItems.filter((item) => {
    if (state.sharedCategory !== 'all' && item.category !== state.sharedCategory) return false;
    if (!q) return true;
    const haystack = [
      item.title,
      item.summary,
      item.eventLabel,
      item.subteamScope,
      ...(item.decisions || []),
    ]
      .join(' ')
      .toLowerCase();
    return haystack.includes(q);
  });

  els.sharedItemsList.replaceChildren();
  if (!visibleItems.length) {
    els.sharedItemsList.append(el('div', 'card empty-state', 'Bu süzgece uyan kayıt bulunamadı.'));
    return;
  }

  for (const item of visibleItems) {
    const card = el('article', 'card shared-card');
    card.dataset.pinned = String(Boolean(item.pinned));

    const top = el('div', 'shared-card-top');
    const catTag = el('span', 'category-tag');
    if (item.pinned) catTag.append(icon('pin', 'ui-icon'));
    catTag.append(el('span', '', CATEGORY_LABELS[item.category] || item.category));

    const rightMeta = el('span', '', item.eventLabel || (item.eventDate ? formatShortDate(item.eventDate) : formatShortDate(item.createdAt)));
    top.append(catTag, rightMeta);

    const title = el('h2', '', item.title);
    card.append(top, title);

    if (item.summary) {
      card.append(el('p', 'muted-copy', item.summary));
    }

    if (item.decisions?.length) {
      const decWrap = el('div');
      decWrap.append(el('span', 'detail-label', 'Kararlar ve Aksiyonlar'));
      const ul = el('ul', 'decisions-list');
      for (const dec of item.decisions) {
        ul.append(el('li', '', dec));
      }
      decWrap.append(ul);
      card.append(decWrap);
    }

    const foot = el('div', 'shared-card-foot');
    const scopeMeta = el('div', 'row-actions');
    scopeMeta.append(el('span', 'meta-pill', item.subteamScope || 'Tüm Takım'));
    if (item.eventDate) {
      const cd = computeCountdown(item.eventDate);
      if (cd) {
        const cdBadge = el('span', 'countdown-pill', cd.label);
        cdBadge.dataset.tone = cd.tone;
        scopeMeta.append(cdBadge);
      }
    }
    foot.append(scopeMeta);

    const actions = el('div', 'row-actions');
    if (item.externalUrl) {
      const link = el('a', 'table-link', 'Belgeyi aç →');
      link.href = item.externalUrl;
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      actions.append(link);
    }
    if (isCaptain) {
      const editBtn = el('button', 'ghost-btn compact-btn', 'Düzenle');
      editBtn.type = 'button';
      editBtn.addEventListener('click', () => openSharedItemModal(item));

      const delBtn = el('button', 'ghost-btn compact-btn', 'Sil');
      delBtn.type = 'button';
      delBtn.addEventListener('click', async () => {
        delBtn.disabled = true;
        try {
          await state.backend.deleteSharedItem(item.id);
          state.sharedItems = state.sharedItems.filter((x) => x.id !== item.id);
          showToast('Ortak alan kaydı silindi.', 'info');
          renderSharedView();
        } catch (err) {
          showBanner(err.message, 'error');
          delBtn.disabled = false;
        }
      });
      actions.append(editBtn, delBtn);
    }
    foot.append(actions);
    card.append(foot);

    els.sharedItemsList.append(card);
  }
}

function openSharedItemModal(existingItem = null) {
  openModal(existingItem ? 'Ortak Alan Kaydını Düzenle' : 'Ortak Alana Kayıt Ekle', (body) => {
    const form = el('form', 'form-grid');

    const catLabel = el('label', '', 'Kategori');
    const catSelect = document.createElement('select');
    catSelect.name = 'category';
    for (const c of SHARED_CATEGORIES.filter((x) => x.id !== 'all')) {
      catSelect.append(new Option(c.label, c.id));
    }
    catSelect.value = existingItem?.category || 'announcement';
    catLabel.append(catSelect);

    const scopeLabel = el('label', '', 'Hedef Alt Ekip');
    const scopeSelect = document.createElement('select');
    scopeSelect.name = 'subteamScope';
    for (const opt of ['Tüm Takım', ...SUBTEAM_OPTIONS]) {
      scopeSelect.append(new Option(opt, opt));
    }
    scopeSelect.value = existingItem?.subteamScope || 'Tüm Takım';
    scopeLabel.append(scopeSelect);

    const titleLabel = el('label', 'span-full', 'Başlık');
    const titleInput = document.createElement('input');
    titleInput.name = 'title';
    titleInput.required = true;
    titleInput.maxLength = 160;
    titleInput.placeholder = 'Örn. Ön Tasarım Raporu teslimi veya Hafta 50 toplantısı';
    titleInput.value = existingItem?.title || '';
    titleLabel.append(titleInput);

    const dateLabel = el('label', '', 'Etkinlik / Kilometre Taşı Tarihi');
    const dateInput = document.createElement('input');
    dateInput.type = 'date';
    dateInput.name = 'eventDate';
    dateInput.value = existingItem?.eventDate || '';
    dateLabel.append(dateInput);

    const eventTextLabel = el('label', '', 'Tarih / Sürüm Etiketi');
    const eventTextInput = document.createElement('input');
    eventTextInput.name = 'eventLabel';
    eventTextInput.placeholder = 'Örn. 12 Aralık · 20:00 veya Sürüm 1.3';
    eventTextInput.value = existingItem?.eventLabel || '';
    eventTextLabel.append(eventTextInput);

    const summaryLabel = el('label', 'span-full', 'Kısa açıklama');
    const summaryInput = document.createElement('input');
    summaryInput.name = 'summary';
    summaryInput.maxLength = 240;
    summaryInput.placeholder = 'Tek cümlelik özet';
    summaryInput.value = existingItem?.summary || '';
    summaryLabel.append(summaryInput);

    const decisionsLabel = el('label', 'span-full', 'Toplantı kararları / aksiyonlar (her satıra bir madde)');
    const decisionsArea = document.createElement('textarea');
    decisionsArea.name = 'decisionsRaw';
    decisionsArea.rows = 3;
    decisionsArea.placeholder = 'Örn. Kurtarma paraşütü kumaşı cuma gününe kadar seçilecek';
    decisionsArea.value = serializeLinesList(existingItem?.decisions || []);
    decisionsLabel.append(decisionsArea);

    const urlLabel = el('label', 'span-full', 'Drive veya belge bağlantısı (isteğe bağlı)');
    const urlInput = document.createElement('input');
    urlInput.type = 'url';
    urlInput.name = 'externalUrl';
    urlInput.placeholder = 'https://...';
    urlInput.value = existingItem?.externalUrl || '';
    urlLabel.append(urlInput);

    const pinLabel = el('label', 'checkbox-label span-full');
    const pinCheck = document.createElement('input');
    pinCheck.type = 'checkbox';
    pinCheck.name = 'pinned';
    pinCheck.checked = Boolean(existingItem?.pinned);
    pinLabel.append(pinCheck, el('span', '', 'Üstte sabitle'));

    const footer = el('div', 'modal-footer span-full');
    const cancelBtn = el('button', 'ghost-btn', 'Vazgeç');
    cancelBtn.type = 'button';
    cancelBtn.addEventListener('click', closeModal);
    const saveBtn = el('button', 'primary-btn', existingItem ? 'Değişiklikleri kaydet' : 'Yayımla');
    saveBtn.type = 'submit';
    footer.append(cancelBtn, saveBtn);

    form.append(
      catLabel,
      scopeLabel,
      titleLabel,
      dateLabel,
      eventTextLabel,
      summaryLabel,
      decisionsLabel,
      urlLabel,
      pinLabel,
      footer,
    );

    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      saveBtn.disabled = true;
      try {
        const saved = await state.backend.saveSharedItem({
          id: existingItem?.id,
          category: catSelect.value,
          subteamScope: scopeSelect.value,
          title: titleInput.value,
          eventDate: dateInput.value,
          eventLabel: eventTextInput.value,
          summary: summaryInput.value,
          decisions: parseLinesList(decisionsArea.value),
          externalUrl: urlInput.value,
          pinned: pinCheck.checked,
        });
        const idx = state.sharedItems.findIndex((x) => x.id === saved.id);
        if (idx >= 0) {
          state.sharedItems[idx] = saved;
        } else {
          state.sharedItems.unshift(saved);
        }
        closeModal();
        showToast(existingItem ? 'Kayıt güncellendi.' : 'Ortak alan kaydı yayımlandı.', 'success');
        renderActiveSection();
      } catch (err) {
        showBanner(err.message, 'error');
      } finally {
        saveBtn.disabled = false;
      }
    });

    body.append(form);
  });
}

/* ------------------ ÜYE TAKIM REHBERİ ------------------ */
function renderTeamDirectory() {
  els.teamDirectoryList.replaceChildren();
  const dir = state.teamDirectory || [];
  els.directorySubtitle.textContent = `${dir.length} onaylı aktif takım üyesi`;

  if (!dir.length) {
    els.teamDirectoryList.append(el('div', 'card empty-state', 'Aktif üye listesi boş.'));
    return;
  }

  const groups = new Map();
  for (const person of dir) {
    const team = person.subteam || 'Genel';
    if (!groups.has(team)) groups.set(team, []);
    groups.get(team).push(person);
  }

  for (const [team, people] of groups.entries()) {
    const groupWrap = el('section', 'directory-group');
    groupWrap.append(el('p', 'week-group-label', `${team} (${people.length})`));
    const grid = el('div', 'directory-grid');

    for (const p of people) {
      const card = el('article', 'card directory-card');
      const avatar = el('div', 'avatar-circle', getInitials(p.displayName));
      const meta = el('div', 'member-info');
      meta.append(
        el('strong', '', p.displayName),
        el('small', '', p.role === 'captain' ? 'Takım Kaptanı' : p.subteam),
      );
      card.append(avatar, meta);
      grid.append(card);
    }

    groupWrap.append(grid);
    els.teamDirectoryList.append(groupWrap);
  }
}

/* ------------------ KAPTAN TESLİMLER & İNCELEME MODALI ------------------ */
function getFilteredSubmissionRows() {
  const memberMap = new Map(state.members.map((m) => [m.id, m]));
  const q = state.filters.search.trim().toLowerCase();

  return state.tasks
    .map((task) => {
      const member = memberMap.get(task.assigneeId);
      const submission = state.submissions.find((s) => s.taskId === task.id && s.memberId === task.assigneeId) ?? null;
      const statusInfo = computeTaskStatus(task, submission);
      return { task, member, submission, statusInfo };
    })
    .filter((entry) => {
      if (state.filters.week !== 'all' && entry.task.weekCode !== state.filters.week) return false;
      if (state.filters.subteam !== 'all') {
        const subteam = entry.task.subteamTag || entry.member?.subteam || 'Genel';
        if (subteam !== state.filters.subteam) return false;
      }
      if (state.filters.member !== 'all' && entry.task.assigneeId !== state.filters.member) return false;
      if (state.filters.status !== 'all' && entry.statusInfo.code !== state.filters.status) return false;
      if (q) {
        const hay = [
          entry.member?.displayName || '',
          entry.member?.subteam || '',
          entry.task.title,
          entry.submission?.fileName || '',
        ]
          .join(' ')
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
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
  const subteams = [...new Set(activeMembers.map((m) => m.subteam || 'Genel'))].sort((a, b) => a.localeCompare(b, 'tr'));
  const prevSubteam = state.filters.subteam;
  els.filterSubteam.replaceChildren();
  els.filterSubteam.append(new Option('Tüm alt ekipler', 'all'));
  for (const st of subteams) {
    els.filterSubteam.append(new Option(st, st));
  }
  els.filterSubteam.value = subteams.includes(prevSubteam) ? prevSubteam : 'all';
  state.filters.subteam = els.filterSubteam.value;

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
  const rows = getFilteredSubmissionRows();

  const submittedCount = rows.filter((r) => r.submission).length;
  const approvedCount = rows.filter((r) => r.statusInfo.code === 'approved').length;
  els.submissionsSummary.textContent = `${rows.length} görev · ${submittedCount} teslim · ${approvedCount} onaylı`;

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

    const tdMember = el('td');
    tdMember.dataset.label = 'Üye';
    tdMember.append(
      el('strong', '', member?.displayName || 'Üye'),
      el('div', 'muted-copy', member?.subteam || 'Genel'),
    );

    const tdTask = el('td');
    tdTask.dataset.label = 'Görev';
    tdTask.textContent = task.title;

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
      const wrap = el('div', 'submission-cell-stack');
      const link = el('a', 'table-link', `${submission.fileName} (${formatDateTimeShort(submission.submittedAt)})`);
      link.href = submission.driveWebUrl;
      link.target = '_blank';
      link.rel = 'noopener noreferrer';

      const reviewBtn = el('button', 'secondary-btn compact-btn', submission.reviewStatus === 'submitted' ? 'İncele' : 'Güncelle');
      reviewBtn.type = 'button';
      reviewBtn.addEventListener('click', () => openReviewModal(submission, task, member));

      wrap.append(link, reviewBtn);
      tdFile.append(wrap);
    } else {
      tdFile.append(el('span', 'muted-copy', '—'));
    }

    tr.append(tdMember, tdTask, tdDue, tdStatus, tdFile);
    els.captainSubmissionsTbody.append(tr);
  }
}

function openReviewModal(submission, task, member) {
  openModal('Teslim İnceleme', (body) => {
    const info = el('div', 'detail-grid');
    const c1 = el('div');
    c1.append(el('span', 'detail-label', 'Üye ve Görev'), el('p', 'detail-value', `${member?.displayName || 'Üye'} · ${task?.title || 'Görev'}`));
    const c2 = el('div');
    c2.append(
      el('span', 'detail-label', 'Teslim Edilen Dosya'),
      el('p', 'detail-value', `${submission.fileName} (${formatBytes(submission.fileSizeBytes)})`),
    );
    info.append(c1, c2);
    body.append(info);

    const link = el('a', 'resource-link');
    link.href = submission.driveWebUrl;
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    link.append(el('span', '', 'Drive’da dosyayı aç'), icon('external', 'ui-icon'));
    body.append(link);

    if (submission.memberNote) {
      const noteCallout = el('div', 'review-callout');
      noteCallout.append(el('strong', '', 'Üyenin teslim notu'), el('span', '', submission.memberNote));
      body.append(noteCallout);
    }

    const form = el('form', 'form-grid');
    const statusLabel = el('label', 'span-full', 'İnceleme Kararı');
    const statusSelect = document.createElement('select');
    statusSelect.name = 'reviewStatus';
    statusSelect.append(
      new Option('İncelemede (Beklet)', 'submitted'),
      new Option('Onayla (Tamamlandı)', 'approved'),
      new Option('Revizyon iste', 'revision_requested'),
    );
    statusSelect.value = submission.reviewStatus || 'submitted';
    statusLabel.append(statusSelect);

    const noteLabel = el('label', 'span-full', 'Kaptan Geri Bildirim Notu');
    const noteArea = document.createElement('textarea');
    noteArea.name = 'reviewNote';
    noteArea.rows = 3;
    noteArea.maxLength = 500;
    noteArea.placeholder = 'Üyeye kısa geri bildirim veya düzeltme isteği yaz…';
    noteArea.value = submission.reviewNote || '';
    noteLabel.append(noteArea);

    const footer = el('div', 'modal-footer span-full');
    const cancelBtn = el('button', 'ghost-btn', 'Vazgeç');
    cancelBtn.type = 'button';
    cancelBtn.addEventListener('click', closeModal);

    const saveBtn = el('button', 'primary-btn', 'Kararı kaydet');
    saveBtn.type = 'submit';
    footer.append(cancelBtn, saveBtn);

    form.append(statusLabel, noteLabel, footer);
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      saveBtn.disabled = true;
      try {
        const updated = await state.backend.reviewSubmission(submission.id, statusSelect.value, noteArea.value.trim());
        const idx = state.submissions.findIndex((s) => s.id === updated.id);
        if (idx >= 0) state.submissions[idx] = updated;
        closeModal();
        renderShellChrome();
        showToast('Teslim inceleme kararı kaydedildi.', 'success');
        renderActiveSection();
      } catch (err) {
        showBanner(err.message, 'error');
      } finally {
        saveBtn.disabled = false;
      }
    });

    body.append(form);
  });
}

/* ------------------ KAPTAN GÖREVLER & TOPLU ATAMA ------------------ */
function openTaskEditorModal(task = null, isDuplicate = false) {
  const isEdit = Boolean(task && !isDuplicate);
  const assignable = state.members.filter((m) => m.status === 'active');
  const presets = getWeekPresets();

  openModal(isEdit ? 'Görevi Düzenle' : isDuplicate ? 'Görev Kopyala' : 'Haftalık Görev Ata', (body) => {
    const form = el('form', 'form-grid');

    // Hızlı hafta seçiciler
    const presetRow = el('div', 'preset-row span-full');
    presetRow.append(el('span', 'detail-label', 'Hızlı hafta:'));
    for (const p of presets) {
      const btn = el('button', 'secondary-btn compact-btn', p.buttonLabel);
      btn.type = 'button';
      btn.addEventListener('click', () => {
        weekCodeInput.value = p.weekCode;
        weekLabelInput.value = p.weekLabel;
        dueDateInput.value = p.dueDate;
      });
      presetRow.append(btn);
    }

    const weekCodeLabel = el('label', '', 'Hafta kodu');
    const weekCodeInput = document.createElement('input');
    weekCodeInput.name = 'weekCode';
    weekCodeInput.required = true;
    weekCodeInput.value = task?.weekCode || state.context?.driveConfig?.currentWeekCode || presets[0].weekCode;
    weekCodeLabel.append(weekCodeInput);

    const weekTitleLabel = el('label', '', 'Hafta başlığı');
    const weekLabelInput = document.createElement('input');
    weekLabelInput.name = 'weekLabel';
    weekLabelInput.required = true;
    weekLabelInput.value = task?.weekLabel || presets[0].weekLabel;
    weekTitleLabel.append(weekLabelInput);

    const dueLabel = el('label', '', 'Son teslim tarihi');
    const dueDateInput = document.createElement('input');
    dueDateInput.type = 'date';
    dueDateInput.name = 'dueDate';
    dueDateInput.required = true;
    dueDateInput.value = task?.dueDate || presets[0].dueDate;
    dueLabel.append(dueDateInput);

    const prioLabel = el('label', '', 'Öncelik');
    const prioSelect = document.createElement('select');
    prioSelect.name = 'priority';
    prioSelect.append(
      new Option('Düşük', 'low'),
      new Option('Normal', 'normal'),
      new Option('Yüksek', 'high'),
    );
    prioSelect.value = task?.priority || 'normal';
    prioLabel.append(prioSelect);

    // Üye veya Çoklu Atama Seçimi
    const assigneeWrap = el('div', 'span-full');
    let singleSelect = null;
    const checkedBoxes = new Map();

    if (isEdit) {
      const lbl = el('label', '', 'Atanan üye');
      singleSelect = document.createElement('select');
      singleSelect.required = true;
      for (const m of assignable) {
        singleSelect.append(new Option(`${m.displayName} (${m.subteam})`, m.id));
      }
      singleSelect.value = task.assigneeId;
      lbl.append(singleSelect);
      assigneeWrap.append(lbl);
    } else {
      assigneeWrap.append(el('span', 'detail-label', 'Atanacak üyeler (tekli veya toplu)'));
      const quickTeamBar = el('div', 'preset-row');
      quickTeamBar.style.marginBottom = '0.45rem';

      const allBtn = el('button', 'secondary-btn compact-btn', 'Tüm aktifler');
      allBtn.type = 'button';
      allBtn.addEventListener('click', () => {
        for (const cb of checkedBoxes.values()) cb.checked = true;
      });
      const clearBtn = el('button', 'ghost-btn compact-btn', 'Temizle');
      clearBtn.type = 'button';
      clearBtn.addEventListener('click', () => {
        for (const cb of checkedBoxes.values()) cb.checked = false;
      });
      quickTeamBar.append(allBtn, clearBtn);

      const subteams = [...new Set(assignable.map((m) => m.subteam || 'Genel'))];
      for (const st of subteams) {
        const stBtn = el('button', 'secondary-btn compact-btn', st);
        stBtn.type = 'button';
        stBtn.addEventListener('click', () => {
          for (const [id, cb] of checkedBoxes.entries()) {
            const mem = assignable.find((x) => x.id === id);
            cb.checked = (mem?.subteam || 'Genel') === st;
          }
        });
        quickTeamBar.append(stBtn);
      }

      const list = el('div', 'assignee-checklist');
      for (const m of assignable) {
        const chip = el('label', 'check-chip');
        const cb = document.createElement('input');
        cb.type = 'checkbox';
        cb.value = m.id;
        cb.checked = isDuplicate ? m.id === task.assigneeId : assignable.length === 1;
        checkedBoxes.set(m.id, cb);
        chip.append(cb, el('span', '', `${m.displayName} (${m.subteam})`));
        list.append(chip);
      }
      assigneeWrap.append(quickTeamBar, list);
    }

    const titleLabel = el('label', '', 'Görev adı');
    const titleInput = document.createElement('input');
    titleInput.name = 'title';
    titleInput.required = true;
    titleInput.maxLength = 140;
    titleInput.placeholder = 'Örn. Telemetri anten link bütçesi';
    titleInput.value = task?.title || '';
    titleLabel.append(titleInput);

    const tagLabel = el('label', '', 'Alt ekip etiketi (isteğe bağlı)');
    const tagSelect = document.createElement('select');
    tagSelect.name = 'subteamTag';
    tagSelect.append(new Option('Üyenin alt ekibi (otomatik)', ''));
    for (const opt of SUBTEAM_OPTIONS) {
      tagSelect.append(new Option(opt, opt));
    }
    tagSelect.value = task?.subteamTag || '';
    tagLabel.append(tagSelect);

    const outLabel = el('label', 'span-full', 'Beklenen çıktı');
    const outInput = document.createElement('input');
    outInput.name = 'expectedOutput';
    outInput.required = true;
    outInput.maxLength = 240;
    outInput.placeholder = 'Örn. Tek sayfa PDF hesap özeti';
    outInput.value = task?.expectedOutput || '';
    outLabel.append(outInput);

    const descLabel = el('label', 'span-full', 'Ayrıntılı görev açıklaması (isteğe bağlı)');
    const descArea = document.createElement('textarea');
    descArea.name = 'description';
    descArea.rows = 2;
    descArea.placeholder = 'Kapsam, ölçütler veya dikkat edilecek noktalar…';
    descArea.value = task?.description || '';
    descLabel.append(descArea);

    const resLabel = el('label', 'span-full', 'İlgili kaynaklar (her satıra Başlık | https://...)');
    const resArea = document.createElement('textarea');
    resArea.name = 'resourcesRaw';
    resArea.rows = 2;
    resArea.placeholder = 'Şartname Özeti | https://...';
    resArea.value = serializeResourceLines(task?.resourceLinks || []);
    resLabel.append(resArea);

    const pubLabel = el('label', 'checkbox-label span-full');
    const pubCheck = document.createElement('input');
    pubCheck.type = 'checkbox';
    pubCheck.checked = task ? task.published !== false : true;
    pubLabel.append(pubCheck, el('span', '', 'Hemen yayımla (işaret kaldırılırsa taslak kalır)'));

    const footer = el('div', 'modal-footer span-full');
    const cancelBtn = el('button', 'ghost-btn', 'Vazgeç');
    cancelBtn.type = 'button';
    cancelBtn.addEventListener('click', closeModal);
    const saveBtn = el('button', 'primary-btn', isEdit ? 'Değişiklikleri kaydet' : 'Görevi yayımla');
    saveBtn.type = 'submit';
    footer.append(cancelBtn, saveBtn);

    form.append(
      presetRow,
      weekCodeLabel,
      weekTitleLabel,
      dueLabel,
      prioLabel,
      assigneeWrap,
      titleLabel,
      tagLabel,
      outLabel,
      descLabel,
      resLabel,
      pubLabel,
      footer,
    );

    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      saveBtn.disabled = true;
      try {
        const basePayload = {
          weekCode: weekCodeInput.value.trim(),
          weekLabel: weekLabelInput.value.trim(),
          dueDate: dueDateInput.value,
          priority: prioSelect.value,
          title: titleInput.value.trim(),
          subteamTag: tagSelect.value || '',
          expectedOutput: outInput.value.trim(),
          description: descArea.value.trim(),
          resourceLinks: parseResourceLines(resArea.value),
          published: pubCheck.checked,
        };

        if (isEdit) {
          const saved = await state.backend.saveTask({
            ...basePayload,
            id: task.id,
            assigneeId: singleSelect.value,
          });
          const idx = state.tasks.findIndex((t) => t.id === saved.id);
          if (idx >= 0) state.tasks[idx] = saved;
          showToast('Görev güncellendi.', 'success');
        } else {
          const selectedIds = [...checkedBoxes.entries()].filter(([, cb]) => cb.checked).map(([id]) => id);
          if (!selectedIds.length) {
            throw new Error('En az bir üye seçmelisin.');
          }
          if (selectedIds.length === 1) {
            const saved = await state.backend.saveTask({ ...basePayload, assigneeId: selectedIds[0] });
            state.tasks.unshift(saved);
            showToast('Haftalık görev yayımlandı.', 'success');
          } else {
            const createdList = await state.backend.createTasksBulk(
              selectedIds.map((assigneeId) => {
                const mem = assignable.find((m) => m.id === assigneeId);
                return {
                  ...basePayload,
                  assigneeId,
                  subteamTag: basePayload.subteamTag || mem?.subteam || '',
                };
              }),
            );
            state.tasks.unshift(...createdList);
            showToast(`${createdList.length} üyeye görev atandı.`, 'success');
          }
        }
        closeModal();
        renderShellChrome();
        renderActiveSection();
      } catch (err) {
        showBanner(err.message, 'error');
      } finally {
        saveBtn.disabled = false;
      }
    });

    body.append(form);
  });
}

function renderCaptainTasks() {
  const memberMap = new Map(state.members.map((m) => [m.id, m]));

  const weeks = [];
  const seen = new Set();
  for (const t of state.tasks) {
    if (!seen.has(t.weekCode)) {
      seen.add(t.weekCode);
      weeks.push({ code: t.weekCode, label: t.weekLabel });
    }
  }
  const prevWeek = state.captainTasksFilters.week;
  els.captainTasksWeekFilter.replaceChildren();
  els.captainTasksWeekFilter.append(new Option('Tüm haftalar', 'all'));
  for (const w of weeks) {
    els.captainTasksWeekFilter.append(new Option(w.label, w.code));
  }
  els.captainTasksWeekFilter.value = seen.has(prevWeek) ? prevWeek : 'all';
  state.captainTasksFilters.week = els.captainTasksWeekFilter.value;

  const q = state.captainTasksFilters.search.trim().toLowerCase();
  const visible = state.tasks.filter((task) => {
    if (state.captainTasksFilters.week !== 'all' && task.weekCode !== state.captainTasksFilters.week) return false;
    if (state.captainTasksFilters.priority !== 'all' && (task.priority || 'normal') !== state.captainTasksFilters.priority) return false;
    if (q) {
      const assignee = memberMap.get(task.assigneeId);
      const hay = `${task.title} ${task.expectedOutput} ${assignee?.displayName || ''} ${assignee?.subteam || ''}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  els.captainTasksList.replaceChildren();
  if (!visible.length) {
    els.captainTasksList.append(el('div', 'card empty-state', 'Gösterilecek görev bulunamadı.'));
    return;
  }

  for (const task of visible) {
    const assignee = memberMap.get(task.assigneeId);
    const submission = state.submissions.find((s) => s.taskId === task.id && s.memberId === task.assigneeId);
    const statusInfo = computeTaskStatus(task, submission);
    const comments = getCommentsByTask(task.id);
    const isExpanded = state.expandedTaskId === `captain_${task.id}`;

    const card = el('article', 'task-card');
    card.dataset.expanded = String(isExpanded);
    const row = el('div', 'task-row');
    const main = el('div', 'task-row-main');

    const titleLine = el('div', 'task-title-line');
    const titleBtn = el('button', 'task-title-btn', `${task.title} — ${assignee?.displayName || 'Üye'}`);
    titleBtn.type = 'button';
    titleBtn.addEventListener('click', () => {
      state.expandedTaskId = isExpanded ? null : `captain_${task.id}`;
      renderCaptainTasks();
    });
    titleLine.append(titleBtn);
    if (!task.published) {
      titleLine.append(el('span', 'meta-pill', 'Taslak'));
    }
    if (task.priority === 'high') {
      const p = el('span', 'meta-pill', 'Yüksek');
      p.dataset.priority = 'high';
      titleLine.append(p);
    }

    const meta = el('div', 'task-meta-inline');
    const statusBadge = el('span', 'status-pill', statusInfo.label);
    statusBadge.dataset.tone = statusInfo.tone;
    meta.append(
      el('span', '', `${task.weekLabel} · Son: ${formatShortDate(task.dueDate)}`),
      statusBadge,
    );
    if (comments.length > 0) {
      const cp = el('span', 'meta-pill');
      cp.append(icon('comment', 'ui-icon'), el('span', '', `${comments.length} not`));
      meta.append(cp);
    }

    main.append(titleLine, meta);

    const actions = el('div', 'row-actions');
    const editBtn = el('button', 'secondary-btn compact-btn', 'Düzenle');
    editBtn.type = 'button';
    editBtn.addEventListener('click', () => openTaskEditorModal(task, false));

    const dupBtn = el('button', 'ghost-btn compact-btn', 'Kopyala');
    dupBtn.type = 'button';
    dupBtn.addEventListener('click', () => openTaskEditorModal(task, true));

    const delBtn = el('button', 'ghost-btn compact-btn', 'Sil');
    delBtn.type = 'button';
    delBtn.addEventListener('click', async () => {
      if (delBtn.dataset.confirm !== 'true') {
        delBtn.dataset.confirm = 'true';
        delBtn.textContent = 'Emin misin?';
        return;
      }
      delBtn.disabled = true;
      try {
        await state.backend.deleteTask(task.id);
        state.tasks = state.tasks.filter((t) => t.id !== task.id);
        state.submissions = state.submissions.filter((s) => s.taskId !== task.id);
        state.taskComments = state.taskComments.filter((c) => c.taskId !== task.id);
        renderShellChrome();
        showToast('Görev silindi.', 'info');
        renderCaptainTasks();
      } catch (err) {
        showBanner(err.message, 'error');
        delBtn.disabled = false;
      }
    });

    actions.append(editBtn, dupBtn, delBtn);
    row.append(main, actions);
    card.append(row);

    if (isExpanded) {
      const detail = el('div', 'task-detail');
      detail.append(
        el('div', 'detail-value', `Beklenen çıktı: ${task.expectedOutput}`),
        ...(task.description ? [el('div', 'muted-copy', task.description)] : []),
        buildTaskCommentsBlock(task.id, comments),
      );
      card.append(detail);
    }

    els.captainTasksList.append(card);
  }
}

/* ------------------ KAPTAN ÜYE YÖNETİMİ ------------------ */
function openMemberEditorModal(member = null) {
  openModal(member ? 'Üye ve Klasör Yetkisini Düzenle' : 'Yeni Üye Ekle', (body) => {
    const form = el('form', 'form-grid');

    const nameLabel = el('label', '', 'Ad Soyad');
    const nameInput = document.createElement('input');
    nameInput.name = 'displayName';
    nameInput.required = true;
    nameInput.maxLength = 80;
    nameInput.value = member?.displayName || '';
    nameLabel.append(nameInput);

    const emailLabel = el('label', '', 'Google e-posta adresi');
    const emailInput = document.createElement('input');
    emailInput.type = 'email';
    emailInput.name = 'email';
    emailInput.required = true;
    emailInput.value = member?.email || '';
    emailLabel.append(emailInput);

    const subLabel = el('label', '', 'Alt ekip');
    const subSelect = document.createElement('select');
    subSelect.name = 'subteam';
    for (const opt of SUBTEAM_OPTIONS) {
      subSelect.append(new Option(opt, opt));
    }
    if (member?.subteam && !SUBTEAM_OPTIONS.includes(member.subteam)) {
      subSelect.append(new Option(member.subteam, member.subteam));
    }
    subSelect.value = member?.subteam || 'Genel';
    subLabel.append(subSelect);

    const roleLabel = el('label', '', 'Rol');
    const roleSelect = document.createElement('select');
    roleSelect.name = 'role';
    roleSelect.append(new Option('Üye', 'member'), new Option('Takım Kaptanı', 'captain'));
    roleSelect.value = member?.role || 'member';
    roleLabel.append(roleSelect);

    const statusLabel = el('label', 'span-full', 'Erişim durumu');
    const statusSelect = document.createElement('select');
    statusSelect.name = 'status';
    statusSelect.append(
      new Option('Onaylı (Aktif)', 'active'),
      new Option('Onay bekliyor', 'pending'),
      new Option('Erişim kaldırıldı', 'revoked'),
    );
    statusSelect.value = member?.status || 'active';
    statusLabel.append(statusSelect);

    const folderLabel = el('label', 'span-full', 'Drive klasör bağlantısı veya kimliği (ID)');
    const folderInput = document.createElement('input');
    folderInput.name = 'driveFolderId';
    folderInput.placeholder = 'Klasör ID ya da Drive klasör linkini yapıştır';
    folderInput.value = member?.driveFolderId || '';
    const extractedHint = el('small', 'muted-copy', '');
    folderInput.addEventListener('input', () => {
      const cleaned = extractDriveFolderId(folderInput.value);
      extractedHint.textContent = cleaned && cleaned !== folderInput.value.trim()
        ? `Ayıklanan klasör kimliği: ${cleaned}`
        : '';
    });
    folderLabel.append(folderInput, extractedHint);

    const pathLabel = el('label', 'span-full', 'Klasör yolu etiketi');
    const pathInput = document.createElement('input');
    pathInput.name = 'driveFolderLabel';
    pathInput.placeholder = '06 - Kişisel Görev Teslimleri / Üye';
    pathInput.value = member?.driveFolderLabel || '';
    pathLabel.append(pathInput);

    const footer = el('div', 'modal-footer span-full');
    const cancelBtn = el('button', 'ghost-btn', 'Vazgeç');
    cancelBtn.type = 'button';
    cancelBtn.addEventListener('click', closeModal);
    const saveBtn = el('button', 'primary-btn', 'Üyeyi kaydet');
    saveBtn.type = 'submit';
    footer.append(cancelBtn, saveBtn);

    form.append(nameLabel, emailLabel, subLabel, roleLabel, statusLabel, folderLabel, pathLabel, footer);
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      saveBtn.disabled = true;
      try {
        const saved = await state.backend.saveMember({
          id: member?.id,
          displayName: nameInput.value,
          email: emailInput.value,
          subteam: subSelect.value,
          role: roleSelect.value,
          status: statusSelect.value,
          driveFolderId: extractDriveFolderId(folderInput.value),
          driveFolderLabel: pathInput.value,
        });
        const idx = state.members.findIndex((m) => m.id === saved.id);
        if (idx >= 0) {
          state.members[idx] = saved;
        } else {
          state.members.push(saved);
        }
        closeModal();
        renderShellChrome();
        showToast(`${saved.displayName} kaydı güncellendi.`, 'success');
        renderCaptainMembers();
      } catch (err) {
        showBanner(err.message, 'error');
      } finally {
        saveBtn.disabled = false;
      }
    });

    body.append(form);
  });
}

function renderCaptainMembers() {
  els.captainMembersList.replaceChildren();

  const subteams = [...new Set(state.members.map((m) => m.subteam || 'Genel'))].sort((a, b) => a.localeCompare(b, 'tr'));
  const prevSub = state.memberFilters.subteam;
  els.membersSubteamFilter.replaceChildren();
  els.membersSubteamFilter.append(new Option('Tüm alt ekipler', 'all'));
  for (const st of subteams) {
    els.membersSubteamFilter.append(new Option(st, st));
  }
  els.membersSubteamFilter.value = subteams.includes(prevSub) ? prevSub : 'all';
  state.memberFilters.subteam = els.membersSubteamFilter.value;

  const pendingMembers = state.members.filter((m) => m.status === 'pending');
  if (pendingMembers.length > 0 && state.memberFilters.status === 'all' && !state.memberFilters.search.trim()) {
    const callout = el('div', 'pending-callout');
    callout.append(el('strong', '', `${pendingMembers.length} üye adayı onay ve klasör eşlemesi bekliyor`));
    const row = el('div', 'row-actions');
    for (const pm of pendingMembers) {
      const btn = el('button', 'primary-btn compact-btn', `${pm.displayName} · Onayla / Eşle`);
      btn.type = 'button';
      btn.addEventListener('click', () => openMemberEditorModal(pm));
      row.append(btn);
    }
    callout.append(row);
    els.captainMembersList.append(callout);
  }

  const q = state.memberFilters.search.trim().toLowerCase();
  const visible = state.members.filter((m) => {
    if (state.memberFilters.status !== 'all' && m.status !== state.memberFilters.status) return false;
    if (state.memberFilters.subteam !== 'all' && (m.subteam || 'Genel') !== state.memberFilters.subteam) return false;
    if (q) {
      const hay = `${m.displayName} ${m.email} ${m.subteam} ${m.driveFolderLabel}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  if (!visible.length) {
    els.captainMembersList.append(el('div', 'card empty-state', 'Bu süzgeçte üye bulunamadı.'));
    return;
  }

  for (const m of visible) {
    const memberTasks = state.tasks.filter((t) => t.assigneeId === m.id && t.published !== false);
    const memberSubs = state.submissions.filter((s) => s.memberId === m.id);

    const card = el('article', 'card member-card');
    const left = el('div', 'member-identity');
    const avatar = el('div', 'avatar-circle', getInitials(m.displayName));
    const info = el('div', 'member-info');
    info.append(
      el('strong', '', `${m.displayName} (${m.subteam})`),
      el(
        'small',
        '',
        `${m.email} · ${m.driveFolderLabel || (m.driveFolderId ? 'Klasör eşlendi' : 'Klasör atanmadı')}${memberTasks.length ? ` · ${memberSubs.length}/${memberTasks.length} teslim` : ''}`,
      ),
    );
    left.append(avatar, info);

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
    editBtn.addEventListener('click', () => openMemberEditorModal(m));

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
          renderShellChrome();
          showToast(`${m.displayName} için portal erişimi kaldırıldı.`, 'info');
          renderCaptainMembers();
        } catch (err) {
          showBanner(err.message, 'error');
          revokeBtn.disabled = false;
        }
      });
      actions.append(revokeBtn);
    } else if (m.status === 'revoked') {
      const restoreBtn = el('button', 'success-btn compact-btn', 'Yeniden aç');
      restoreBtn.type = 'button';
      restoreBtn.addEventListener('click', async () => {
        restoreBtn.disabled = true;
        try {
          const updated = await state.backend.saveMember({ ...m, status: 'active' });
          const idx = state.members.findIndex((item) => item.id === m.id);
          if (idx >= 0) state.members[idx] = updated;
          renderShellChrome();
          showToast(`${m.displayName} yeniden etkinleştirildi.`, 'success');
          renderCaptainMembers();
        } catch (err) {
          showBanner(err.message, 'error');
          restoreBtn.disabled = false;
        }
      });
      actions.append(restoreBtn);
    }

    card.append(left, actions);
    els.captainMembersList.append(card);
  }
}

function renderActiveSection() {
  hideAllViews();
  renderShellChrome();

  switch (state.activeTab) {
    case 'captain-overview':
      renderCaptainOverview();
      els.captainOverviewView.hidden = false;
      break;
    case 'my-tasks':
      renderMyTasks();
      els.myTasksView.hidden = false;
      break;
    case 'shared':
      renderSharedView();
      els.sharedView.hidden = false;
      break;
    case 'team-directory':
      renderTeamDirectory();
      els.teamDirectoryView.hidden = false;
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
    state.taskComments = data.taskComments ?? [];
    state.teamDirectory = data.teamDirectory ?? [];
    state.members = data.members;

    state.activeTab = context.member.role === 'captain' ? 'captain-overview' : 'my-tasks';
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
    closeModal();
    state.expandedTaskId = null;
    state.selectedFiles.clear();
    state.taskNotes.clear();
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

  // Modal Kapatma
  els.modalCloseBtn.addEventListener('click', closeModal);
  els.modalBackdrop.addEventListener('click', (e) => {
    if (e.target === els.modalBackdrop) closeModal();
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !els.modalBackdrop.hidden) closeModal();
  });

  // Ortak Alan Arama ve Ekleme
  els.sharedSearch.addEventListener('input', () => {
    state.sharedSearch = els.sharedSearch.value;
    renderSharedView();
  });
  els.openSharedModalBtn.addEventListener('click', () => openSharedItemModal(null));

  // Teslim Filtreleri ve CSV İndir
  els.submissionsSearch.addEventListener('input', () => {
    state.filters.search = els.submissionsSearch.value;
    renderCaptainSubmissions();
  });
  els.filterWeek.addEventListener('change', () => {
    state.filters.week = els.filterWeek.value;
    renderCaptainSubmissions();
  });
  els.filterSubteam.addEventListener('change', () => {
    state.filters.subteam = els.filterSubteam.value;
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

  els.exportCsvBtn.addEventListener('click', () => {
    const rows = getFilteredSubmissionRows();
    const csv = buildSubmissionsCsv(rows);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `core-roket-teslimler-${state.filters.week || 'tumu'}.csv`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    showToast('Teslim raporu CSV olarak indirildi.', 'success');
  });

  els.quickAssignBtn.addEventListener('click', () => openTaskEditorModal(null));
  els.newTaskBtn.addEventListener('click', () => openTaskEditorModal(null));

  // Kaptan Görev Filtreleri
  els.captainTasksSearch.addEventListener('input', () => {
    state.captainTasksFilters.search = els.captainTasksSearch.value;
    renderCaptainTasks();
  });
  els.captainTasksWeekFilter.addEventListener('change', () => {
    state.captainTasksFilters.week = els.captainTasksWeekFilter.value;
    renderCaptainTasks();
  });
  els.captainTasksPriorityFilter.addEventListener('change', () => {
    state.captainTasksFilters.priority = els.captainTasksPriorityFilter.value;
    renderCaptainTasks();
  });

  // Üye Filtreleri ve Ekleme
  els.newMemberBtn.addEventListener('click', () => openMemberEditorModal(null));
  els.membersSearch.addEventListener('input', () => {
    state.memberFilters.search = els.membersSearch.value;
    renderCaptainMembers();
  });
  els.membersStatusFilter.addEventListener('change', () => {
    state.memberFilters.status = els.membersStatusFilter.value;
    renderCaptainMembers();
  });
  els.membersSubteamFilter.addEventListener('change', () => {
    state.memberFilters.subteam = els.membersSubteamFilter.value;
    renderCaptainMembers();
  });
}

async function init() {
  hydrateStaticIcons();
  syncThemeControls();
  bindEvents();
  state.backend = await createPortalBackend();
  await refreshSession();
}

init();
