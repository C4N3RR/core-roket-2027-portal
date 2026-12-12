// CORE Roket 2027 · Drive Belgeleri Merkezi Deposu Görünümü (Dosya Ağacı + Gezgin)

import { icon } from './icons.mjs';
import {
  DOC_CATEGORIES,
  DOC_CATEGORY_LABELS,
  DRIVE_ROOT_FOLDERS,
  GATE_META,
  SUBTEAM_OPTIONS,
  buildDocumentFolderTree,
  extractDriveResourceInfo,
  filterDocumentsBySelection,
  formatBytes,
  getFileTypeBadge,
  parseFolderSegments,
} from './ui-helpers.mjs';

function el(tag, className = '', text = '') {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== '') node.textContent = text;
  return node;
}

const GATE_LABEL_SHORT = Object.fromEntries(GATE_META.map((g) => [g.id, g.shortLabel]));

function expandAncestors(expandedSet, folderPath) {
  const segs = parseFolderSegments(folderPath);
  let acc = '';
  for (let i = 0; i < segs.length; i += 1) {
    acc = i === 0 ? segs[i] : `${acc} / ${segs[i]}`;
    expandedSet.add(acc);
  }
}

function buildPersonalDeliveryDocs(state) {
  const items = [];
  const member = state.context?.member;
  const isCaptain = member?.role === 'captain';
  const isSupabase = state.backend?.mode === 'supabase';
  const tasks = state.tasks || [];
  const submissions = state.submissions || [];

  if (!isCaptain) {
    if (member?.driveFolderId && isSupabase) {
      items.push({
        id: 'virtual_my_folder',
        title: `Kişisel Teslim Klasörüm (${member.displayName})`,
        description: member.driveFolderLabel || 'Kişisel görev teslim Drive klasörün',
        folderPath: '06 - Kişisel Görev Teslimleri',
        category: 'other',
        driveFileId: member.driveFolderId,
        driveUrl: `https://drive.google.com/drive/folders/${member.driveFolderId}`,
        mimeType: 'application/vnd.google-apps.folder',
        fileSizeBytes: 0,
        gateTags: [],
        subteamScope: member.subteam || 'Genel',
        pinned: false,
        sortOrder: 1,
        readOnlyVirtual: true,
      });
    }
    for (const sub of submissions) {
      const task = tasks.find((t) => t.id === sub.taskId);
      items.push({
        id: `virtual_sub_${sub.id}`,
        title: `${sub.fileName} (v${sub.versionNumber || 1})`,
        description: task ? `${task.taskCode ? `${task.taskCode} · ` : ''}${task.title}` : 'Yüklenen görev teslimi',
        folderPath: '06 - Kişisel Görev Teslimleri',
        category: 'other',
        driveFileId: sub.driveFileId || '',
        driveUrl: sub.driveWebUrl,
        mimeType: sub.mimeType || 'application/octet-stream',
        fileSizeBytes: Number(sub.fileSizeBytes || 0),
        gateTags: [],
        subteamScope: member?.subteam || 'Genel',
        pinned: false,
        sortOrder: 10,
        readOnlyVirtual: true,
      });
    }
    return items;
  }

  const members = state.members || [];
  const memberMap = new Map(members.map((m) => [m.id, m]));

  for (const m of members) {
    if (m.status !== 'active' || !m.driveFolderId) continue;
    if (isSupabase) {
      items.push({
        id: `virtual_folder_${m.id}`,
        title: `${m.displayName} (Kişisel Drive Klasörü)`,
        description: m.driveFolderLabel || `06 - Kişisel Görev Teslimleri / ${m.displayName}`,
        folderPath: `06 - Kişisel Görev Teslimleri / ${m.displayName}`,
        category: 'other',
        driveFileId: m.driveFolderId,
        driveUrl: `https://drive.google.com/drive/folders/${m.driveFolderId}`,
        mimeType: 'application/vnd.google-apps.folder',
        fileSizeBytes: 0,
        gateTags: [],
        subteamScope: m.subteam || 'Genel',
        pinned: false,
        sortOrder: 1,
        readOnlyVirtual: true,
      });
    }
  }

  for (const sub of submissions) {
    const owner = memberMap.get(sub.memberId);
    const task = tasks.find((t) => t.id === sub.taskId);
    items.push({
      id: `virtual_sub_${sub.id}`,
      title: `${sub.fileName} (v${sub.versionNumber || 1})`,
      description: task ? `${task.taskCode ? `${task.taskCode} · ` : ''}${task.title}` : 'Üye teslimi',
      folderPath: `06 - Kişisel Görev Teslimleri / ${owner?.displayName || 'Üye'}`,
      category: 'other',
      driveFileId: sub.driveFileId || '',
      driveUrl: sub.driveWebUrl,
      mimeType: sub.mimeType || 'application/octet-stream',
      fileSizeBytes: Number(sub.fileSizeBytes || 0),
      gateTags: [],
      subteamScope: owner?.subteam || 'Genel',
      pinned: false,
      sortOrder: 10,
      readOnlyVirtual: true,
    });
  }

  return items;
}

export function renderDocumentsView({
  container,
  state,
  activeDocUrl = '',
  onOpenDocument,
  openModal,
  closeModal,
  onShowToast,
  onShowBanner,
}) {
  container.replaceChildren();
  const isCaptain = state.context?.member?.role === 'captain';
  const docs = state.driveDocuments || [];
  const allDocs = [...docs, ...buildPersonalDeliveryDocs(state)];

  if (!(state.docExpandedFolders instanceof Set)) {
    const initialTree = buildDocumentFolderTree(allDocs, { baseFolders: DRIVE_ROOT_FOLDERS });
    state.docExpandedFolders = new Set(
      initialTree.roots.filter((r) => r.children.length > 0).map((r) => r.path),
    );
  }

  // Kompakt Üst Başlık ve Birleşik Araç Çubuğu
  const headBar = el('div', 'docs-head-bar');
  const titleWrap = el('div', 'docs-head-title');
  titleWrap.append(
    el('h1', '', 'Drive Belgeleri'),
    el('span', 'meta-pill', `${allDocs.length} belge · ${DRIVE_ROOT_FOLDERS.length} klasör`),
  );

  const controls = el('div', 'docs-head-controls');

  const searchWrap = el('div', 'search-field');
  const searchIcon = el('span', 'search-icon-slot');
  searchIcon.setAttribute('aria-hidden', 'true');
  searchIcon.append(icon('search', 'ui-icon'));
  const searchInput = document.createElement('input');
  searchInput.type = 'search';
  searchInput.placeholder = 'Belge, EK veya klasör ara…';
  searchInput.setAttribute('aria-label', 'Drive belgelerinde ara');
  searchInput.value = state.docSearch || '';
  searchWrap.append(searchIcon, searchInput);

  const gateCtrl = el('label', 'filter-control');
  gateCtrl.append(el('span', 'sr-only', 'Kapı süzgeci'));
  const gateSel = document.createElement('select');
  gateSel.append(new Option('Tüm kapılar (ÖTR/KTR/AHR)', 'all'));
  for (const gm of GATE_META) {
    gateSel.append(new Option(gm.label, gm.id));
  }
  gateSel.value = state.docGateFilter || 'all';
  gateCtrl.append(gateSel);

  controls.append(searchWrap, gateCtrl);

  if (isCaptain) {
    const addBtn = el('button', 'primary-btn compact-btn');
    addBtn.type = 'button';
    addBtn.append(icon('plus', 'ui-icon'), el('span', '', 'Belge ekle'));
    addBtn.addEventListener('click', () => openDocumentModal(null));
    controls.append(addBtn);
  }

  headBar.append(titleWrap, controls);
  container.append(headBar);

  // İki Panelli Dosya Gezgini
  const explorerWrap = el('div', 'doc-explorer-wrap');
  const explorerCard = el('div', 'card doc-explorer');
  const treePane = el('aside', 'doc-tree-pane');
  treePane.setAttribute('aria-label', 'Drive klasör ağacı');
  const filesPane = el('section', 'doc-files-pane');
  filesPane.setAttribute('aria-label', 'Drive belge listesi');

  explorerCard.append(treePane, filesPane);
  explorerWrap.append(explorerCard);
  container.append(explorerWrap);

  function syncTreeOpenState() {
    const isOpen = Boolean(state.docTreeOpenMobile);
    explorerCard.dataset.treeOpen = String(isOpen);
    explorerCard.dataset.mobilePane = state.docsMobilePane || 'tree';
  }

  searchInput.addEventListener('input', () => {
    state.docSearch = searchInput.value;
    renderExplorer();
  });

  gateSel.addEventListener('change', () => {
    state.docGateFilter = gateSel.value;
    renderExplorer();
  });

  function clearFilters() {
    state.docSearch = '';
    searchInput.value = '';
    state.docGateFilter = 'all';
    gateSel.value = 'all';
    renderExplorer();
  }

  function selectFolder(folderKey, { clearSearch = true } = {}) {
    state.docSelectedFolder = folderKey;
    if (clearSearch && state.docSearch) {
      state.docSearch = '';
      searchInput.value = '';
    }
    state.docExpandedFolders.clear();
    if (!folderKey.startsWith('__')) {
      expandAncestors(state.docExpandedFolders, folderKey);
    }
    state.docTreeOpenMobile = false;
    state.docsMobilePane = 'content';
    syncTreeOpenState();
    renderExplorer();
  }

  function renderTreePane(result) {
    treePane.replaceChildren();
    const { scopedDocs, tree, isSearching } = result;
    const selected = state.docSelectedFolder || '__root__';
    const pinnedCount = scopedDocs.filter((d) => d.pinned).length;

    const virtualItems = [
      { id: '__pinned__', label: 'Öne Çıkanlar', iconName: 'star', count: pinnedCount },
      { id: '__all__', label: 'Tüm Belgeler', iconName: 'fileText', count: scopedDocs.length },
    ];

    for (const v of virtualItems) {
      const row = el('div', 'doc-tree-row');
      const spacer = el('span', 'doc-tree-spacer');
      const btn = el('button', 'doc-tree-btn');
      btn.type = 'button';
      if (!isSearching && selected === v.id) {
        btn.setAttribute('aria-current', 'true');
      }
      btn.append(
        icon(v.iconName, 'ui-icon'),
        el('span', 'doc-tree-label', v.label),
        el('span', 'doc-tree-count', String(v.count)),
      );
      btn.addEventListener('click', () => selectFolder(v.id));
      row.append(spacer, btn);
      treePane.append(row);
    }

    treePane.append(
      el('div', 'doc-tree-divider'),
      el('div', 'doc-tree-section-label', 'Klasör Ağacı'),
    );

    if (!tree.roots.length) {
      treePane.append(el('p', 'muted-copy', 'Eşleşen klasör yok'));
      return;
    }

    function appendNode(node, parentEl) {
      const hasChildren = node.children.length > 0;
      const isExpanded = isSearching || state.docExpandedFolders.has(node.path);

      const row = el('div', 'doc-tree-row');
      row.style.setProperty('--depth', String(node.depth));

      if (hasChildren) {
        const toggleBtn = el('button', 'doc-tree-toggle');
        toggleBtn.type = 'button';
        toggleBtn.setAttribute('aria-label', `${node.name} alt klasörlerini ${isExpanded ? 'daralt' : 'genişlet'}`);
        toggleBtn.setAttribute('aria-expanded', String(isExpanded));
        toggleBtn.append(icon(isExpanded ? 'chevron' : 'chevronRight', 'ui-icon'));
        toggleBtn.addEventListener('click', (e) => {
          e.stopPropagation();
          if (state.docExpandedFolders.has(node.path)) {
            state.docExpandedFolders.delete(node.path);
          } else {
            state.docExpandedFolders.add(node.path);
          }
          renderExplorer();
        });
        row.append(toggleBtn);
      } else {
        row.append(el('span', 'doc-tree-spacer'));
      }

      const btn = el('button', 'doc-tree-btn');
      btn.type = 'button';
      btn.title = node.name;
      if (!isSearching && selected === node.path) {
        btn.setAttribute('aria-current', 'true');
      }
      btn.append(
        icon(isExpanded && hasChildren ? 'folderOpen' : 'folder', 'ui-icon'),
        el('span', 'doc-tree-label', node.name),
        el('span', 'doc-tree-count', String(node.totalCount)),
      );
      btn.addEventListener('click', () => {
        if (hasChildren) {
          state.docExpandedFolders.add(node.path);
        }
        selectFolder(node.path);
      });
      row.append(btn);
      parentEl.append(row);

      if (hasChildren && isExpanded) {
        const childrenWrap = el('div', 'doc-tree-children');
        for (const child of node.children) {
          appendNode(child, childrenWrap);
        }
        parentEl.append(childrenWrap);
      }
    }

    for (const root of tree.roots) {
      appendNode(root, treePane);
    }
  }

  function renderFilesPane(result) {
    filesPane.replaceChildren();
    const { scopedDocs, isSearching, activeNode, subfolders, visibleDocs } = result;
    const selected = state.docSelectedFolder || '__root__';
    if (!isSearching && !selected.startsWith('__') && !activeNode) {
      state.docSelectedFolder = '__root__';
    }
    const effectiveSelected = state.docSelectedFolder || '__root__';

    // Üst Breadcrumb Çubuğu
    const bar = el('div', 'doc-explorer-bar');
    const barLeft = el('div', 'doc-explorer-bar-left');
    const backBtn = el('button', 'secondary-btn compact-btn docs-mobile-back');
    backBtn.type = 'button';
    backBtn.append(icon('arrowLeft', 'ui-icon'), el('span', '', 'Klasörler'));
    backBtn.addEventListener('click', () => {
      state.docsMobilePane = 'tree';
      syncTreeOpenState();
    });

    const breadcrumb = el('nav', 'doc-breadcrumb');
    breadcrumb.setAttribute('aria-label', 'Klasör konumu');

    if (isSearching) {
      breadcrumb.append(el('span', 'doc-breadcrumb-current', 'Arama / Süzgeç Sonuçları'));
      const clearBtn = el('button', 'ghost-btn compact-btn', 'Süzgeci temizle');
      clearBtn.type = 'button';
      clearBtn.addEventListener('click', clearFilters);
      breadcrumb.append(clearBtn);
    } else if (effectiveSelected === '__root__') {
      breadcrumb.append(el('span', 'doc-breadcrumb-current', 'Drive'));
    } else if (effectiveSelected === '__pinned__') {
      const rootBtn = el('button', 'doc-breadcrumb-btn', 'Drive');
      rootBtn.type = 'button';
      rootBtn.addEventListener('click', () => selectFolder('__root__'));
      breadcrumb.append(
        rootBtn,
        el('span', 'doc-breadcrumb-sep', '›'),
        el('span', 'doc-breadcrumb-current', 'Öne Çıkanlar'),
      );
    } else if (effectiveSelected === '__all__') {
      const rootBtn = el('button', 'doc-breadcrumb-btn', 'Drive');
      rootBtn.type = 'button';
      rootBtn.addEventListener('click', () => selectFolder('__root__'));
      breadcrumb.append(
        rootBtn,
        el('span', 'doc-breadcrumb-sep', '›'),
        el('span', 'doc-breadcrumb-current', 'Tüm Belgeler'),
      );
    } else if (activeNode) {
      const rootBtn = el('button', 'doc-breadcrumb-btn', 'Drive');
      rootBtn.type = 'button';
      rootBtn.addEventListener('click', () => selectFolder('__root__'));
      breadcrumb.append(rootBtn);

      const segs = parseFolderSegments(activeNode.path);
      let acc = '';
      segs.forEach((seg, idx) => {
        acc = idx === 0 ? seg : `${acc} / ${seg}`;
        breadcrumb.append(el('span', 'doc-breadcrumb-sep', '›'));
        if (idx === segs.length - 1) {
          breadcrumb.append(el('span', 'doc-breadcrumb-current', seg));
        } else {
          const target = acc;
          const segBtn = el('button', 'doc-breadcrumb-btn', seg);
          segBtn.type = 'button';
          segBtn.addEventListener('click', () => selectFolder(target));
          breadcrumb.append(segBtn);
        }
      });
    }

    barLeft.append(backBtn, breadcrumb);
    bar.append(barLeft, el('span', 'muted-copy', `${visibleDocs.length} belge`));
    filesPane.append(bar);

    // Gövde (Alt Klasörler + Kompakt Dosya Satırları)
    const body = el('div', 'doc-explorer-body');

    if (subfolders.length > 0) {
      const sfHead = el('div', 'doc-section-label-row');
      sfHead.append(
        el(
          'span',
          'detail-label',
          effectiveSelected === '__root__' ? 'Ana Klasörler' : 'Alt Klasörler',
        ),
      );
      body.append(sfHead);

      const sfGrid = el('div', 'doc-subfolders-grid');
      for (const sf of subfolders) {
        const tile = el('button', 'doc-folder-tile');
        tile.type = 'button';
        const iconWrap = el('span', 'doc-folder-tile-icon');
        iconWrap.append(icon(sf.children.length > 0 ? 'folderOpen' : 'folder', 'ui-icon'));
        const meta = el('span', 'doc-folder-tile-meta');
        const subInfo = sf.children.length > 0
          ? `${sf.totalCount} belge · ${sf.children.length} alt klasör`
          : `${sf.totalCount} belge`;
        meta.append(
          el('strong', '', sf.name),
          el('small', 'muted-copy', subInfo),
        );
        tile.append(iconWrap, meta);
        tile.addEventListener('click', () => {
          if (sf.children.length > 0) {
            state.docExpandedFolders.add(sf.path);
          }
          selectFolder(sf.path);
        });
        sfGrid.append(tile);
      }
      body.append(sfGrid);
    }

    if (visibleDocs.length > 0) {
      if (effectiveSelected === '__root__' && !isSearching) {
        const fileHead = el('div', 'doc-section-label-row');
        fileHead.append(el('span', 'detail-label', 'Öne Çıkan Ana Belgeler'));
        const allBtn = el('button', 'ghost-btn compact-btn', `Tümünü listele (${scopedDocs.length}) →`);
        allBtn.type = 'button';
        allBtn.addEventListener('click', () => selectFolder('__all__'));
        fileHead.append(allBtn);
        body.append(fileHead);
      } else if (activeNode && activeNode.directDocs.length === 0) {
        const fileHead = el('div', 'doc-section-label-row');
        fileHead.append(el('span', 'detail-label', `Bu klasördeki belgeler (${visibleDocs.length})`));
        body.append(fileHead);
      } else if (subfolders.length > 0) {
        const fileHead = el('div', 'doc-section-label-row');
        fileHead.append(el('span', 'detail-label', `Doğrudan Bu Klasörde (${visibleDocs.length})`));
        body.append(fileHead);
      }

      const showFolderContext = isSearching || !activeNode || activeNode.directDocs.length === 0;
      const list = el('div', 'doc-file-list');

      for (const doc of visibleDocs) {
        const badge = getFileTypeBadge(doc.mimeType, doc.driveUrl);
        const row = el('div', 'doc-file-row');
        if (activeDocUrl && activeDocUrl === doc.driveUrl) {
          row.dataset.active = 'true';
        }

        const typePill = el('span', 'doc-type-badge', badge.label);
        typePill.dataset.tone = badge.tone;

        const mainBtn = el('button', 'doc-file-main');
        mainBtn.type = 'button';
        mainBtn.addEventListener('click', () => onOpenDocument(doc));

        const titleRow = el('div', 'doc-file-title-row');
        titleRow.append(el('span', 'doc-file-name', doc.title));
        if (doc.pinned) {
          const starBadge = el('span', 'doc-pin-mark');
          starBadge.title = 'Öne çıkan ana belge';
          starBadge.append(icon('star', 'ui-icon'));
          titleRow.append(starBadge);
        }
        if (doc.subteamScope && doc.subteamScope !== 'Tüm Takım') {
          titleRow.append(el('span', 'meta-pill', doc.subteamScope));
        }
        for (const gt of doc.gateTags || []) {
          titleRow.append(el('span', 'meta-pill mono', GATE_LABEL_SHORT[gt] || gt.toUpperCase()));
        }
        mainBtn.append(titleRow);

        const subParts = [];
        if (showFolderContext && doc.folderPath) {
          subParts.push(doc.folderPath);
        }
        if (doc.description) {
          subParts.push(doc.description);
        }
        if (subParts.length > 0) {
          mainBtn.append(el('div', 'doc-file-sub', subParts.join(' · ')));
        }

        const actions = el('div', 'doc-file-actions');
        if (doc.fileSizeBytes > 0) {
          actions.append(el('span', 'doc-file-size mono', formatBytes(doc.fileSizeBytes)));
        }

        const fsBtn = el('button', 'ghost-btn icon-only-btn');
        fsBtn.type = 'button';
        fsBtn.setAttribute('aria-label', `${doc.title} tam ekran aç`);
        fsBtn.title = 'Tam ekran aç';
        fsBtn.append(icon('maximize', 'ui-icon'));
        fsBtn.addEventListener('click', () => onOpenDocument(doc, { fullscreen: true }));
        actions.append(fsBtn);

        if (isCaptain && !doc.readOnlyVirtual) {
          const editBtn = el('button', 'ghost-btn icon-only-btn');
          editBtn.type = 'button';
          editBtn.setAttribute('aria-label', `${doc.title} düzenle`);
          editBtn.title = 'Düzenle';
          editBtn.append(icon('edit', 'ui-icon'));
          editBtn.addEventListener('click', () => openDocumentModal(doc));

          const delBtn = el('button', 'ghost-btn icon-only-btn');
          delBtn.type = 'button';
          delBtn.setAttribute('aria-label', `${doc.title} sil`);
          delBtn.title = 'Sil';
          delBtn.append(icon('trash', 'ui-icon'));
          delBtn.addEventListener('click', async () => {
            if (delBtn.dataset.confirm !== 'true') {
              delBtn.dataset.confirm = 'true';
              delBtn.classList.remove('icon-only-btn');
              delBtn.classList.add('compact-btn');
              delBtn.textContent = 'Sil?';
              return;
            }
            delBtn.disabled = true;
            try {
              await state.backend.deleteDriveDocument(doc.id);
              state.driveDocuments = state.driveDocuments.filter((x) => x.id !== doc.id);
              onShowToast('Drive belgesi listeden kaldırıldı.', 'info');
              renderDocumentsView({
                container,
                state,
                activeDocUrl,
                onOpenDocument,
                openModal,
                closeModal,
                onShowToast,
                onShowBanner,
              });
            } catch (err) {
              onShowBanner(err.message, 'error');
              delBtn.disabled = false;
            }
          });
          actions.append(editBtn, delBtn);
        }

        row.append(typePill, mainBtn, actions);
        list.append(row);
      }
      body.append(list);
    }

    if (subfolders.length === 0 && visibleDocs.length === 0) {
      const emptyBox = el('div', 'empty-state');
      const emptyText = isSearching
        ? 'Arama veya kapı süzgecine uyan Drive belgesi bulunamadı.'
        : allDocs.length === 0
          ? 'Henüz Drive belgesi kaydı yok.'
          : 'Bu klasörde henüz belge bulunmuyor.';
      emptyBox.append(el('p', '', emptyText));
      if (isSearching) {
        const resetBtn = el('button', 'secondary-btn compact-btn', 'Süzgeci sıfırla');
        resetBtn.type = 'button';
        resetBtn.addEventListener('click', clearFilters);
        emptyBox.append(resetBtn);
      } else if (isCaptain && activeNode) {
        const addHereBtn = el('button', 'primary-btn compact-btn', '+ Bu klasöre belge ekle');
        addHereBtn.type = 'button';
        addHereBtn.addEventListener('click', () => openDocumentModal(null));
        emptyBox.append(addHereBtn);
      }
      body.append(emptyBox);
    }

    filesPane.append(body);
  }

  function renderExplorer() {
    if (!state.docSelectedFolder || state.docSelectedFolder === '__root__') {
      state.docSelectedFolder = DRIVE_ROOT_FOLDERS[0] || '__all__';
      expandAncestors(state.docExpandedFolders, state.docSelectedFolder);
    }
    const result = filterDocumentsBySelection(allDocs, {
      selectedFolder: state.docSelectedFolder,
      gateFilter: state.docGateFilter || 'all',
      query: state.docSearch || '',
      baseFolders: DRIVE_ROOT_FOLDERS,
    });
    syncTreeOpenState();
    renderTreePane(result);
    renderFilesPane(result);
  }

  renderExplorer();

  function openDocumentModal(existing) {
    openModal(existing ? 'Drive Belgesini Düzenle' : 'Yeni Drive Belgesi Ekle', (body) => {
      const form = el('form', 'form-grid');

      const urlLbl = el('label', 'span-full', 'Google Drive / Belge Bağlantısı');
      const urlInp = document.createElement('input');
      urlInp.type = 'text';
      urlInp.required = true;
      urlInp.placeholder = 'https://drive.google.com/... veya https://...';
      urlInp.value = existing?.driveUrl || '';
      urlLbl.append(urlInp);

      const titleLbl = el('label', 'span-full', 'Belge Başlığı');
      const titleInp = document.createElement('input');
      titleInp.required = true;
      titleInp.maxLength = 200;
      titleInp.placeholder = 'Örn. TEKNOFEST-2026 Roket Yarışması Şartnamesi';
      titleInp.value = existing?.title || '';
      titleLbl.append(titleInp);

      const catLbl = el('label', '', 'Kategori');
      const catSel = document.createElement('select');
      for (const c of DOC_CATEGORIES.filter((x) => x.id !== 'all')) {
        catSel.append(new Option(c.label, c.id));
      }
      catSel.value = existing?.category || 'spec';
      catLbl.append(catSel);

      const scopeLbl = el('label', '', 'İlgili Alt Ekip');
      const scopeSel = document.createElement('select');
      const scopeList = ['Tüm Takım', ...SUBTEAM_OPTIONS];
      for (const st of scopeList) {
        scopeSel.append(new Option(st, st));
      }
      if (existing?.subteamScope && !scopeList.includes(existing.subteamScope)) {
        scopeSel.append(new Option(existing.subteamScope, existing.subteamScope));
      }
      scopeSel.value = existing?.subteamScope || 'Tüm Takım';
      scopeLbl.append(scopeSel);

      const folderLbl = el('label', '', 'Drive Klasör Yolu');
      const folderInp = document.createElement('input');
      folderInp.value = existing?.folderPath
        || (state.docSelectedFolder && !state.docSelectedFolder.startsWith('__')
          ? state.docSelectedFolder
          : '02 - Şartnameler ve Raporlar / Şartname');
      folderInp.setAttribute('list', 'drive-folder-suggestions');
      const dataList = document.createElement('datalist');
      dataList.id = 'drive-folder-suggestions';
      for (const fp of [...new Set([...DRIVE_ROOT_FOLDERS, ...docs.map((d) => d.folderPath).filter(Boolean)])]) {
        const opt = document.createElement('option');
        opt.value = fp;
        dataList.append(opt);
      }
      folderLbl.append(folderInp, dataList);

      const mimeLbl = el('label', '', 'Dosya Türü');
      const mimeSel = document.createElement('select');
      const mimeChoices = [
        ['PDF Belgesi', 'application/pdf'],
        ['Word / DOCX Belgesi', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'],
        ['Google E-Tablo', 'application/vnd.google-apps.spreadsheet'],
        ['Google Doküman', 'application/vnd.google-apps.document'],
        ['Google Sunum', 'application/vnd.google-apps.presentation'],
        ['Görsel (PNG/JPG/SVG)', 'image/png'],
        ['Google Drive Klasörü', 'application/vnd.google-apps.folder'],
        ['Arşiv (.zip)', 'application/x-zip-compressed'],
        ['Video (.mp4)', 'video/mp4'],
      ];
      for (const [label, val] of mimeChoices) mimeSel.append(new Option(label, val));
      mimeSel.value = existing?.mimeType || 'application/pdf';
      mimeLbl.append(mimeSel);

      urlInp.addEventListener('input', () => {
        if (existing) return;
        const info = extractDriveResourceInfo(urlInp.value);
        if (info.guessedMimeType) mimeSel.value = info.guessedMimeType;
      });

      const descLbl = el('label', 'span-full', 'Açıklama');
      const descArea = document.createElement('textarea');
      descArea.rows = 2;
      descArea.value = existing?.description || '';
      descLbl.append(descArea);

      const gateWrap = el('div', 'span-full');
      gateWrap.append(el('span', 'detail-label', 'Görüneceği Yarışma Kapıları'));
      const gateRow = el('div', 'preset-row');
      const gateChecks = new Map();
      const existingTags = new Set(existing?.gateTags || []);
      for (const gm of GATE_META) {
        const chip = el('label', 'check-chip');
        const cb = document.createElement('input');
        cb.type = 'checkbox';
        cb.checked = existingTags.has(gm.id);
        gateChecks.set(gm.id, cb);
        chip.append(cb, el('span', '', gm.shortLabel));
        gateRow.append(chip);
      }
      gateWrap.append(gateRow);

      const pinLbl = el('label', 'checkbox-label span-full');
      const pinCheck = document.createElement('input');
      pinCheck.type = 'checkbox';
      pinCheck.checked = Boolean(existing?.pinned);
      pinLbl.append(pinCheck, el('span', '', 'Ana Belgeler / Öne Çıkanlar alanında göster'));

      const footer = el('div', 'modal-footer span-full');
      const cancelBtn = el('button', 'ghost-btn', 'Vazgeç');
      cancelBtn.type = 'button';
      cancelBtn.addEventListener('click', closeModal);
      const saveBtn = el('button', 'primary-btn', 'Kaydet');
      saveBtn.type = 'submit';
      footer.append(cancelBtn, saveBtn);

      form.append(urlLbl, titleLbl, catLbl, scopeLbl, folderLbl, mimeLbl, descLbl, gateWrap, pinLbl, footer);
      form.addEventListener('submit', async (e) => {
        e.preventDefault();
        saveBtn.disabled = true;
        try {
          const parsed = extractDriveResourceInfo(urlInp.value);
          const gateTags = [...gateChecks.entries()].filter(([, cb]) => cb.checked).map(([id]) => id);
          const saved = await state.backend.saveDriveDocument({
            id: existing?.id,
            title: titleInp.value.trim(),
            description: descArea.value.trim(),
            folderPath: folderInp.value.trim() || 'Genel',
            category: catSel.value,
            driveFileId: parsed.driveFileId || existing?.driveFileId || '',
            driveUrl: parsed.canonicalUrl || urlInp.value.trim(),
            mimeType: mimeSel.value,
            fileSizeBytes: existing?.fileSizeBytes || 0,
            gateTags,
            subteamScope: scopeSel.value,
            pinned: pinCheck.checked,
            sortOrder: existing?.sortOrder ?? 100,
          });
          const idx = state.driveDocuments.findIndex((x) => x.id === saved.id);
          if (idx >= 0) state.driveDocuments[idx] = saved;
          else state.driveDocuments.unshift(saved);
          expandAncestors(state.docExpandedFolders, saved.folderPath);
          closeModal();
          onShowToast('Drive belgesi kaydedildi.', 'success');
          renderDocumentsView({
            container,
            state,
            activeDocUrl,
            onOpenDocument,
            openModal,
            closeModal,
            onShowToast,
            onShowBanner,
          });
        } catch (err) {
          onShowBanner(err.message, 'error');
        } finally {
          saveBtn.disabled = false;
        }
      });
      body.append(form);
    });
  }
}
