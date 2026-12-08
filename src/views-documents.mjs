// CORE Roket 2027 · Drive Belgeleri Merkezi Deposu Görünümü

import { icon } from './icons.mjs';
import {
  DOC_CATEGORIES,
  DOC_CATEGORY_LABELS,
  GATE_META,
  SUBTEAM_OPTIONS,
  extractDriveResourceInfo,
  formatBytes,
  getFileTypeBadge,
} from './ui-helpers.mjs';

function el(tag, className = '', text = '') {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== '') node.textContent = text;
  return node;
}

const GATE_LABEL_SHORT = Object.fromEntries(GATE_META.map((g) => [g.id, g.shortLabel]));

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
  const catFilter = state.docCategory || 'all';
  const gateFilter = state.docGateFilter || 'all';
  const query = (state.docSearch || '').trim().toLowerCase();

  // Başlık
  const header = el('div', 'section-header');
  const left = el('div');
  left.append(
    el('h1', '', 'Drive Belgeleri'),
    el(
      'p',
      'section-caption',
      'Şartnameler, EK dokümanları, rapor şablonları, geçmiş takım raporları ve ekip kaynakları — sağ zarfta veya tam ekranda açılır',
    ),
  );
  header.append(left);

  if (isCaptain) {
    const addBtn = el('button', 'primary-btn');
    addBtn.type = 'button';
    addBtn.append(icon('plus', 'ui-icon'), el('span', '', 'Belge ekle'));
    addBtn.addEventListener('click', () => openDocumentModal(null));
    header.append(addBtn);
  }
  container.append(header);

  // Arama + Kapı Süzgeci
  const filterRow = el('div', 'docs-toolbar');
  const searchWrap = el('div', 'search-field');
  const searchIcon = el('span', 'search-icon-slot');
  searchIcon.setAttribute('aria-hidden', 'true');
  searchIcon.append(icon('search', 'ui-icon'));
  const searchInput = document.createElement('input');
  searchInput.type = 'search';
  searchInput.placeholder = 'Belge adı, klasör, EK numarası veya alt ekip ara…';
  searchInput.setAttribute('aria-label', 'Drive belgelerinde ara');
  searchInput.value = state.docSearch || '';
  searchInput.addEventListener('input', () => {
    state.docSearch = searchInput.value;
    renderGridOnly();
  });
  searchWrap.append(searchIcon, searchInput);

  const gateCtrl = el('label', 'filter-control');
  gateCtrl.append(el('span', 'sr-only', 'Kapı süzgeci'));
  const gateSel = document.createElement('select');
  gateSel.append(new Option('Tüm kapılar (ÖTR/KTR/AHR)', 'all'));
  for (const gm of GATE_META) {
    gateSel.append(new Option(gm.label, gm.id));
  }
  gateSel.value = gateFilter;
  gateSel.addEventListener('change', () => {
    state.docGateFilter = gateSel.value;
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
  });
  gateCtrl.append(gateSel);

  filterRow.append(searchWrap, gateCtrl);
  container.append(filterRow);

  // Kategori Şeridi
  const catBar = el('div', 'filter-pills');
  catBar.setAttribute('role', 'toolbar');
  catBar.setAttribute('aria-label', 'Belge kategorileri');
  for (const c of DOC_CATEGORIES) {
    const count = c.id === 'all' ? docs.length : docs.filter((d) => d.category === c.id).length;
    if (c.id !== 'all' && count === 0) continue;
    const pill = el('button', 'filter-pill', `${c.label} (${count})`);
    pill.type = 'button';
    pill.setAttribute('aria-pressed', String(catFilter === c.id));
    pill.addEventListener('click', () => {
      state.docCategory = c.id;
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
    });
    catBar.append(pill);
  }
  container.append(catBar);

  // Öne Çıkan Ana Belgeler (Süzgeç yoksa)
  const pinnedDocs = docs.filter((d) => d.pinned);
  if (catFilter === 'all' && gateFilter === 'all' && !query && pinnedDocs.length > 0) {
    const featuredSection = el('section', 'docs-featured-strip');
    for (const doc of pinnedDocs.slice(0, 4)) {
      const badge = getFileTypeBadge(doc.mimeType, doc.driveUrl);
      const tile = el('button', 'card docs-featured-card');
      tile.type = 'button';
      if (activeDocUrl && activeDocUrl === doc.driveUrl) {
        tile.dataset.active = 'true';
      }
      const top = el('div', 'shared-card-top');
      const tb = el('span', 'doc-type-badge', badge.label);
      tb.dataset.tone = badge.tone;
      top.append(tb, el('span', 'category-tag', DOC_CATEGORY_LABELS[doc.category] || 'Ana Belge'));
      tile.append(
        top,
        el('strong', '', doc.title),
        el('small', 'muted-copy', doc.folderPath || 'Drive'),
      );
      tile.addEventListener('click', () => onOpenDocument(doc));
      featuredSection.append(tile);
    }
    container.append(featuredSection);
  }

  const listRoot = el('div', 'docs-folder-stack');
  container.append(listRoot);

  function renderGridOnly() {
    listRoot.replaceChildren();
    const q = (state.docSearch || '').trim().toLowerCase();
    const filtered = docs.filter((d) => {
      if (catFilter !== 'all' && d.category !== catFilter) return false;
      if (gateFilter !== 'all' && !(d.gateTags || []).includes(gateFilter)) return false;
      if (!q) return true;
      const hay = [
        d.title,
        d.description,
        d.folderPath,
        d.subteamScope,
        DOC_CATEGORY_LABELS[d.category] || '',
        ...(d.gateTags || []),
      ]
        .join(' ')
        .toLowerCase();
      return hay.includes(q);
    });

    if (!filtered.length) {
      listRoot.append(el('div', 'card empty-state', 'Bu süzgece uyan Drive belgesi bulunamadı.'));
      return;
    }

    // Klasör yoluna göre grupla
    const groups = new Map();
    for (const d of filtered) {
      const folder = d.folderPath || 'Genel';
      if (!groups.has(folder)) groups.set(folder, []);
      groups.get(folder).push(d);
    }

    for (const [folderName, folderDocs] of groups.entries()) {
      const groupEl = el('section', 'docs-folder-group');
      const groupHead = el('div', 'docs-folder-heading');
      groupHead.append(
        icon('folder', 'ui-icon'),
        el('span', '', folderName),
        el('span', 'nav-count', String(folderDocs.length)),
      );
      groupEl.append(groupHead);

      const grid = el('div', 'docs-grid');
      for (const doc of folderDocs) {
        const badge = getFileTypeBadge(doc.mimeType, doc.driveUrl);
        const card = el('article', 'card doc-card');
        if (activeDocUrl && activeDocUrl === doc.driveUrl) {
          card.dataset.active = 'true';
        }

        const top = el('div', 'shared-card-top');
        const leftBadges = el('div', 'row-actions');
        const typePill = el('span', 'doc-type-badge', badge.label);
        typePill.dataset.tone = badge.tone;
        leftBadges.append(typePill);
        if (doc.subteamScope && doc.subteamScope !== 'Tüm Takım') {
          leftBadges.append(el('span', 'meta-pill', doc.subteamScope));
        }
        top.append(
          leftBadges,
          el('span', 'muted-copy', doc.fileSizeBytes > 0 ? formatBytes(doc.fileSizeBytes) : (DOC_CATEGORY_LABELS[doc.category] || '')),
        );

        const titleBtn = el('button', 'doc-card-title', doc.title);
        titleBtn.type = 'button';
        titleBtn.addEventListener('click', () => onOpenDocument(doc));

        card.append(top, titleBtn);

        if (doc.description) {
          card.append(el('p', 'doc-card-desc', doc.description));
        }

        const foot = el('div', 'doc-card-foot');
        const tagsRow = el('div', 'row-actions');
        for (const gt of doc.gateTags || []) {
          const gPill = el('span', 'meta-pill mono', GATE_LABEL_SHORT[gt] || gt.toUpperCase());
          tagsRow.append(gPill);
        }

        const actions = el('div', 'row-actions');
        const openBtn = el('button', 'secondary-btn compact-btn');
        openBtn.type = 'button';
        openBtn.append(icon('panelRight', 'ui-icon'), el('span', '', 'İncele'));
        openBtn.addEventListener('click', () => onOpenDocument(doc));

        const fsBtn = el('button', 'ghost-btn icon-only-btn');
        fsBtn.type = 'button';
        fsBtn.setAttribute('aria-label', `${doc.title} tam ekran aç`);
        fsBtn.title = 'Tam ekran aç';
        fsBtn.append(icon('maximize', 'ui-icon'));
        fsBtn.addEventListener('click', () => onOpenDocument(doc, { fullscreen: true }));

        actions.append(openBtn, fsBtn);

        if (isCaptain) {
          const editBtn = el('button', 'ghost-btn compact-btn', 'Düzenle');
          editBtn.type = 'button';
          editBtn.addEventListener('click', () => openDocumentModal(doc));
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

        foot.append(tagsRow, actions);
        card.append(foot);
        grid.append(card);
      }
      groupEl.append(grid);
      listRoot.append(groupEl);
    }
  }

  renderGridOnly();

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
      folderInp.value = existing?.folderPath || '02 - Şartnameler ve Raporlar / Şartname';
      folderInp.setAttribute('list', 'drive-folder-suggestions');
      const dataList = document.createElement('datalist');
      dataList.id = 'drive-folder-suggestions';
      for (const fp of [...new Set(docs.map((d) => d.folderPath).filter(Boolean))]) {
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
      pinLbl.append(pinCheck, el('span', '', 'Ana Belgeler şeridinde öne çıkar'));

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
