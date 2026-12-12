// CORE Roket 2027 · Portal Ana Uygulama Denetleyicisi (v3)

import { createPortalBackend } from './backend.mjs';
import { createDocumentViewerController } from './doc-viewer.mjs';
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
  generateTaskCodePrefix,
  getInitials,
  getWeekPresets,
  groupMemberTasks,
  parseChecklistLines,
  parseLinesList,
  parseResourceLines,
  serializeChecklistLines,
  serializeLinesList,
  serializeResourceLines,
} from './ui-helpers.mjs';
import {
  buildPaletteItems,
  renderCalendarView,
  renderInboxView,
  renderInspectorDrawer,
  renderKanbanBoard,
} from './views-drawer-palette.mjs';
import { renderDocumentsView } from './views-documents.mjs';
import { renderEngineeringView, renderGatesView } from './views-engineering.mjs';

const state = {
  backend: null,
  context: null,
  activeTab: 'my-tasks',
  tasks: [],
  submissions: [],
  submissionVersions: [],
  sharedItems: [],
  taskComments: [],
  teamDirectory: [],
  inboxEvents: [],
  gateChecklists: [],
  bomItems: [],
  testLogs: [],
  riskItems: [],
  onboardingSteps: [],
  driveDocuments: [],
  members: [],
  inspectorTaskId: null,
  inspectorQueue: [],
  selectedFiles: new Map(), // taskId -> File
  taskNotes: new Map(), // taskId -> string
  taskErrors: new Map(), // taskId -> string
  taskRetryable: new Set(), // taskId
  uploadingTaskId: null,
  myTasksFilter: 'all',
  sharedCategory: 'all',
  sharedSearch: '',
  docCategory: 'all',
  docGateFilter: 'all',
  docSearch: '',
  docSelectedFolder: '__root__',
  docExpandedFolders: null,
  docTreeOpenMobile: false,
  gateDocsTab: 'all',
  submissionsViewMode: 'table', // 'table' | 'kanban' | 'calendar'
  activeGateCode: 'otr',
  gateSubteamFilter: 'all',
  engineeringTab: 'bom',
  inboxFilter: 'all',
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
  envBadge: document.querySelector('#env-badge'),
  rolePill: document.querySelector('#role-pill'),
  commandPaletteBtn: document.querySelector('#command-palette-btn'),
  commandIcon: document.querySelector('#command-icon'),
  profileQuickBtn: document.querySelector('#profile-quick-btn'),
  profileQuickIcon: document.querySelector('#profile-quick-icon'),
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
  submissionsViewModes: document.querySelector('#submissions-view-modes'),
  toggleSubmissionsFiltersBtn: document.querySelector('#toggle-submissions-filters-btn'),
  submissionsFiltersGrid: document.querySelector('#submissions-filters-grid'),
  submissionsTableWrap: document.querySelector('#submissions-table-wrap'),
  submissionsMobileCards: document.querySelector('#submissions-mobile-cards'),
  submissionsAltView: document.querySelector('#submissions-alt-view'),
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
  inboxView: document.querySelector('#inbox-view'),
  gatesView: document.querySelector('#gates-view'),
  documentsView: document.querySelector('#documents-view'),
  engineeringView: document.querySelector('#engineering-view'),
  profileView: document.querySelector('#profile-view'),
  docViewerPane: document.querySelector('#doc-viewer-pane'),
  docViewerPill: document.querySelector('#doc-viewer-pill'),
  docViewerMobileBackdrop: document.querySelector('#doc-viewer-mobile-backdrop'),
  modalBackdrop: document.querySelector('#modal-backdrop'),
  modalDialog: document.querySelector('#modal-dialog'),
  modalTitle: document.querySelector('#modal-title'),
  modalBody: document.querySelector('#modal-body'),
  modalCloseBtn: document.querySelector('#modal-close-btn'),
  drawerBackdrop: document.querySelector('#drawer-backdrop'),
  inspectorDrawer: document.querySelector('#inspector-drawer'),
  paletteBackdrop: document.querySelector('#palette-backdrop'),
  paletteInput: document.querySelector('#palette-input'),
  paletteResults: document.querySelector('#palette-results'),
  paletteCloseBtn: document.querySelector('#palette-close-btn'),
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
  if (firstInput) setTimeout(() => firstInput.focus(), 10);
}

function closeModal() {
  els.modalBackdrop.hidden = true;
  els.modalBody.replaceChildren();
}

function closeTaskDrawer() {
  state.inspectorTaskId = null;
  els.drawerBackdrop.hidden = true;
  els.inspectorDrawer.replaceChildren();
}

let lastActiveDocUrl = '';

const docViewer = createDocumentViewerController({
  paneEl: els.docViewerPane,
  pillEl: els.docViewerPill,
  backdropEl: els.docViewerMobileBackdrop,
  onStateChange: ({ activeDoc, mode }) => {
    const nextUrl = mode === 'closed' ? '' : (activeDoc?.driveUrl || activeDoc?.url || '');
    if (nextUrl === lastActiveDocUrl) return;
    lastActiveDocUrl = nextUrl;
    if (state.activeTab === 'gates' || state.activeTab === 'documents') {
      const searchActive = document.activeElement?.type === 'search';
      if (!searchActive) {
        renderActiveSection();
      }
    }
  },
});

function openDocumentInViewer(doc, options = {}) {
  if (!doc) return;
  docViewer.open(doc, options);
}

function getActiveDocUrl() {
  const { mode, activeDoc } = docViewer.getState();
  if (mode === 'closed' || !activeDoc) return '';
  return activeDoc.driveUrl || activeDoc.url || '';
}

function openTaskDrawer(task, queueTasks = []) {
  if (!task) return;
  state.inspectorTaskId = task.id;
  if (queueTasks.length) {
    state.inspectorQueue = queueTasks;
  } else if (!state.inspectorQueue.some((t) => t.id === task.id)) {
    state.inspectorQueue = state.tasks;
  }
  els.drawerBackdrop.hidden = false;
  renderInspectorDrawer({
    container: els.inspectorDrawer,
    state,
    task,
    queueTasks: state.inspectorQueue,
    onClose: closeTaskDrawer,
    onSelectTask: (nextTask) => openTaskDrawer(nextTask, state.inspectorQueue),
    onUploadTask: (tid) => handleTaskUpload(tid),
    onOpenDocument: openDocumentInViewer,
    onAfterMutation: () => {
      renderShellChrome();
      renderActiveSection();
      const refreshed = state.tasks.find((t) => t.id === state.inspectorTaskId);
      if (refreshed) openTaskDrawer(refreshed, state.inspectorQueue);
    },
    onShowToast: showToast,
    onShowBanner: showBanner,
    buildCommentsBlock,
  });
}

let paletteItemsCache = [];
let paletteActiveIdx = 0;

function closeCommandPalette() {
  els.paletteBackdrop.hidden = true;
  els.paletteInput.value = '';
  els.paletteResults.replaceChildren();
}

function renderPaletteResults() {
  const q = els.paletteInput.value.trim().toLowerCase();
  const matched = q
    ? paletteItemsCache.filter((i) => `${i.group} ${i.label} ${i.hint}`.toLowerCase().includes(q)).slice(0, 14)
    : paletteItemsCache.slice(0, 12);

  if (paletteActiveIdx >= matched.length) paletteActiveIdx = 0;
  els.paletteResults.replaceChildren();

  if (!matched.length) {
    els.paletteResults.append(el('div', 'empty-state', 'Eşleşen görev, parça veya komut bulunamadı.'));
    return;
  }

  matched.forEach((item, idx) => {
    const btn = el('button', 'palette-item');
    btn.type = 'button';
    btn.dataset.active = String(idx === paletteActiveIdx);
    const left = el('div', 'palette-item-main');
    left.append(icon(item.iconName || 'spark', 'ui-icon'), el('span', '', item.label));
    const right = el('span', 'meta-pill', `${item.group}${item.hint ? ` · ${item.hint}` : ''}`);
    btn.append(left, right);
    btn.addEventListener('click', () => {
      closeCommandPalette();
      item.run();
    });
    els.paletteResults.append(btn);
  });
}

function openCommandPalette() {
  if (state.context?.status !== 'active') return;
  paletteItemsCache = buildPaletteItems({
    state,
    onSwitchTab: (tab) => switchTab(tab),
    onOpenTask: (task) => openTaskDrawer(task, state.tasks),
    onOpenDocument: openDocumentInViewer,
    onToggleTheme: toggleTheme,
    onOpenTaskModal: () => openTaskEditorModal(null),
    onExportCsv: exportSubmissionsCsv,
  });
  paletteActiveIdx = 0;
  els.paletteBackdrop.hidden = false;
  els.paletteInput.value = '';
  renderPaletteResults();
  setTimeout(() => els.paletteInput.focus(), 10);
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
  els.commandIcon.replaceChildren(icon('search', 'ui-icon'));
  els.profileQuickIcon.replaceChildren(icon('user', 'ui-icon'));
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
  els.inboxView.hidden = true;
  els.gatesView.hidden = true;
  els.documentsView.hidden = true;
  els.engineeringView.hidden = true;
  els.profileView.hidden = true;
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

function getNavigationTabs() {
  const member = state.context?.member;
  if (!member) return [];

  const unreadInbox = (state.inboxEvents || []).filter((e) => !e.isRead).length;

  if (member.role === 'captain') {
    const awaitingReview = state.submissions.filter((s) => s.reviewStatus === 'submitted').length;
    const pendingMembers = state.members.filter((m) => m.status === 'pending').length;
    const tabs = [
      { id: 'captain-overview', group: 'Çalışma Alanı', label: 'Genel Bakış', shortLabel: 'Bakış', iconName: 'dashboard', mobilePrimary: true },
      {
        id: 'captain-submissions',
        group: 'Çalışma Alanı',
        label: 'Teslimler',
        shortLabel: 'Teslimler',
        iconName: 'inbox',
        badge: awaitingReview,
        badgeTone: awaitingReview > 0 ? 'alert' : 'neutral',
        mobilePrimary: true,
      },
      { id: 'captain-tasks', group: 'Çalışma Alanı', label: 'Görevler', shortLabel: 'Görevler', iconName: 'tasks', mobilePrimary: true },
      {
        id: 'inbox',
        group: 'Çalışma Alanı',
        label: 'Gelen Kutusu',
        shortLabel: 'Kutu',
        iconName: 'bell',
        badge: unreadInbox,
        badgeTone: unreadInbox > 0 ? 'alert' : 'neutral',
        mobilePrimary: true,
      },
      { id: 'documents', group: 'Çalışma Alanı', label: 'Drive Belgeleri', shortLabel: 'Belgeler', iconName: 'folderOpen', badge: state.driveDocuments.length, badgeTone: 'neutral', mobilePrimary: false },
      { id: 'shared', group: 'Çalışma Alanı', label: 'Ortak Alan', shortLabel: 'Ortak', iconName: 'calendar', mobilePrimary: false },
      {
        id: 'captain-members',
        group: 'Diğer Araçlar',
        secondary: true,
        label: 'Üyeler',
        shortLabel: 'Üyeler',
        iconName: 'users',
        badge: pendingMembers,
        badgeTone: pendingMembers > 0 ? 'alert' : 'neutral',
        mobilePrimary: false,
      },
      { id: 'gates', group: 'Diğer Araçlar', secondary: true, label: 'Kapılar (ÖTR/KTR)', shortLabel: 'Kapılar', iconName: 'shield', mobilePrimary: false },
      { id: 'engineering', group: 'Diğer Araçlar', secondary: true, label: 'Mühendislik', shortLabel: 'Müh.', iconName: 'scale', mobilePrimary: false },
      { id: 'team-directory', group: 'Diğer Araçlar', secondary: true, label: 'Takım Rehberi', shortLabel: 'Takım', iconName: 'users', mobilePrimary: false },
      { id: 'profile', group: 'Diğer Araçlar', secondary: true, label: 'Profilim', shortLabel: 'Profilim', iconName: 'user', mobilePrimary: false },
    ];
    const hasOwnTasks = state.tasks.some((t) => t.assigneeId === member.id && t.published !== false);
    if (hasOwnTasks) {
      tabs.splice(1, 0, { id: 'my-tasks', group: 'Çalışma Alanı', label: 'Görevlerim', shortLabel: 'Görevlerim', iconName: 'folder', mobilePrimary: false });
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
      group: 'Çalışma Alanı',
      label: 'Görevlerim',
      shortLabel: 'Görevlerim',
      iconName: 'tasks',
      badge: openTaskCount,
      badgeTone: openTaskCount > 0 ? 'alert' : 'neutral',
      mobilePrimary: true,
    },
    {
      id: 'inbox',
      group: 'Çalışma Alanı',
      label: 'Gelen Kutusu',
      shortLabel: 'Kutu',
      iconName: 'bell',
      badge: unreadInbox,
      badgeTone: unreadInbox > 0 ? 'alert' : 'neutral',
      mobilePrimary: true,
    },
    { id: 'documents', group: 'Çalışma Alanı', label: 'Drive Belgeleri', shortLabel: 'Belgeler', iconName: 'folderOpen', badge: state.driveDocuments.length, badgeTone: 'neutral', mobilePrimary: true },
    { id: 'shared', group: 'Çalışma Alanı', label: 'Ortak Alan', shortLabel: 'Ortak', iconName: 'calendar', mobilePrimary: true },
    { id: 'gates', group: 'Diğer Araçlar', secondary: true, label: 'Kapılar (ÖTR/KTR)', shortLabel: 'Kapılar', iconName: 'shield', mobilePrimary: false },
    { id: 'engineering', group: 'Diğer Araçlar', secondary: true, label: 'Mühendislik', shortLabel: 'Müh.', iconName: 'scale', mobilePrimary: false },
    { id: 'team-directory', group: 'Diğer Araçlar', secondary: true, label: 'Takım Rehberi', shortLabel: 'Takım', iconName: 'users', mobilePrimary: false },
    { id: 'profile', group: 'Diğer Araçlar', secondary: true, label: 'Profilim', shortLabel: 'Profilim', iconName: 'user', mobilePrimary: false },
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
  document.body.dataset.activeTab = activeMember ? state.activeTab : '';

  if (els.envBadge) {
    els.envBadge.hidden = state.backend?.mode !== 'local';
  }

  if (!activeMember) {
    els.sidebar.hidden = true;
    els.mobileTabbar.hidden = true;
    els.topbarContext.hidden = true;
    els.rolePill.hidden = true;
    els.commandPaletteBtn.hidden = true;
    els.profileQuickBtn.hidden = true;
    els.signoutBtn.hidden = !state.context?.authenticated;
    return;
  }

  els.sidebar.hidden = false;
  els.mobileTabbar.hidden = false;
  els.topbarContext.hidden = false;
  els.commandPaletteBtn.hidden = false;
  els.profileQuickBtn.hidden = false;
  els.signoutBtn.hidden = false;

  const tabs = getNavigationTabs();
  if (!tabs.some((t) => t.id === state.activeTab)) {
    state.activeTab = activeMember.role === 'captain' ? 'captain-overview' : 'my-tasks';
  }
  document.body.dataset.activeTab = state.activeTab;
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

  els.sidebarNav.replaceChildren();
  const primaryTabs = tabs.filter((t) => !t.secondary);
  const secondaryTabs = tabs.filter((t) => t.secondary);

  const buildSidebarLink = (tab) => {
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
    return btn;
  };

  for (const tab of primaryTabs) {
    els.sidebarNav.append(buildSidebarLink(tab));
  }

  if (secondaryTabs.length > 0) {
    const isSecondaryActive = secondaryTabs.some((t) => t.id === state.activeTab);
    if (state.sidebarSecondaryOpen === undefined) {
      state.sidebarSecondaryOpen = isSecondaryActive;
    } else if (isSecondaryActive) {
      state.sidebarSecondaryOpen = true;
    }

    const toggleBtn = el('button', 'sidebar-group-toggle');
    toggleBtn.type = 'button';
    toggleBtn.setAttribute('aria-expanded', String(Boolean(state.sidebarSecondaryOpen)));
    toggleBtn.append(
      el('span', '', 'Diğer Araçlar'),
      el('span', '', state.sidebarSecondaryOpen ? '▾' : '▸'),
    );
    const secList = el('div', 'sidebar-secondary-list');
    secList.hidden = !state.sidebarSecondaryOpen;
    for (const tab of secondaryTabs) {
      secList.append(buildSidebarLink(tab));
    }
    toggleBtn.addEventListener('click', () => {
      state.sidebarSecondaryOpen = !state.sidebarSecondaryOpen;
      toggleBtn.setAttribute('aria-expanded', String(state.sidebarSecondaryOpen));
      toggleBtn.lastElementChild.textContent = state.sidebarSecondaryOpen ? '▾' : '▸';
      secList.hidden = !state.sidebarSecondaryOpen;
    });
    els.sidebarNav.append(toggleBtn, secList);
  }

  els.sidebarUserCard.replaceChildren();
  const profileBtn = el('button', 'user-card-trigger');
  profileBtn.type = 'button';
  profileBtn.setAttribute('aria-label', 'Profilim sayfasını aç');
  if (state.activeTab === 'profile') profileBtn.dataset.active = 'true';

  const cardRow = el('div', 'user-card-row');
  const avatar = el('div', 'avatar-circle', getInitials(activeMember.displayName));
  const meta = el('div', 'user-card-meta');
  meta.append(
    el('strong', '', activeMember.displayName),
    el('small', '', activeMember.role === 'captain' ? 'Takım Kaptanı · Profili aç →' : `${activeMember.subteam} · Profili aç →`),
  );
  cardRow.append(avatar, meta);
  profileBtn.append(cardRow);
  profileBtn.addEventListener('click', () => switchTab('profile'));
  els.sidebarUserCard.append(profileBtn);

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

  els.mobileTabbar.replaceChildren();
  const mobilePrimaryTabs = tabs.filter((t) => t.mobilePrimary).slice(0, 4);
  for (const tab of mobilePrimaryTabs) {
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

  const secondaryForMobile = tabs.filter((t) => !mobilePrimaryTabs.some((p) => p.id === t.id));
  if (secondaryForMobile.length > 0) {
    const moreBtn = el('button', 'mobile-tab-btn');
    moreBtn.type = 'button';
    if (secondaryForMobile.some((t) => t.id === state.activeTab)) {
      moreBtn.setAttribute('aria-current', 'page');
    }
    moreBtn.append(icon('sliders', 'ui-icon'), el('span', '', 'Menü'));
    const extraBadge = secondaryForMobile.reduce((acc, t) => acc + (t.badgeTone === 'alert' ? (t.badge || 0) : 0), 0);
    if (extraBadge > 0) {
      moreBtn.append(el('span', 'mobile-tab-badge', String(extraBadge)));
    }
    moreBtn.addEventListener('click', () => openMobileMoreSheet(secondaryForMobile));
    els.mobileTabbar.append(moreBtn);
  }
}

function openMobileMoreSheet(moreTabs) {
  const existing = document.querySelector('#mobile-more-backdrop');
  if (existing) existing.remove();

  const backdrop = el('div', 'mobile-more-backdrop');
  backdrop.id = 'mobile-more-backdrop';
  const sheet = el('div', 'mobile-more-sheet');
  sheet.setAttribute('role', 'dialog');
  sheet.setAttribute('aria-modal', 'true');
  sheet.setAttribute('aria-label', 'Diğer sayfalar');

  const head = el('div', 'mobile-more-header');
  head.append(el('strong', '', 'Diğer Sayfalar'));
  const closeBtn = el('button', 'ghost-btn compact-btn', 'Kapat');
  closeBtn.type = 'button';
  closeBtn.addEventListener('click', () => backdrop.remove());
  head.append(closeBtn);

  const list = el('div', 'mobile-more-list');
  for (const tab of moreTabs) {
    const btn = el('button', 'sidebar-link');
    btn.type = 'button';
    if (tab.id === state.activeTab) btn.setAttribute('aria-current', 'page');
    const left = el('span', 'sidebar-link-main');
    left.append(icon(tab.iconName, 'ui-icon'), el('span', '', tab.label));
    btn.append(left);
    if (tab.badge > 0) {
      const count = el('span', 'nav-count', String(tab.badge));
      count.dataset.tone = tab.badgeTone || 'neutral';
      btn.append(count);
    }
    btn.addEventListener('click', () => {
      backdrop.remove();
      switchTab(tab.id);
    });
    list.append(btn);
  }

  sheet.append(head, list);
  backdrop.append(sheet);
  backdrop.addEventListener('click', (e) => {
    if (e.target === backdrop) backdrop.remove();
  });
  document.body.append(backdrop);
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

/* ------------------ KAPTAN GENEL BAKIŞ (DASHBOARD + CYCLE ROLLOVER) ------------------ */
function renderCaptainOverview() {
  const currentWeek = state.context?.driveConfig?.currentWeekCode || '2026-W50';
  const activeMembers = state.members.filter((m) => m.status === 'active');
  const pendingMembers = state.members.filter((m) => m.status === 'pending');

  const weekTasks = state.tasks.filter((t) => t.weekCode === currentWeek && t.published !== false);
  const scopedTasks = weekTasks.length ? weekTasks : state.tasks.filter((t) => t.published !== false);
  const memberMap = new Map(state.members.map((m) => [m.id, m]));

  let completedCount = 0;
  let attentionCount = 0;

  for (const task of scopedTasks) {
    const sub = state.submissions.find((s) => s.taskId === task.id && s.memberId === task.assigneeId) ?? null;
    const st = computeTaskStatus(task, sub);
    if (st.code === 'approved' || st.code === 'submitted') completedCount += 1;
    if (st.code === 'overdue' || st.code === 'revision_requested') attentionCount += 1;
  }

  const completionPct = scopedTasks.length ? Math.round((completedCount / scopedTasks.length) * 100) : 0;
  els.overviewSubtitle.textContent = 'Bekleyen incelemeler, geciken görevler ve üyelik onayları';

  els.overviewActions.replaceChildren();
  const assignBtn = el('button', 'primary-btn');
  assignBtn.type = 'button';
  assignBtn.append(icon('plus', 'ui-icon'), el('span', '', 'Görev ata'));
  assignBtn.addEventListener('click', () => openTaskEditorModal(null));
  els.overviewActions.append(assignBtn);

  els.overviewBody.replaceChildren();

  // Aktif hafta ve teslim sayısı (tek yerde, sade)
  const weekStrip = el('section', 'card overview-week-strip');
  const weekMeta = el('div', 'overview-week-meta');
  weekMeta.append(
    el('span', 'week-chip mono', currentWeek),
    el('span', 'overview-week-count', `${completedCount} / ${scopedTasks.length} teslim (%${completionPct})`),
    el('span', 'muted-copy', `${activeMembers.length} aktif üye`),
  );
  const weekTrack = el('div', 'progress-track');
  weekTrack.style.width = '140px';
  const weekFill = el('div', 'progress-fill');
  weekFill.style.width = `${completionPct}%`;
  weekTrack.append(weekFill);
  weekStrip.append(weekMeta, weekTrack);
  els.overviewBody.append(weekStrip);

  // Kaptan Eylem Kuyruğu
  const totalAwaiting = state.submissions.filter((s) => s.reviewStatus === 'submitted').length;
  const overdueTasksCount = scopedTasks.filter((t) => {
    const sub = state.submissions.find((s) => s.taskId === t.id && s.memberId === t.assigneeId) ?? null;
    return computeTaskStatus(t, sub).code === 'overdue';
  }).length;

  const queueGrid = el('div', 'action-queue-grid');

  const qReview = el('button', 'action-queue-card');
  qReview.type = 'button';
  qReview.dataset.attention = String(totalAwaiting > 0);
  const q1Top = el('div', 'action-queue-top');
  q1Top.append(el('span', 'action-queue-title', 'İnceleme bekleyen teslimler'), icon('inbox', 'ui-icon'));
  qReview.append(
    q1Top,
    el('div', 'action-queue-count', String(totalAwaiting)),
    el('div', 'action-queue-hint', totalAwaiting ? 'Teslimler ekranında incele →' : 'İnceleme bekleyen teslim yok'),
  );
  qReview.addEventListener('click', () => {
    state.filters.status = 'submitted';
    switchTab('captain-submissions');
  });

  const qOverdue = el('button', 'action-queue-card');
  qOverdue.type = 'button';
  qOverdue.dataset.danger = String(overdueTasksCount > 0);
  const q2Top = el('div', 'action-queue-top');
  q2Top.append(el('span', 'action-queue-title', 'Geciken görevler'), icon('clock', 'ui-icon'));
  qOverdue.append(
    q2Top,
    el('div', 'action-queue-count', String(overdueTasksCount)),
    el('div', 'action-queue-hint', overdueTasksCount ? 'Geciken görevleri filtrele →' : 'Geciken görev yok'),
  );
  qOverdue.addEventListener('click', () => {
    state.filters.status = 'overdue';
    switchTab('captain-submissions');
  });

  const qMembers = el('button', 'action-queue-card');
  qMembers.type = 'button';
  qMembers.dataset.attention = String(pendingMembers.length > 0);
  const q3Top = el('div', 'action-queue-top');
  q3Top.append(el('span', 'action-queue-title', 'Onay bekleyen üyelikler'), icon('users', 'ui-icon'));
  qMembers.append(
    q3Top,
    el('div', 'action-queue-count', String(pendingMembers.length)),
    el('div', 'action-queue-hint', pendingMembers.length ? 'Üyeler ekranında onayla →' : 'Onay bekleyen başvuru yok'),
  );
  qMembers.addEventListener('click', () => {
    if (els.membersStatusFilter) els.membersStatusFilter.value = 'pending';
    switchTab('captain-members');
  });

  queueGrid.append(qReview, qOverdue, qMembers);
  els.overviewBody.append(queueGrid);

  // Son Gelen Teslimler
  const recentPanel = el('section', 'card panel-card');
  const rpHead = el('div', 'panel-header');
  rpHead.append(el('h2', '', 'Son Gelen Teslimler'));
  const allSubsBtn = el('button', 'ghost-btn compact-btn', 'Tümünü gör →');
  allSubsBtn.type = 'button';
  allSubsBtn.addEventListener('click', () => {
    state.filters.status = 'all';
    switchTab('captain-submissions');
  });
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
        el('small', '', `v${sub.versionNumber || 1} · ${sub.fileName} · ${formatDateTimeShort(sub.submittedAt)}`),
      );
      const right = el('div', 'row-actions');
      const pill = el('span', 'status-pill', st.label);
      pill.dataset.tone = st.tone;
      const reviewBtn = el('button', 'secondary-btn compact-btn', 'İncele');
      reviewBtn.type = 'button';
      if (task) reviewBtn.addEventListener('click', () => openTaskDrawer(task, state.tasks));
      right.append(pill, reviewBtn);
      item.append(main, right);
      list.append(item);
    }
    recentPanel.append(list);
  }
  els.overviewBody.append(recentPanel);

  // İkincil Bölüm: Hafta Yönetimi ve Trendler
  const secondaryDetails = el('details', 'overview-secondary-details');
  const summary = el('summary', 'overview-secondary-summary');
  summary.append(el('span', '', 'Hafta yönetimi, duyuru ve ilerleme trendleri'), el('span', 'muted-copy', 'Aç / Kapat'));
  secondaryDetails.append(summary);

  const secBody = el('div', 'overview-secondary-body');
  const weekControlsRow = el('div', 'row-actions');
  const weekForm = el('form', 'row-actions');
  const weekInput = document.createElement('input');
  weekInput.type = 'text';
  weekInput.value = currentWeek;
  weekInput.setAttribute('aria-label', 'Aktif hafta kodu');
  weekInput.style.width = '112px';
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

  const rolloverBtn = el('button', 'secondary-btn compact-btn');
  rolloverBtn.type = 'button';
  rolloverBtn.append(icon('refresh', 'ui-icon'), el('span', '', 'Eksikleri devret'));
  rolloverBtn.addEventListener('click', () => {
    const presets = getWeekPresets();
    const nextPreset = presets[1];
    openModal('Tamamlanmayan Görevleri Devret', (body) => {
      const form = el('form', 'form-grid');
      const fromLbl = el('label', '', 'Kaynak Hafta');
      const fromInp = document.createElement('input');
      fromInp.value = currentWeek;
      fromInp.required = true;
      fromLbl.append(fromInp);

      const toLbl = el('label', '', 'Hedef Hafta');
      const toInp = document.createElement('input');
      toInp.value = nextPreset.weekCode;
      toInp.required = true;
      toLbl.append(toInp);

      const lblLbl = el('label', 'span-full', 'Hedef Hafta Başlığı');
      const lblInp = document.createElement('input');
      lblInp.value = nextPreset.weekLabel;
      lblInp.required = true;
      lblLbl.append(lblInp);

      const footer = el('div', 'modal-footer span-full');
      const cancelBtn = el('button', 'ghost-btn', 'Vazgeç');
      cancelBtn.type = 'button';
      cancelBtn.addEventListener('click', closeModal);
      const goBtn = el('button', 'primary-btn', 'Eksikleri taşı (+7 gün)');
      goBtn.type = 'submit';
      footer.append(cancelBtn, goBtn);

      form.append(fromLbl, toLbl, lblLbl, footer);
      form.addEventListener('submit', async (e) => {
        e.preventDefault();
        goBtn.disabled = true;
        try {
          const res = await state.backend.rolloverIncompleteTasks({
            fromWeek: fromInp.value.trim(),
            toWeek: toInp.value.trim(),
            toWeekLabel: lblInp.value.trim(),
            daysShift: 7,
          });
          const data = await state.backend.loadWorkspaceData(state.context.member.role);
          state.tasks = data.tasks;
          closeModal();
          showToast(`${res.movedCount || 0} tamamlanmayan görev ${res.toWeek} haftasına devredildi.`, 'success');
          renderCaptainOverview();
        } catch (err) {
          showBanner(err.message, 'error');
        } finally {
          goBtn.disabled = false;
        }
      });
      body.append(form);
    });
  });

  const sharedBtn = el('button', 'secondary-btn compact-btn');
  sharedBtn.type = 'button';
  sharedBtn.append(icon('megaphone', 'ui-icon'), el('span', '', 'Duyuru / Toplantı'));
  sharedBtn.addEventListener('click', () => openSharedItemModal(null));

  weekControlsRow.append(weekForm, rolloverBtn, sharedBtn);
  secBody.append(weekControlsRow);

  const cols = el('div', 'dashboard-columns');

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

  const trendPanel = el('section', 'card panel-card');
  trendPanel.append(el('h2', '', 'Haftalık Döngü Trendi'));
  const weekBuckets = new Map();
  for (const t of state.tasks.filter((x) => x.published !== false)) {
    const b = weekBuckets.get(t.weekCode) || { total: 0, done: 0 };
    b.total += 1;
    const sub = state.submissions.find((s) => s.taskId === t.id && s.memberId === t.assigneeId);
    if (sub && sub.reviewStatus !== 'revision_requested') b.done += 1;
    weekBuckets.set(t.weekCode, b);
  }
  if (!weekBuckets.size) {
    trendPanel.append(el('p', 'muted-copy', 'Henüz haftalık görev verisi yok.'));
  } else {
    const weekBarList = el('div', 'subteam-bar-list');
    for (const [wk, st] of [...weekBuckets.entries()].sort((a, b) => a[0].localeCompare(b[0]))) {
      const pct = Math.round((st.done / st.total) * 100);
      const item = el('div', 'subteam-bar-item');
      const row = el('div', 'subteam-bar-row');
      row.append(el('strong', 'mono', wk), el('span', 'muted-copy', `${st.done}/${st.total} (%${pct})`));
      const tr = el('div', 'progress-track');
      const fl = el('div', 'progress-fill');
      fl.style.width = `${pct}%`;
      tr.append(fl);
      item.append(row, tr);
      weekBarList.append(item);
    }
    trendPanel.append(weekBarList);
  }

  cols.append(subteamPanel, trendPanel);
  secBody.append(cols);
  secondaryDetails.append(secBody);
  els.overviewBody.append(secondaryDetails);
}

/* ------------------ ÜYE GÖREVLERİM (AKILLI GRUPLAMA + ÇEKMECE) ------------------ */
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
    els.myTasksList.append(el('div', 'card empty-state', 'Henüz sana görev atanmadı.'));
    return;
  }

  const firstWeekLabel = myTasks.find((t) => t.weekCode === currentWeek)?.weekLabel || myTasks[0].weekLabel;
  els.myTasksSubtitle.textContent = firstWeekLabel;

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
      el('small', '', 'Göreve tıklayıp kaptan notunu oku ve yeni sürüm yükle.'),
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
    const emptyBox = el('div', 'card empty-state');
    emptyBox.append(el('p', 'muted-copy', 'Bu süzgeçte gösterilecek görev yok.'));
    const resetBtn = el('button', 'secondary-btn compact-btn', 'Süzgeci temizle');
    resetBtn.type = 'button';
    resetBtn.addEventListener('click', () => {
      state.myTasksFilter = 'all';
      renderMyTasks();
    });
    emptyBox.append(resetBtn);
    els.myTasksList.append(emptyBox);
    return;
  }

  const actionRank = (task) => {
    const code = computeTaskStatus(task, getSubmissionByTask(task.id)).code;
    if (code === 'revision_requested') return 0;
    if (code === 'overdue') return 1;
    if (code === 'pending') return 2;
    if (code === 'submitted') return 3;
    return 4;
  };
  const prioritizedTasks = [...visibleTasks].sort((a, b) => {
    const diff = actionRank(a) - actionRank(b);
    if (diff !== 0) return diff;
    return String(a.dueDate || '').localeCompare(String(b.dueDate || ''));
  });

  const grouped = groupMemberTasks(prioritizedTasks, getSubmissionByTask, currentWeek);
  for (const group of grouped) {
    els.myTasksList.append(el('p', 'week-group-label', `${group.label} (${group.items.length})`));

    for (const task of group.items) {
      const submission = getSubmissionByTask(task.id);
      const statusInfo = computeTaskStatus(task, submission);
      const countdown = submission ? null : computeCountdown(task.dueDate);
      const comments = state.taskComments.filter((c) => c.taskId === task.id);
      const priorityInfo = PRIORITY_META[task.priority] || PRIORITY_META.normal;

      const card = el('article', 'task-card');
      card.setAttribute('role', 'listitem');
      card.dataset.taskId = task.id;
      card.dataset.tone = statusInfo.tone;

      const row = el('div', 'task-row');
      const rowMain = el('div', 'task-row-main');

      const titleLine = el('div', 'task-title-line');
      if (task.taskCode) titleLine.append(el('span', 'week-chip mono', task.taskCode));
      const titleBtn = el('button', 'task-title-btn', task.title);
      titleBtn.type = 'button';
      titleBtn.addEventListener('click', () => openTaskDrawer(task, visibleTasks));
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

      if (submission?.versionNumber) {
        meta.append(el('span', 'meta-pill mono', `v${submission.versionNumber}`));
      }
      if (comments.length > 0) {
        const cPill = el('span', 'meta-pill');
        cPill.append(icon('comment', 'ui-icon'), el('span', '', String(comments.length)));
        meta.append(cPill);
      }

      rowMain.append(titleLine, meta);

      if (statusInfo.code === 'revision_requested' && submission?.reviewNote) {
        const revNote = el('p', 'inline-feedback error-text', `Revizyon notu: ${submission.reviewNote}`);
        rowMain.append(revNote);
      }

      const actionLabel = statusInfo.code === 'revision_requested'
        ? 'Revize et'
        : submission
          ? 'Teslimi gör'
          : 'Teslim yükle';
      const openBtn = el(
        'button',
        submission && statusInfo.code !== 'revision_requested' ? 'secondary-btn compact-btn' : 'primary-btn compact-btn',
        actionLabel,
      );
      openBtn.type = 'button';
      openBtn.addEventListener('click', () => openTaskDrawer(task, visibleTasks));

      row.append(rowMain, openBtn);
      card.append(row);
      els.myTasksList.append(card);
    }
  }
}

function buildCommentsBlock(taskId, comments) {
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
            if (state.inspectorTaskId === taskId) {
              const t = state.tasks.find((x) => x.id === taskId);
              if (t) openTaskDrawer(t, state.inspectorQueue);
            }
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
      const task = state.tasks.find((x) => x.id === taskId);
      if (task && state.context.member.role === 'captain' && task.assigneeId !== state.context.member.id) {
        await state.backend.pushInboxEvent({
          recipientId: task.assigneeId,
          eventType: 'comment',
          title: `${task.title} görevine yorum eklendi`,
          body: text,
          targetTab: 'my-tasks',
          targetId: task.id,
        });
      }
      showToast('Not eklendi.', 'success');
      renderActiveSection();
      if (task && state.inspectorTaskId === taskId) {
        openTaskDrawer(task, state.inspectorQueue);
      }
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
    if (state.inspectorTaskId === taskId) {
      const t = state.tasks.find((x) => x.id === taskId);
      if (t) openTaskDrawer(t, state.inspectorQueue);
    }
    return;
  }

  state.uploadingTaskId = taskId;
  state.taskErrors.delete(taskId);
  if (state.inspectorTaskId === taskId) {
    const t = state.tasks.find((x) => x.id === taskId);
    if (t) openTaskDrawer(t, state.inspectorQueue);
  }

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

    const verKey = `${savedSubmission.id}::${savedSubmission.versionNumber || 1}`;
    if (!state.submissionVersions.some((v) => `${v.submissionId}::${v.versionNumber}` === verKey)) {
      state.submissionVersions.unshift({
        id: crypto.randomUUID(),
        submissionId: savedSubmission.id,
        taskId: savedSubmission.taskId,
        memberId: savedSubmission.memberId,
        versionNumber: savedSubmission.versionNumber || 1,
        driveFileId: savedSubmission.driveFileId,
        fileName: savedSubmission.fileName,
        fileSizeBytes: savedSubmission.fileSizeBytes,
        driveWebUrl: savedSubmission.driveWebUrl,
        memberNote: savedSubmission.memberNote,
        reviewStatus: savedSubmission.reviewStatus,
        reviewNote: savedSubmission.reviewNote || '',
        submittedAt: savedSubmission.submittedAt,
      });
    }

    state.selectedFiles.delete(taskId);
    state.taskNotes.delete(taskId);
    state.taskRetryable.delete(taskId);
    state.taskErrors.delete(taskId);
    renderShellChrome();
    showToast(`${savedSubmission.fileName} (v${savedSubmission.versionNumber || 1}) doğrulandı ve teslim edildi.`, 'success');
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
    renderActiveSection();
    if (state.inspectorTaskId === taskId) {
      const t = state.tasks.find((x) => x.id === taskId);
      if (t) openTaskDrawer(t, state.inspectorQueue);
    }
  }
}

/* ------------------ ORTAK ALAN ------------------ */
function renderSharedView() {
  const isCaptain = state.context?.member?.role === 'captain';
  els.openSharedModalBtn.hidden = !isCaptain;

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
  const priorityOrder = { announcement: 0, meeting: 1, milestone: 2, calendar: 3, spec: 4, archive: 5 };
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
  }).sort((a, b) => {
    if (state.sharedCategory === 'all') {
      const pa = priorityOrder[a.category] ?? 9;
      const pb = priorityOrder[b.category] ?? 9;
      if (pa !== pb) return pa - pb;
    }
    return Number(Boolean(b.pinned)) - Number(Boolean(a.pinned));
  });

  els.sharedItemsList.replaceChildren();
  if (!visibleItems.length) {
    const emptyMsg = state.sharedItems.length === 0
      ? 'Henüz ortak alan duyurusu veya toplantı kararı eklenmedi.'
      : 'Bu süzgece uyan kayıt bulunamadı.';
    els.sharedItemsList.append(el('div', 'card empty-state', emptyMsg));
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
      const matchingDoc = (state.driveDocuments || []).find(
        (d) => d.driveUrl === item.externalUrl || (d.driveFileId && item.externalUrl.includes(d.driveFileId)),
      );
      if (matchingDoc) {
        const goDocsBtn = el('button', 'secondary-btn compact-btn');
        goDocsBtn.type = 'button';
        goDocsBtn.append(icon('folderOpen', 'ui-icon'), el('span', '', 'Drive Belgeleri\'nde aç'));
        goDocsBtn.addEventListener('click', () => {
          state.docSelectedFolder = matchingDoc.folderPath || '';
          state.docsMobilePane = 'content';
          switchTab('documents');
          openDocumentInViewer({
            title: matchingDoc.title,
            url: matchingDoc.driveUrl,
            driveFileId: matchingDoc.driveFileId,
            mimeType: matchingDoc.mimeType,
            fileSizeBytes: matchingDoc.fileSizeBytes,
            subtitle: matchingDoc.folderPath,
          });
        });
        actions.append(goDocsBtn);
      } else {
        const openDocBtn = el('button', 'secondary-btn compact-btn');
        openDocBtn.type = 'button';
        openDocBtn.append(icon('panelRight', 'ui-icon'), el('span', '', 'Belgeyi aç'));
        openDocBtn.addEventListener('click', () => {
          openDocumentInViewer({
            title: item.title,
            url: item.externalUrl,
            subtitle: CATEGORY_LABELS[item.category] || 'Ortak Alan',
          });
        });
        actions.append(openDocBtn);
      }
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

/* ------------------ ÜYE TAKIM REHBERİ & KİŞİSEL PROFİL ------------------ */
function buildDirectoryCard(person, { isPreview = false } = {}) {
  const card = el('article', 'card directory-card-rich');
  const head = el('div', 'directory-card-head');
  const left = el('div', 'member-identity');
  const avatar = el('div', 'avatar-circle', getInitials(person.displayName || 'Üye'));
  const meta = el('div', 'member-info');
  meta.append(
    el('strong', '', person.displayName || 'Takım Üyesi'),
    el('small', '', person.role === 'captain' ? `Takım Kaptanı · ${person.subteam || 'Yönetim'}` : (person.subteam || 'Genel')),
  );
  left.append(avatar, meta);
  head.append(left);

  if (!isPreview && person.id === state.context?.member?.id) {
    const editSelfBtn = el('button', 'secondary-btn compact-btn', 'Düzenle');
    editSelfBtn.type = 'button';
    editSelfBtn.addEventListener('click', () => switchTab('profile'));
    head.append(editSelfBtn);
  }
  card.append(head);

  if (person.bio) {
    card.append(el('p', 'directory-bio', person.bio));
  }

  const visible = person.contactVisible !== false;
  const chips = el('div', 'contact-chip-list');
  if (visible) {
    if (person.phone) {
      const a = el('a', 'contact-chip');
      a.href = `tel:${person.phone.replace(/[^\d+]/g, '')}`;
      a.append(icon('phone', 'ui-icon'), el('span', '', person.phone));
      chips.append(a);
    }
    if (person.contactEmail) {
      const a = el('a', 'contact-chip');
      a.href = `mailto:${person.contactEmail}`;
      a.append(icon('mail', 'ui-icon'), el('span', '', person.contactEmail));
      chips.append(a);
    }
    if (person.discordHandle) {
      const s = el('span', 'contact-chip');
      s.append(icon('comment', 'ui-icon'), el('span', '', `Discord: ${person.discordHandle}`));
      chips.append(s);
    }
    if (person.githubUrl) {
      const a = el('a', 'contact-chip');
      a.href = person.githubUrl;
      a.target = '_blank';
      a.rel = 'noopener noreferrer';
      a.append(icon('external', 'ui-icon'), el('span', '', 'GitHub'));
      chips.append(a);
    }
    if (person.linkedinUrl) {
      const a = el('a', 'contact-chip');
      a.href = person.linkedinUrl;
      a.target = '_blank';
      a.rel = 'noopener noreferrer';
      a.append(icon('external', 'ui-icon'), el('span', '', 'LinkedIn'));
      chips.append(a);
    }
  }

  if (chips.childElementCount > 0) {
    card.append(chips);
  } else {
    card.append(
      el(
        'p',
        'muted-copy',
        visible ? 'İletişim bilgisi henüz eklenmemiş.' : 'İletişim bilgileri üye tercihiyle gizli.',
      ),
    );
  }
  return card;
}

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
      grid.append(buildDirectoryCard(p));
    }

    groupWrap.append(grid);
    els.teamDirectoryList.append(groupWrap);
  }
}

function renderProfileView() {
  const member = state.context?.member;
  els.profileView.replaceChildren();
  if (!member) return;

  const header = el('div', 'section-header');
  const headLeft = el('div');
  headLeft.append(
    el('h1', '', 'Profilim'),
    el('p', 'section-caption', 'Kişisel bilgilerini ve takım içi iletişim kanallarını yönet'),
  );
  headLeft.firstChild.id = 'profile-heading';

  const dirBtn = el('button', 'secondary-btn');
  dirBtn.type = 'button';
  dirBtn.append(icon('users', 'ui-icon'), el('span', '', 'Takım Rehberini Gör'));
  dirBtn.addEventListener('click', () => switchTab('team-directory'));
  header.append(headLeft, dirBtn);
  els.profileView.append(header);

  const layout = el('div', 'profile-grid');
  const mainCol = el('div', 'profile-main-col');
  const sideCol = el('div', 'profile-side-col');

  // Üst Profil Özeti ve Drive Durumu Kartı
  const heroCard = el('section', 'card profile-hero-card');
  const heroRow = el('div', 'member-identity');
  const lgAvatar = el('div', 'avatar-circle avatar-circle-lg', getInitials(member.displayName));
  const heroMeta = el('div', 'member-info');
  const pillRow = el('div', 'row-actions');
  const roleBadge = el('span', 'status-pill', member.role === 'captain' ? 'Takım Kaptanı' : 'Takım Üyesi');
  roleBadge.dataset.tone = 'approved';
  const subBadge = el('span', 'meta-pill', member.subteam || 'Genel');
  pillRow.append(roleBadge, subBadge);
  heroMeta.append(
    el('h2', '', member.displayName),
    el('small', 'mono', member.email || ''),
    pillRow,
  );
  heroRow.append(lgAvatar, heroMeta);
  heroCard.append(heroRow);

  const driveBox = el('div', 'profile-drive-row');
  const driveInfo = el('div', 'member-info');
  const isConnected = state.drive.folderVerified && hasValidDriveToken();
  driveInfo.append(
    el('span', 'detail-label', 'Kişisel Drive Teslim Klasörü'),
    el(
      'small',
      '',
      member.driveFolderId
        ? `${member.driveFolderLabel || member.driveFolderId} · ${isConnected ? 'Doğrulandı ve bağlı' : member.pickerBoundAt ? 'Hazır' : 'İlk teslimde bağlanacak'}`
        : 'Henüz atanmış Drive teslim klasörü yok',
    ),
  );
  driveBox.append(driveInfo);
  if (member.driveFolderId && !isConnected) {
    const bindBtn = el('button', 'secondary-btn compact-btn', 'Klasörü bağla');
    bindBtn.type = 'button';
    bindBtn.addEventListener('click', async () => {
      bindBtn.disabled = true;
      try {
        await ensureAssignedFolderConnected();
        showToast('Kişisel Drive klasörün bağlandı.', 'success');
        renderProfileView();
      } catch (err) {
        showBanner(err.message, 'error');
        bindBtn.disabled = false;
      }
    });
    driveBox.append(bindBtn);
  }
  heroCard.append(driveBox);
  mainCol.append(heroCard);

  // Düzenlenebilir İletişim & Biyografi Formu
  const formCard = el('form', 'card panel-card');
  formCard.append(el('h2', '', 'İletişim ve Ulaşılabilirlik Bilgileri'));
  const grid = el('div', 'form-grid');

  const nameLabel = el('label', 'span-full', 'Ad Soyad');
  const nameInput = document.createElement('input');
  nameInput.required = true;
  nameInput.minLength = 2;
  nameInput.maxLength = 80;
  nameInput.value = member.displayName || '';
  nameLabel.append(nameInput);

  const bioLabel = el('label', 'span-full', 'Görev / Uzmanlık Notu');
  const bioInput = document.createElement('input');
  bioInput.maxLength = 240;
  bioInput.placeholder = 'Örn. Aviyonik PCB tasarım, LoRa telemetri ve kurtarma algoritması';
  bioInput.value = member.bio || '';
  bioLabel.append(bioInput);

  const emailLabel = el('label', 'span-full', 'İletişim E-postası (Takım üyelerine açık)');
  const emailRow = el('div', 'profile-input-with-btn');
  const emailInput = document.createElement('input');
  emailInput.type = 'email';
  emailInput.maxLength = 120;
  emailInput.placeholder = 'ornek@example.com';
  emailInput.value = member.contactEmail || '';
  const fillEmailBtn = el('button', 'secondary-btn compact-btn', 'Giriş e-postamı kullan');
  fillEmailBtn.type = 'button';
  fillEmailBtn.addEventListener('click', () => {
    emailInput.value = member.email || '';
    updatePreview();
  });
  emailRow.append(emailInput, fillEmailBtn);
  emailLabel.append(emailRow);

  const phoneLabel = el('label', '', 'Telefon / WhatsApp');
  const phoneInput = document.createElement('input');
  phoneInput.type = 'tel';
  phoneInput.maxLength = 30;
  phoneInput.placeholder = '+90 5XX XXX XX XX';
  phoneInput.value = member.phone || '';
  phoneLabel.append(phoneInput);

  const discordLabel = el('label', '', 'Discord Kullanıcı Adı');
  const discordInput = document.createElement('input');
  discordInput.maxLength = 60;
  discordInput.placeholder = 'kullaniciadi';
  discordInput.value = member.discordHandle || '';
  discordLabel.append(discordInput);

  const githubLabel = el('label', '', 'GitHub Profili');
  const githubInput = document.createElement('input');
  githubInput.type = 'url';
  githubInput.maxLength = 200;
  githubInput.placeholder = 'https://github.com/...';
  githubInput.value = member.githubUrl || '';
  githubLabel.append(githubInput);

  const linkedinLabel = el('label', '', 'LinkedIn Profili');
  const linkedinInput = document.createElement('input');
  linkedinInput.type = 'url';
  linkedinInput.maxLength = 200;
  linkedinInput.placeholder = 'https://linkedin.com/in/...';
  linkedinInput.value = member.linkedinUrl || '';
  linkedinLabel.append(linkedinInput);

  const visLabel = el('label', 'checkbox-label span-full');
  const visCheck = document.createElement('input');
  visCheck.type = 'checkbox';
  visCheck.checked = member.contactVisible !== false;
  visLabel.append(visCheck, el('span', '', 'İletişim bilgilerim Takım sayfasında diğer üyelere görünsün'));

  const footer = el('div', 'modal-footer span-full');
  const saveBtn = el('button', 'primary-btn', 'Profili kaydet');
  saveBtn.type = 'submit';
  footer.append(saveBtn);

  grid.append(nameLabel, bioLabel, emailLabel, phoneLabel, discordLabel, githubLabel, linkedinLabel, visLabel, footer);
  formCard.append(grid);
  mainCol.append(formCard);

  // Canlı Önizleme Kartı
  const previewCard = el('section', 'card panel-card');
  previewCard.append(
    el('h2', '', 'Takım Rehberinde Görünümün'),
    el('p', 'section-caption', 'Diğer takım üyeleri Takım sekmesinde seni bu kartla görür.'),
  );
  const previewSlot = el('div');
  previewCard.append(previewSlot);
  sideCol.append(previewCard);

  function getDraftProfile() {
    return {
      id: member.id,
      displayName: nameInput.value.trim() || member.displayName,
      subteam: member.subteam,
      role: member.role,
      bio: bioInput.value.trim(),
      contactEmail: emailInput.value.trim(),
      phone: phoneInput.value.trim(),
      discordHandle: discordInput.value.trim(),
      githubUrl: githubInput.value.trim(),
      linkedinUrl: linkedinInput.value.trim(),
      contactVisible: visCheck.checked,
    };
  }

  function updatePreview() {
    previewSlot.replaceChildren(buildDirectoryCard(getDraftProfile(), { isPreview: true }));
  }

  for (const inp of [nameInput, bioInput, emailInput, phoneInput, discordInput, githubInput, linkedinInput]) {
    inp.addEventListener('input', updatePreview);
  }
  visCheck.addEventListener('change', updatePreview);
  updatePreview();

  formCard.addEventListener('submit', async (e) => {
    e.preventDefault();
    saveBtn.disabled = true;
    try {
      const draft = getDraftProfile();
      const saved = await state.backend.updateMyProfile(draft);
      Object.assign(state.context.member, {
        displayName: saved.displayName ?? draft.displayName,
        phone: saved.phone ?? draft.phone,
        contactEmail: saved.contactEmail ?? draft.contactEmail,
        bio: saved.bio ?? draft.bio,
        discordHandle: saved.discordHandle ?? draft.discordHandle,
        githubUrl: saved.githubUrl ?? draft.githubUrl,
        linkedinUrl: saved.linkedinUrl ?? draft.linkedinUrl,
        contactVisible: saved.contactVisible !== false,
      });

      const dirIdx = state.teamDirectory.findIndex((p) => p.id === member.id);
      const dirEntry = {
        id: member.id,
        displayName: state.context.member.displayName,
        subteam: member.subteam,
        role: member.role,
        bio: state.context.member.bio,
        contactVisible: state.context.member.contactVisible,
        contactEmail: state.context.member.contactVisible ? state.context.member.contactEmail : '',
        phone: state.context.member.contactVisible ? state.context.member.phone : '',
        discordHandle: state.context.member.contactVisible ? state.context.member.discordHandle : '',
        githubUrl: state.context.member.contactVisible ? state.context.member.githubUrl : '',
        linkedinUrl: state.context.member.contactVisible ? state.context.member.linkedinUrl : '',
      };
      if (dirIdx >= 0) state.teamDirectory[dirIdx] = dirEntry;
      else state.teamDirectory.push(dirEntry);

      const mIdx = state.members.findIndex((m) => m.id === member.id);
      if (mIdx >= 0) Object.assign(state.members[mIdx], state.context.member);

      renderShellChrome();
      renderProfileView();
      showToast('Profil bilgilerin kaydedildi.', 'success');
    } catch (err) {
      showBanner(err.message, 'error');
      saveBtn.disabled = false;
    }
  });

  layout.append(mainCol, sideCol);
  els.profileView.append(layout);
}

/* ------------------ KAPTAN TESLİMLER (TABLO + KANBAN + TAKVİM) ------------------ */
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
          entry.task.taskCode || '',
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

function exportSubmissionsCsv() {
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
  const extraSubteams = activeMembers
    .map((m) => m.subteam || 'Genel')
    .filter((st) => !SUBTEAM_OPTIONS.includes(st))
    .sort((a, b) => a.localeCompare(b, 'tr'));
  const subteams = [...SUBTEAM_OPTIONS, ...new Set(extraSubteams)];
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
  const queueTasks = rows.map((r) => r.task);

  const submittedCount = rows.filter((r) => r.submission).length;
  const approvedCount = rows.filter((r) => r.statusInfo.code === 'approved').length;
  els.submissionsSummary.textContent = `${rows.length} görev · ${submittedCount} teslim · ${approvedCount} onaylı`;

  // Görünüm seçici: Tablo / Pano (Kanban) / Takvim
  els.submissionsViewModes.replaceChildren();
  const modes = [
    { id: 'table', label: 'Tablo', iconName: 'tasks' },
    { id: 'kanban', label: 'Pano (Kanban)', iconName: 'kanban' },
    { id: 'calendar', label: 'Takvim', iconName: 'calendar' },
  ];
  for (const m of modes) {
    const pill = el('button', 'filter-pill');
    pill.type = 'button';
    pill.setAttribute('aria-pressed', String(state.submissionsViewMode === m.id));
    pill.append(icon(m.iconName, 'ui-icon'), el('span', '', m.label));
    pill.style.display = 'inline-flex';
    pill.style.alignItems = 'center';
    pill.style.gap = '0.35rem';
    pill.addEventListener('click', () => {
      state.submissionsViewMode = m.id;
      renderCaptainSubmissions();
    });
    els.submissionsViewModes.append(pill);
  }

  if (state.submissionsViewMode === 'kanban') {
    els.submissionsTableWrap.hidden = true;
    if (els.submissionsMobileCards) els.submissionsMobileCards.hidden = true;
    els.submissionsAltView.hidden = false;
    renderKanbanBoard({
      container: els.submissionsAltView,
      rows,
      onInspect: (task) => openTaskDrawer(task, queueTasks),
    });
    return;
  }

  if (state.submissionsViewMode === 'calendar') {
    els.submissionsTableWrap.hidden = true;
    if (els.submissionsMobileCards) els.submissionsMobileCards.hidden = true;
    els.submissionsAltView.hidden = false;
    renderCalendarView({
      container: els.submissionsAltView,
      state,
      rows,
      onInspectTask: (task) => openTaskDrawer(task, queueTasks),
    });
    return;
  }

  els.submissionsTableWrap.hidden = false;
  if (els.submissionsMobileCards) {
    els.submissionsMobileCards.hidden = false;
    els.submissionsMobileCards.replaceChildren();
  }
  els.submissionsAltView.hidden = true;
  els.captainSubmissionsTbody.replaceChildren();

  if (!rows.length) {
    const tr = el('tr');
    const emptyMsg = state.tasks.length === 0
      ? 'Henüz görev veya teslim kaydı yok.'
      : 'Seçili filtrelere uyan görev veya teslim bulunamadı.';
    const td = el('td', 'empty-state', emptyMsg);
    td.colSpan = 5;
    tr.append(td);
    els.captainSubmissionsTbody.append(tr);
    if (els.submissionsMobileCards) {
      els.submissionsMobileCards.append(el('div', 'card empty-state', emptyMsg));
    }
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
    const taskBtn = el('button', 'task-title-btn', `${task.taskCode ? `${task.taskCode} · ` : ''}${task.title}`);
    taskBtn.type = 'button';
    taskBtn.addEventListener('click', () => openTaskDrawer(task, queueTasks));
    tdTask.append(taskBtn);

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
      const previewLink = el('button', 'table-link link-as-btn', `v${submission.versionNumber || 1} · ${submission.fileName} (${formatDateTimeShort(submission.submittedAt)})`);
      previewLink.type = 'button';
      previewLink.addEventListener('click', () => {
        openDocumentInViewer({
          title: submission.fileName,
          url: submission.driveWebUrl,
          driveFileId: submission.driveFileId,
          mimeType: submission.mimeType,
          fileSizeBytes: submission.fileSizeBytes,
          subtitle: `${member?.displayName || 'Üye'} · ${task.taskCode || 'Teslim'}`,
        });
      });

      const reviewBtn = el('button', 'secondary-btn compact-btn', submission.reviewStatus === 'submitted' ? 'İncele' : 'Güncelle');
      reviewBtn.type = 'button';
      reviewBtn.addEventListener('click', () => openTaskDrawer(task, queueTasks));

      wrap.append(previewLink, reviewBtn);
      tdFile.append(wrap);
    } else {
      const openTaskBtn = el('button', 'ghost-btn compact-btn', 'Ayrıntı');
      openTaskBtn.type = 'button';
      openTaskBtn.addEventListener('click', () => openTaskDrawer(task, queueTasks));
      tdFile.append(openTaskBtn);
    }

    tr.append(tdMember, tdTask, tdDue, tdStatus, tdFile);
    els.captainSubmissionsTbody.append(tr);

    if (els.submissionsMobileCards) {
      const mCard = el('article', 'card submission-mobile-card');
      const mHead = el('div', 'submission-mobile-head');
      const mTitle = el('button', 'task-title-btn', `${task.taskCode ? `${task.taskCode} · ` : ''}${task.title}`);
      mTitle.type = 'button';
      mTitle.addEventListener('click', () => openTaskDrawer(task, queueTasks));
      const mPill = el('span', 'status-pill', statusInfo.label);
      mPill.dataset.tone = statusInfo.tone;
      mHead.append(mTitle, mPill);

      const mMeta = el('div', 'submission-mobile-meta');
      mMeta.append(
        el('span', '', `${member?.displayName || 'Üye'} (${member?.subteam || 'Genel'})`),
        el('span', '', `${task.weekCode} · ${formatShortDate(task.dueDate)}`),
      );

      const mActions = el('div', 'row-actions');
      if (submission) {
        const mPreview = el('button', 'ghost-btn compact-btn', `v${submission.versionNumber || 1} · ${submission.fileName}`);
        mPreview.type = 'button';
        mPreview.addEventListener('click', () => {
          openDocumentInViewer({
            title: submission.fileName,
            url: submission.driveWebUrl,
            driveFileId: submission.driveFileId,
            mimeType: submission.mimeType,
            fileSizeBytes: submission.fileSizeBytes,
            subtitle: `${member?.displayName || 'Üye'} · ${task.taskCode || 'Teslim'}`,
          });
        });
        const mReview = el('button', 'secondary-btn compact-btn', submission.reviewStatus === 'submitted' ? 'İncele' : 'Güncelle');
        mReview.type = 'button';
        mReview.addEventListener('click', () => openTaskDrawer(task, queueTasks));
        mActions.append(mReview, mPreview);
      } else {
        const mOpen = el('button', 'secondary-btn compact-btn', 'Ayrıntı');
        mOpen.type = 'button';
        mOpen.addEventListener('click', () => openTaskDrawer(task, queueTasks));
        mActions.append(mOpen);
      }

      mCard.append(mHead, mMeta, mActions);
      els.submissionsMobileCards.append(mCard);
    }
  }
}

/* ------------------ KAPTAN GÖREVLER & TOPLU ATAMA ------------------ */
function openTaskEditorModal(task = null, isDuplicate = false) {
  const isEdit = Boolean(task && !isDuplicate);
  const assignable = state.members.filter((m) => m.status === 'active');
  const presets = getWeekPresets();

  openModal(isEdit ? 'Görevi Düzenle' : isDuplicate ? 'Görev Kopyala' : 'Haftalık Görev Ata', (body) => {
    const form = el('form', 'form-grid');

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

    const codeLabel = el('label', '', 'Görev kodu (isteğe bağlı)');
    const codeInput = document.createElement('input');
    codeInput.name = 'taskCode';
    codeInput.className = 'mono';
    codeInput.maxLength = 16;
    codeInput.placeholder = 'Boşsa otomatik (AVI-03)';
    codeInput.value = isEdit ? (task?.taskCode || '') : '';
    codeLabel.append(codeInput);

    const tagLabel = el('label', 'span-full', 'Alt ekip etiketi (isteğe bağlı)');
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

    const chkLabel = el('label', 'span-full', 'Teslim Kriterleri / Kontrol Listesi (her satıra bir madde)');
    const chkArea = document.createElement('textarea');
    chkArea.name = 'checklistRaw';
    chkArea.rows = 2;
    chkArea.placeholder = 'Örn. OpenRocket stabilite 1.5–2 cal arasında\nKaynakça eklendi';
    chkArea.value = serializeChecklistLines(task?.checklist || []);
    chkLabel.append(chkArea);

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
      codeLabel,
      tagLabel,
      outLabel,
      descLabel,
      chkLabel,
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
          checklist: parseChecklistLines(chkArea.value),
          resourceLinks: parseResourceLines(resArea.value),
          published: pubCheck.checked,
        };

        if (isEdit) {
          const saved = await state.backend.saveTask({
            ...basePayload,
            id: task.id,
            taskCode: codeInput.value.trim() || task.taskCode,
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
            const mem = assignable.find((m) => m.id === selectedIds[0]);
            const autoCode = codeInput.value.trim()
              || `${generateTaskCodePrefix(basePayload.subteamTag || mem?.subteam)}-${String(state.tasks.length + 1).padStart(2, '0')}`;
            const saved = await state.backend.saveTask({
              ...basePayload,
              taskCode: autoCode,
              assigneeId: selectedIds[0],
            });
            state.tasks.unshift(saved);
            if (saved.published) {
              await state.backend.pushInboxEvent({
                recipientId: saved.assigneeId,
                eventType: 'task_assigned',
                title: `Yeni görev: ${saved.title} (${saved.taskCode})`,
                body: `Son teslim: ${formatShortDate(saved.dueDate)}`,
                targetTab: 'my-tasks',
                targetId: saved.id,
              });
            }
            showToast('Haftalık görev yayımlandı.', 'success');
          } else {
            const createdList = await state.backend.createTasksBulk(
              selectedIds.map((assigneeId, idx) => {
                const mem = assignable.find((m) => m.id === assigneeId);
                const team = basePayload.subteamTag || mem?.subteam || 'COR';
                const autoCode = codeInput.value.trim()
                  ? `${codeInput.value.trim()}-${idx + 1}`
                  : `${generateTaskCodePrefix(team)}-${String(state.tasks.length + idx + 1).padStart(2, '0')}`;
                return {
                  ...basePayload,
                  taskCode: autoCode,
                  assigneeId,
                  subteamTag: team,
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
      const hay = `${task.taskCode || ''} ${task.title} ${task.expectedOutput} ${assignee?.displayName || ''} ${assignee?.subteam || ''}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  els.captainTasksList.replaceChildren();
  if (!visible.length) {
    const emptyBox = el('div', 'card empty-state');
    if (state.tasks.length === 0) {
      emptyBox.append(el('p', 'muted-copy', 'Henüz görev atanmadı.'));
      const firstBtn = el('button', 'primary-btn compact-btn', 'İlk görevi ata');
      firstBtn.type = 'button';
      firstBtn.addEventListener('click', () => openTaskEditorModal(null));
      emptyBox.append(firstBtn);
    } else {
      emptyBox.append(el('p', 'muted-copy', 'Seçili filtrelere uyan görev bulunamadı.'));
      const clearBtn = el('button', 'secondary-btn compact-btn', 'Filtreleri temizle');
      clearBtn.type = 'button';
      clearBtn.addEventListener('click', () => {
        state.captainTasksFilters = { search: '', week: 'all', priority: 'all' };
        els.captainTasksSearch.value = '';
        els.captainTasksWeekFilter.value = 'all';
        els.captainTasksPriorityFilter.value = 'all';
        renderCaptainTasks();
      });
      emptyBox.append(clearBtn);
    }
    els.captainTasksList.append(emptyBox);
    return;
  }

  for (const task of visible) {
    const assignee = memberMap.get(task.assigneeId);
    const submission = state.submissions.find((s) => s.taskId === task.id && s.memberId === task.assigneeId);
    const statusInfo = computeTaskStatus(task, submission);
    const comments = state.taskComments.filter((c) => c.taskId === task.id);

    const card = el('article', 'task-card');
    card.dataset.tone = statusInfo.tone;
    const row = el('div', 'task-row');
    const main = el('div', 'task-row-main');

    const titleLine = el('div', 'task-title-line');
    if (task.taskCode) titleLine.append(el('span', 'week-chip mono', task.taskCode));
    const titleBtn = el('button', 'task-title-btn', `${task.title} — ${assignee?.displayName || 'Üye'}`);
    titleBtn.type = 'button';
    titleBtn.addEventListener('click', () => openTaskDrawer(task, visible));
    titleLine.append(titleBtn);
    if (!task.published) titleLine.append(el('span', 'meta-pill', 'Taslak'));
    if (task.priority === 'high') {
      const p = el('span', 'meta-pill', 'Yüksek');
      p.dataset.priority = 'high';
      titleLine.append(p);
    }

    const meta = el('div', 'task-meta-inline');
    const statusBadge = el('span', 'status-pill', statusInfo.label);
    statusBadge.dataset.tone = statusInfo.tone;
    meta.append(el('span', '', `${task.weekLabel} · Son: ${formatShortDate(task.dueDate)}`), statusBadge);
    if (comments.length > 0) {
      const cp = el('span', 'meta-pill');
      cp.append(icon('comment', 'ui-icon'), el('span', '', `${comments.length} not`));
      meta.append(cp);
    }

    main.append(titleLine, meta);

    const actions = el('div', 'row-actions');
    const openBtn = el('button', 'secondary-btn compact-btn', 'Aç');
    openBtn.type = 'button';
    openBtn.addEventListener('click', () => openTaskDrawer(task, visible));

    const editBtn = el('button', 'ghost-btn compact-btn', 'Düzenle');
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

    actions.append(openBtn, editBtn, dupBtn, delBtn);
    row.append(main, actions);
    card.append(row);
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
        if (idx >= 0) state.members[idx] = saved;
        else state.members.push(saved);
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

  const extraSubteams = state.members
    .map((m) => m.subteam || 'Genel')
    .filter((st) => !SUBTEAM_OPTIONS.includes(st))
    .sort((a, b) => a.localeCompare(b, 'tr'));
  const subteams = [...SUBTEAM_OPTIONS, ...new Set(extraSubteams)];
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
    case 'inbox':
      renderInboxView({
        container: els.inboxView,
        state,
        onOpenEvent: async (ev) => {
          if (!ev.isRead) {
            await state.backend.markInboxRead(ev.id).catch(() => {});
            ev.isRead = true;
          }
          if (ev.targetTab && ev.targetTab !== 'inbox') {
            switchTab(ev.targetTab);
          } else {
            renderShellChrome();
          }
          if (ev.targetId) {
            const targetTask = state.tasks.find((t) => t.id === ev.targetId);
            if (targetTask) openTaskDrawer(targetTask, state.tasks);
          }
        },
        onAfterRead: () => {
          renderShellChrome();
          renderActiveSection();
        },
        onShowBanner: showBanner,
      });
      els.inboxView.hidden = false;
      break;
    case 'gates':
      renderGatesView({
        container: els.gatesView,
        state,
        activeDocUrl: getActiveDocUrl(),
        onOpenDocument: openDocumentInViewer,
        onSwitchTab: switchTab,
        openModal,
        closeModal,
        onShowToast: showToast,
        onShowBanner: showBanner,
      });
      els.gatesView.hidden = false;
      break;
    case 'documents':
      renderDocumentsView({
        container: els.documentsView,
        state,
        activeDocUrl: getActiveDocUrl(),
        onOpenDocument: openDocumentInViewer,
        openModal,
        closeModal,
        onShowToast: showToast,
        onShowBanner: showBanner,
      });
      els.documentsView.hidden = false;
      break;
    case 'engineering':
      renderEngineeringView({
        container: els.engineeringView,
        state,
        onOpenDocument: openDocumentInViewer,
        openModal,
        closeModal,
        onShowToast: showToast,
        onShowBanner: showBanner,
      });
      els.engineeringView.hidden = false;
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
    case 'profile':
      renderProfileView();
      els.profileView.hidden = false;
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
    state.submissionVersions = data.submissionVersions ?? [];
    state.sharedItems = data.sharedItems;
    state.taskComments = data.taskComments ?? [];
    state.teamDirectory = data.teamDirectory ?? [];
    state.inboxEvents = data.inboxEvents ?? [];
    state.gateChecklists = data.gateChecklists ?? [];
    state.bomItems = data.bomItems ?? [];
    state.testLogs = data.testLogs ?? [];
    state.riskItems = data.riskItems ?? [];
    state.onboardingSteps = data.onboardingSteps ?? [];
    state.driveDocuments = data.driveDocuments ?? [];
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
  els.toggleSubmissionsFiltersBtn?.addEventListener('click', () => {
    const isOpen = els.submissionsFiltersGrid.classList.toggle('is-open');
    els.toggleSubmissionsFiltersBtn.setAttribute('aria-expanded', String(isOpen));
  });
  els.profileQuickBtn.addEventListener('click', () => switchTab('profile'));
  els.commandPaletteBtn.addEventListener('click', openCommandPalette);
  els.paletteCloseBtn.addEventListener('click', closeCommandPalette);
  els.paletteInput.addEventListener('input', () => {
    paletteActiveIdx = 0;
    renderPaletteResults();
  });
  els.paletteBackdrop.addEventListener('click', (e) => {
    if (e.target === els.paletteBackdrop) closeCommandPalette();
  });

  els.drawerBackdrop.addEventListener('click', (e) => {
    if (e.target === els.drawerBackdrop) closeTaskDrawer();
  });

  const doSignOut = async () => {
    resetDriveSession();
    closeModal();
    closeTaskDrawer();
    closeCommandPalette();
    docViewer.close();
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

  els.modalCloseBtn.addEventListener('click', closeModal);
  els.modalBackdrop.addEventListener('click', (e) => {
    if (e.target === els.modalBackdrop) closeModal();
  });

  document.addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
      e.preventDefault();
      if (els.paletteBackdrop.hidden) openCommandPalette();
      else closeCommandPalette();
      return;
    }
    if (e.key === 'Escape') {
      if (!els.paletteBackdrop.hidden) closeCommandPalette();
      else if (!els.modalBackdrop.hidden) closeModal();
      else if (!els.drawerBackdrop.hidden) closeTaskDrawer();
      else docViewer.handleEscape();
    }
    if (!els.paletteBackdrop.hidden && (e.key === 'ArrowDown' || e.key === 'ArrowUp' || e.key === 'Enter')) {
      const items = [...els.paletteResults.querySelectorAll('.palette-item')];
      if (!items.length) return;
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        paletteActiveIdx = (paletteActiveIdx + 1) % items.length;
        renderPaletteResults();
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        paletteActiveIdx = (paletteActiveIdx - 1 + items.length) % items.length;
        renderPaletteResults();
      } else if (e.key === 'Enter') {
        e.preventDefault();
        items[paletteActiveIdx]?.click();
      }
    }
  });

  els.sharedSearch.addEventListener('input', () => {
    state.sharedSearch = els.sharedSearch.value;
    renderSharedView();
  });
  els.openSharedModalBtn.addEventListener('click', () => openSharedItemModal(null));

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

  els.exportCsvBtn.addEventListener('click', exportSubmissionsCsv);
  els.quickAssignBtn.addEventListener('click', () => openTaskEditorModal(null));
  els.newTaskBtn.addEventListener('click', () => openTaskEditorModal(null));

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
