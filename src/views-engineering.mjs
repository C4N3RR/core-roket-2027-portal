// CORE Roket 2027 · TEKNOFEST Yarışma Kapıları (ÖTR/KTR/AHR/Saha) ve Mühendislik Merkezi (BOM/Test/Risk/Oryantasyon)

import { icon } from './icons.mjs';
import {
  DOC_CATEGORY_LABELS,
  GATE_META,
  GATE_STATUS_META,
  ONBOARDING_STEPS,
  PROCUREMENT_STATUS_META,
  RISK_STATUS_META,
  SUBTEAM_OPTIONS,
  TEST_RESULT_META,
  buildBomCsv,
  computeRiskLevel,
  formatBytes,
  formatShortDate,
  getFileTypeBadge,
} from './ui-helpers.mjs';

function el(tag, className = '', text = '') {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== '') node.textContent = text;
  return node;
}

function populateSubteamSelect(selectEl, currentValue, fallbackValue) {
  for (const opt of SUBTEAM_OPTIONS) selectEl.append(new Option(opt, opt));
  const target = currentValue || fallbackValue;
  if (target && !SUBTEAM_OPTIONS.includes(target)) {
    selectEl.append(new Option(target, target));
  }
  selectEl.value = target;
}

/* ------------------ YARIŞMA KAPILARI (ÖTR · KTR · AHR · SAHA) ------------------ */
export function renderGatesView({
  container,
  state,
  activeDocUrl = '',
  onOpenDocument,
  onSwitchTab,
  openModal,
  closeModal,
  onShowToast,
  onShowBanner,
}) {
  container.replaceChildren();
  const isCaptain = state.context?.member?.role === 'captain';
  const activeGate = state.activeGateCode || 'otr';
  const subteamFilter = state.gateSubteamFilter || 'all';
  const gateDocsTab = state.gateDocsTab || 'all';
  const allItems = state.gateChecklists || [];
  const activeGateMeta = GATE_META.find((g) => g.id === activeGate) || GATE_META[0];

  const header = el('div', 'section-header');
  const left = el('div');
  left.append(
    el('h1', '', 'Yarışma Kapıları'),
    el('p', 'section-caption', 'TEKNOFEST ÖTR, KTR, AHR ve Saha Emniyet aşama hazırlık takip listesi'),
  );
  header.append(left);
  if (isCaptain) {
    const addBtn = el('button', 'primary-btn');
    addBtn.type = 'button';
    addBtn.append(icon('plus', 'ui-icon'), el('span', '', 'Madde ekle'));
    addBtn.addEventListener('click', () => openGateModal(null));
    header.append(addBtn);
  }
  container.append(header);

  // Üstte 4 Aşama Hazırlık Özeti Kartları
  const kpiGrid = el('div', 'kpi-grid');
  for (const g of GATE_META) {
    const items = allItems.filter((i) => i.gateCode === g.id);
    const doneCount = items.filter((i) => i.status === 'verified').length;
    const pct = items.length ? Math.round((doneCount / items.length) * 100) : 0;
    const card = el('button', 'card kpi-card');
    card.type = 'button';
    card.dataset.gate = g.id;
    if (activeGate === g.id) card.dataset.selected = 'true';
    const top = el('div', 'kpi-top');
    const iconBox = el('span', 'kpi-icon-box');
    iconBox.append(icon('shield', 'ui-icon'));
    top.append(el('span', '', g.label), iconBox);
    const track = el('div', 'progress-track');
    const fill = el('div', 'progress-fill');
    fill.style.width = `${pct}%`;
    track.append(fill);
    card.append(top, el('div', 'kpi-value', `%${pct}`), track, el('div', 'kpi-foot', `${doneCount} / ${items.length} madde doğrulandı`));
    card.addEventListener('click', () => {
      state.activeGateCode = g.id;
      renderGatesView({ container, state, activeDocUrl, onOpenDocument, onSwitchTab, openModal, closeModal, onShowToast, onShowBanner });
    });
    kpiGrid.append(card);
  }
  container.append(kpiGrid);

  // Bu Kapı İçin Drive Referans Belgeleri (Şartname, Ekler, Şablonlar ve Geçmiş Raporlar)
  const gateDocs = (state.driveDocuments || []).filter((doc) => (doc.gateTags || []).includes(activeGate));
  if (gateDocs.length > 0) {
    const docsPanel = el('section', 'card panel-card gate-docs-panel');
    const dpHead = el('div', 'panel-header');
    const dpTitleWrap = el('div', 'gate-docs-title-wrap');
    dpTitleWrap.append(
      icon('folderOpen', 'ui-icon'),
      el('h2', '', `${activeGateMeta.shortLabel} İçin Drive Belgeleri (${gateDocs.length})`),
    );
    const allDocsBtn = el('button', 'ghost-btn compact-btn', 'Tüm Drive Belgeleri →');
    allDocsBtn.type = 'button';
    if (onSwitchTab) {
      allDocsBtn.addEventListener('click', () => onSwitchTab('documents'));
    }
    dpHead.append(dpTitleWrap, allDocsBtn);
    docsPanel.append(dpHead);

    const docGroups = [
      { id: 'all', label: `Tümü (${gateDocs.length})`, match: () => true },
      {
        id: 'rules',
        label: 'Şartname & Ekler',
        match: (d) => d.category === 'spec' || d.category === 'annex',
      },
      {
        id: 'template',
        label: 'Şablonlar',
        match: (d) => d.category === 'template',
      },
      {
        id: 'past_report',
        label: 'Geçmiş Raporlar',
        match: (d) => d.category === 'past_report',
      },
      {
        id: 'training',
        label: 'Eğitim & Kaynak',
        match: (d) => d.category === 'training' || d.category === 'general',
      },
    ];

    const docTabBar = el('div', 'filter-pills');
    for (const grp of docGroups) {
      const cnt = gateDocs.filter(grp.match).length;
      if (grp.id !== 'all' && cnt === 0) continue;
      const pill = el('button', 'filter-pill', grp.id === 'all' ? grp.label : `${grp.label} (${cnt})`);
      pill.type = 'button';
      pill.setAttribute('aria-pressed', String(gateDocsTab === grp.id));
      pill.addEventListener('click', () => {
        state.gateDocsTab = grp.id;
        renderGatesView({ container, state, activeDocUrl, onOpenDocument, onSwitchTab, openModal, closeModal, onShowToast, onShowBanner });
      });
      docTabBar.append(pill);
    }
    docsPanel.append(docTabBar);

    const activeGroup = docGroups.find((g) => g.id === gateDocsTab) || docGroups[0];
    const shownDocs = gateDocs.filter(activeGroup.match);

    const docStrip = el('div', 'gate-docs-grid');
    for (const doc of shownDocs) {
      const badge = getFileTypeBadge(doc.mimeType, doc.driveUrl);
      const itemBtn = el('div', 'gate-doc-card');
      if (activeDocUrl && activeDocUrl === doc.driveUrl) {
        itemBtn.dataset.active = 'true';
      }

      const mainClick = el('button', 'gate-doc-main');
      mainClick.type = 'button';
      const topRow = el('div', 'shared-card-top');
      const tb = el('span', 'doc-type-badge', badge.label);
      tb.dataset.tone = badge.tone;
      topRow.append(
        tb,
        el('span', 'muted-copy', doc.fileSizeBytes > 0 ? formatBytes(doc.fileSizeBytes) : (DOC_CATEGORY_LABELS[doc.category] || '')),
      );
      mainClick.append(
        topRow,
        el('strong', '', doc.title),
        el('small', 'muted-copy', `${doc.subteamScope || 'Tüm Takım'} · ${doc.folderPath || 'Drive'}`),
      );
      mainClick.addEventListener('click', () => {
        onOpenDocument?.({
          ...doc,
          subtitle: `${activeGateMeta.shortLabel} · ${DOC_CATEGORY_LABELS[doc.category] || 'Drive'}`,
        });
      });

      const fsBtn = el('button', 'ghost-btn icon-only-btn gate-doc-fs');
      fsBtn.type = 'button';
      fsBtn.setAttribute('aria-label', `${doc.title} tam ekran aç`);
      fsBtn.title = 'Tam ekran aç';
      fsBtn.append(icon('maximize', 'ui-icon'));
      fsBtn.addEventListener('click', () => {
        onOpenDocument?.(
          {
            ...doc,
            subtitle: `${activeGateMeta.shortLabel} · ${DOC_CATEGORY_LABELS[doc.category] || 'Drive'}`,
          },
          { fullscreen: true },
        );
      });

      itemBtn.append(mainClick, fsBtn);
      docStrip.append(itemBtn);
    }
    docsPanel.append(docStrip);
    container.append(docsPanel);
  }

  // Alt Ekip Filtresi
  const subBar = el('div', 'filter-pills');
  for (const st of ['all', ...SUBTEAM_OPTIONS]) {
    const label = st === 'all' ? 'Tüm alt ekipler' : st;
    const pill = el('button', 'filter-pill', label);
    pill.type = 'button';
    pill.setAttribute('aria-pressed', String(subteamFilter === st));
    pill.addEventListener('click', () => {
      state.gateSubteamFilter = st;
      renderGatesView({ container, state, activeDocUrl, onOpenDocument, onSwitchTab, openModal, closeModal, onShowToast, onShowBanner });
    });
    subBar.append(pill);
  }
  container.append(subBar);

  const visible = allItems.filter((i) => i.gateCode === activeGate && (subteamFilter === 'all' || i.subteam === subteamFilter));
  const stack = el('div', 'task-stack');
  if (!visible.length) {
    stack.append(el('div', 'card empty-state', 'Bu aşama ve alt ekip için kontrol maddesi bulunmuyor.'));
  } else {
    for (const item of visible) {
      const card = el('article', 'card task-card');
      const stMeta = GATE_STATUS_META[item.status] || GATE_STATUS_META.not_started;
      card.dataset.tone = stMeta.tone;
      const row = el('div', 'task-row');
      const main = el('div', 'task-row-main');

      const titleLine = el('div', 'task-title-line');
      titleLine.append(el('strong', '', item.title), el('span', 'meta-pill', item.subteam || 'Genel'));
      const meta = el('div', 'task-meta-inline');
      const stPill = el('span', 'status-pill', stMeta.label);
      stPill.dataset.tone = stMeta.tone;
      meta.append(stPill);
      if (item.notes) meta.append(el('span', '', `· ${item.notes}`));
      if (item.evidenceUrl) {
        if (onOpenDocument) {
          const evBtn = el('button', 'table-link link-as-btn', 'Kanıtı incele →');
          evBtn.type = 'button';
          evBtn.addEventListener('click', () => {
            onOpenDocument({
              title: `${item.title} (Kanıt)`,
              url: item.evidenceUrl,
              subtitle: `${activeGateMeta.shortLabel} · ${item.subteam || 'Genel'}`,
            });
          });
          meta.append(evBtn);
        } else {
          const link = el('a', 'table-link', 'Kanıtı aç →');
          link.href = item.evidenceUrl;
          link.target = '_blank';
          link.rel = 'noopener noreferrer';
          meta.append(link);
        }
      }
      main.append(titleLine, meta);

      const actions = el('div', 'row-actions');
      const statusSel = document.createElement('select');
      statusSel.setAttribute('aria-label', `${item.title} durumu`);
      statusSel.style.width = 'auto';
      statusSel.append(
        new Option('Başlanmadı', 'not_started'),
        new Option('Sürüyor', 'in_progress'),
        new Option('Doğrulandı', 'verified'),
      );
      statusSel.value = item.status;
      statusSel.addEventListener('change', async () => {
        statusSel.disabled = true;
        try {
          const updated = await state.backend.saveGateItem({ ...item, status: statusSel.value });
          const idx = state.gateChecklists.findIndex((g) => g.id === updated.id);
          if (idx >= 0) state.gateChecklists[idx] = updated;
          onShowToast('Kapı maddesi güncellendi.', 'success');
          renderGatesView({ container, state, activeDocUrl, onOpenDocument, onSwitchTab, openModal, closeModal, onShowToast, onShowBanner });
        } catch (err) {
          onShowBanner(err.message, 'error');
          statusSel.disabled = false;
        }
      });
      actions.append(statusSel);

      const editBtn = el('button', 'ghost-btn compact-btn', 'Düzenle');
      editBtn.type = 'button';
      editBtn.addEventListener('click', () => openGateModal(item));
      actions.append(editBtn);

      if (isCaptain) {
        const delBtn = el('button', 'ghost-btn compact-btn', 'Sil');
        delBtn.type = 'button';
        delBtn.addEventListener('click', async () => {
          await state.backend.deleteGateItem(item.id);
          state.gateChecklists = state.gateChecklists.filter((g) => g.id !== item.id);
          onShowToast('Kapı maddesi silindi.', 'info');
          renderGatesView({ container, state, activeDocUrl, onOpenDocument, onSwitchTab, openModal, closeModal, onShowToast, onShowBanner });
        });
        actions.append(delBtn);
      }

      row.append(main, actions);
      card.append(row);
      stack.append(card);
    }
  }
  container.append(stack);

  function openGateModal(existing) {
    openModal(existing ? 'Kapı Maddesini Düzenle' : 'Yeni Yarışma Kapısı Maddesi', (body) => {
      const form = el('form', 'form-grid');
      const gLbl = el('label', '', 'Aşama Kapısı');
      const gSel = document.createElement('select');
      for (const gm of GATE_META) gSel.append(new Option(gm.label, gm.id));
      gSel.value = existing?.gateCode || activeGate;
      gSel.disabled = Boolean(existing && !isCaptain);
      gLbl.append(gSel);

      const sLbl = el('label', '', 'Sorumlu Alt Ekip');
      const sSel = document.createElement('select');
      populateSubteamSelect(sSel, existing?.subteam, 'Genel');
      sSel.disabled = Boolean(existing && !isCaptain);
      sLbl.append(sSel);

      const tLbl = el('label', 'span-full', 'Kontrol Maddesi');
      const tInp = document.createElement('input');
      tInp.required = true;
      tInp.value = existing?.title || '';
      tInp.disabled = Boolean(existing && !isCaptain);
      tLbl.append(tInp);

      const stLbl = el('label', '', 'Durum');
      const stSel = document.createElement('select');
      stSel.append(new Option('Başlanmadı', 'not_started'), new Option('Sürüyor', 'in_progress'), new Option('Doğrulandı', 'verified'));
      stSel.value = existing?.status || 'not_started';
      stLbl.append(stSel);

      const urlLbl = el('label', '', 'Kanıt Drive / Belge Linki');
      const urlInp = document.createElement('input');
      urlInp.type = 'url';
      urlInp.placeholder = 'https://...';
      urlInp.value = existing?.evidenceUrl || '';
      urlLbl.append(urlInp);

      const nLbl = el('label', 'span-full', 'Notlar');
      const nArea = document.createElement('textarea');
      nArea.rows = 2;
      nArea.value = existing?.notes || '';
      nLbl.append(nArea);

      const footer = el('div', 'modal-footer span-full');
      const cancelBtn = el('button', 'ghost-btn', 'Vazgeç');
      cancelBtn.type = 'button';
      cancelBtn.addEventListener('click', closeModal);
      const saveBtn = el('button', 'primary-btn', 'Kaydet');
      saveBtn.type = 'submit';
      footer.append(cancelBtn, saveBtn);

      form.append(gLbl, sLbl, tLbl, stLbl, urlLbl, nLbl, footer);
      form.addEventListener('submit', async (e) => {
        e.preventDefault();
        saveBtn.disabled = true;
        try {
          const saved = await state.backend.saveGateItem({
            id: existing?.id,
            gateCode: gSel.value,
            subteam: sSel.value,
            title: tInp.value,
            status: stSel.value,
            evidenceUrl: urlInp.value,
            notes: nArea.value,
          });
          const idx = state.gateChecklists.findIndex((g) => g.id === saved.id);
          if (idx >= 0) state.gateChecklists[idx] = saved;
          else state.gateChecklists.push(saved);
          closeModal();
          onShowToast('Kapı maddesi kaydedildi.', 'success');
          renderGatesView({ container, state, activeDocUrl, onOpenDocument, onSwitchTab, openModal, closeModal, onShowToast, onShowBanner });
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

/* ------------------ MÜHENDİSLİK MERKEZİ (BOM · TEST · RİSK · ORYANTASYON) ------------------ */
export function renderEngineeringView({ container, state, onOpenDocument, openModal, closeModal, onShowToast, onShowBanner }) {
  container.replaceChildren();
  const subTab = state.engineeringTab || 'bom';
  const isCaptain = state.context?.member?.role === 'captain';

  const header = el('div', 'section-header');
  const left = el('div');
  left.append(
    el('h1', '', 'Mühendislik Merkezi'),
    el('p', 'section-caption', 'Kütle bütçesi & BOM, test kayıtları, risk matrisi ve yeni üye oryantasyonu'),
  );
  header.append(left);
  container.append(header);

  const tabBar = el('div', 'filter-pills');
  const tabs = [
    { id: 'bom', label: 'Kütle Bütçesi & BOM' },
    { id: 'tests', label: 'Testler & Risk Matrisi' },
    { id: 'onboarding', label: 'Oryantasyon Rehberi' },
  ];
  for (const t of tabs) {
    const pill = el('button', 'filter-pill', t.label);
    pill.type = 'button';
    pill.setAttribute('aria-pressed', String(subTab === t.id));
    pill.addEventListener('click', () => {
      state.engineeringTab = t.id;
      renderEngineeringView({ container, state, onOpenDocument, openModal, closeModal, onShowToast, onShowBanner });
    });
    tabBar.append(pill);
  }
  container.append(tabBar);

  if (subTab === 'bom') {
    renderBomTab();
  } else if (subTab === 'tests') {
    renderTestsAndRiskTab();
  } else {
    renderOnboardingTab();
  }

  function renderBomTab() {
    const items = state.bomItems || [];
    const totalMassG = items.reduce((sum, i) => sum + Number(i.quantity || 0) * Number(i.unitMassG || 0), 0);
    const totalCost = items.reduce((sum, i) => sum + Number(i.quantity || 0) * Number(i.unitCostTry || 0), 0);
    const readyCount = items.filter((i) => i.procurementStatus === 'received' || i.procurementStatus === 'manufactured').length;

    const kpiGrid = el('div', 'kpi-grid');
    const wrapBomIcon = (name) => {
      const box = el('span', 'kpi-icon-box');
      box.append(icon(name, 'ui-icon'));
      return box;
    };
    const k1 = el('div', 'card kpi-card');
    const k1Top = el('div', 'kpi-top');
    k1Top.append(el('span', '', 'Toplam Roket Kütlesi (BOM)'), wrapBomIcon('scale'));
    k1.append(k1Top, el('div', 'kpi-value', `${(totalMassG / 1000).toFixed(2)} kg`), el('div', 'kpi-foot', `${totalMassG.toFixed(0)} g · ${items.length} kalem`));
    const k2 = el('div', 'card kpi-card');
    const k2Top = el('div', 'kpi-top');
    k2Top.append(el('span', '', 'Tahmini Bütçe'), wrapBomIcon('sliders'));
    k2.append(k2Top, el('div', 'kpi-value', `${totalCost.toLocaleString('tr-TR')} ₺`), el('div', 'kpi-foot', 'COTS + SRAD toplamı'));
    const k3 = el('div', 'card kpi-card');
    const k3Top = el('div', 'kpi-top');
    k3Top.append(el('span', '', 'Hazır / Üretilen'), wrapBomIcon('check'));
    k3.append(k3Top, el('div', 'kpi-value', `${readyCount} / ${items.length}`), el('div', 'kpi-foot', 'Tedarik ve imalat durumu'));
    kpiGrid.append(k1, k2, k3);
    container.append(kpiGrid);

    const toolbar = el('div', 'section-header');
    const addBtn = el('button', 'primary-btn');
    addBtn.type = 'button';
    addBtn.append(icon('plus', 'ui-icon'), el('span', '', 'Parça ekle'));
    addBtn.addEventListener('click', () => openBomModal(null));

    const csvBtn = el('button', 'secondary-btn');
    csvBtn.type = 'button';
    csvBtn.append(icon('download', 'ui-icon'), el('span', '', 'BOM CSV indir'));
    csvBtn.addEventListener('click', () => {
      const blob = new Blob([buildBomCsv(items)], { type: 'text/csv;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'core-roket-2027-bom.csv';
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      onShowToast('BOM listesi CSV olarak indirildi.', 'success');
    });
    toolbar.append(el('h2', '', 'Malzeme ve Kütle Listesi'), el('div', 'row-actions'));
    toolbar.lastChild.append(csvBtn, addBtn);
    container.append(toolbar);

    const tableCard = el('div', 'card table-card');
    const table = el('table', 'portal-table');
    const thead = document.createElement('thead');
    const htr = document.createElement('tr');
    for (const col of ['Alt Sistem', 'Parça · Revizyon', 'Adet', 'Toplam Kütle', 'Maliyet', 'Durum', 'İşlem']) {
      const th = el('th', '', col);
      th.scope = 'col';
      htr.append(th);
    }
    thead.append(htr);
    const tbody = document.createElement('tbody');

    for (const item of items) {
      const tr = document.createElement('tr');
      const tdSub = el('td', '', item.subsystem);
      tdSub.dataset.label = 'Alt Sistem';
      const tdPart = el('td');
      tdPart.dataset.label = 'Parça';
      tdPart.append(
        el('strong', '', `${item.partName} (${item.revision})`),
        el('div', 'muted-copy', `${item.partType === 'srad' ? 'Özgün (SRAD)' : 'Hazır (COTS)'}${item.notes ? ` · ${item.notes}` : ''}`),
      );
      const tdQty = el('td', '', String(item.quantity));
      tdQty.dataset.label = 'Adet';
      const tdMass = el('td', 'mono', `${(item.quantity * item.unitMassG).toFixed(0)} g`);
      tdMass.dataset.label = 'Kütle';
      const tdCost = el('td', 'mono', `${(item.quantity * item.unitCostTry).toLocaleString('tr-TR')} ₺`);
      tdCost.dataset.label = 'Maliyet';

      const tdStatus = el('td');
      tdStatus.dataset.label = 'Durum';
      const st = PROCUREMENT_STATUS_META[item.procurementStatus] || PROCUREMENT_STATUS_META.planned;
      const pill = el('span', 'status-pill', st.label);
      pill.dataset.tone = st.tone;
      tdStatus.append(pill);

      const tdAct = el('td');
      tdAct.dataset.label = 'İşlem';
      const actRow = el('div', 'row-actions');
      const editBtn = el('button', 'ghost-btn compact-btn', 'Düzenle');
      editBtn.type = 'button';
      editBtn.addEventListener('click', () => openBomModal(item));
      actRow.append(editBtn);
      if (isCaptain) {
        const delBtn = el('button', 'ghost-btn compact-btn', 'Sil');
        delBtn.type = 'button';
        delBtn.addEventListener('click', async () => {
          await state.backend.deleteBomItem(item.id);
          state.bomItems = state.bomItems.filter((b) => b.id !== item.id);
          onShowToast('BOM kalemi silindi.', 'info');
          renderEngineeringView({ container, state, onOpenDocument, openModal, closeModal, onShowToast, onShowBanner });
        });
        actRow.append(delBtn);
      }
      tdAct.append(actRow);
      tr.append(tdSub, tdPart, tdQty, tdMass, tdCost, tdStatus, tdAct);
      tbody.append(tr);
    }

    table.append(thead, tbody);
    tableCard.append(table);
    container.append(tableCard);
  }

  function openBomModal(existing) {
    openModal(existing ? 'BOM Kalemini Düzenle' : 'Yeni BOM Parçası Ekle', (body) => {
      const form = el('form', 'form-grid');
      const sLbl = el('label', '', 'Alt Sistem');
      const sSel = document.createElement('select');
      populateSubteamSelect(sSel, existing?.subsystem, 'PCB');
      sLbl.append(sSel);

      const tLbl = el('label', '', 'Parça Tipi');
      const tSel = document.createElement('select');
      tSel.append(new Option('Hazır (COTS)', 'cots'), new Option('Özgün (SRAD)', 'srad'));
      tSel.value = existing?.partType || 'cots';
      tLbl.append(tSel);

      const nLbl = el('label', 'span-full', 'Parça Adı');
      const nInp = document.createElement('input');
      nInp.required = true;
      nInp.value = existing?.partName || '';
      nLbl.append(nInp);

      const qLbl = el('label', '', 'Adet');
      const qInp = document.createElement('input');
      qInp.type = 'number';
      qInp.min = '1';
      qInp.value = String(existing?.quantity || 1);
      qLbl.append(qInp);

      const mLbl = el('label', '', 'Birim Kütle (g)');
      const mInp = document.createElement('input');
      mInp.type = 'number';
      mInp.step = '0.1';
      mInp.min = '0';
      mInp.value = String(existing?.unitMassG ?? 0);
      mLbl.append(mInp);

      const cLbl = el('label', '', 'Birim Maliyet (₺)');
      const cInp = document.createElement('input');
      cInp.type = 'number';
      cInp.step = '1';
      cInp.min = '0';
      cInp.value = String(existing?.unitCostTry ?? 0);
      cLbl.append(cInp);

      const stLbl = el('label', '', 'Tedarik / Üretim Durumu');
      const stSel = document.createElement('select');
      for (const [k, v] of Object.entries(PROCUREMENT_STATUS_META)) stSel.append(new Option(v.label, k));
      stSel.value = existing?.procurementStatus || 'planned';
      stLbl.append(stSel);

      const rLbl = el('label', '', 'Revizyon');
      const rInp = document.createElement('input');
      rInp.value = existing?.revision || 'Rev A';
      rLbl.append(rInp);

      const noteLbl = el('label', '', 'Not');
      const noteInp = document.createElement('input');
      noteInp.value = existing?.notes || '';
      noteLbl.append(noteInp);

      const footer = el('div', 'modal-footer span-full');
      const cancelBtn = el('button', 'ghost-btn', 'Vazgeç');
      cancelBtn.type = 'button';
      cancelBtn.addEventListener('click', closeModal);
      const saveBtn = el('button', 'primary-btn', 'Kaydet');
      saveBtn.type = 'submit';
      footer.append(cancelBtn, saveBtn);

      form.append(sLbl, tLbl, nLbl, qLbl, mLbl, cLbl, stLbl, rLbl, noteLbl, footer);
      form.addEventListener('submit', async (e) => {
        e.preventDefault();
        saveBtn.disabled = true;
        try {
          const saved = await state.backend.saveBomItem({
            id: existing?.id,
            subsystem: sSel.value,
            partType: tSel.value,
            partName: nInp.value,
            quantity: Number(qInp.value),
            unitMassG: Number(mInp.value),
            unitCostTry: Number(cInp.value),
            procurementStatus: stSel.value,
            revision: rInp.value,
            notes: noteInp.value,
          });
          const idx = state.bomItems.findIndex((b) => b.id === saved.id);
          if (idx >= 0) state.bomItems[idx] = saved;
          else state.bomItems.unshift(saved);
          closeModal();
          onShowToast('BOM kalemi kaydedildi.', 'success');
          renderEngineeringView({ container, state, onOpenDocument, openModal, closeModal, onShowToast, onShowBanner });
        } catch (err) {
          onShowBanner(err.message, 'error');
        } finally {
          saveBtn.disabled = false;
        }
      });
      body.append(form);
    });
  }

  function renderTestsAndRiskTab() {
    const cols = el('div', 'dashboard-columns');

    // Sol: Test Kayıtları
    const testPanel = el('section', 'card panel-card');
    const th = el('div', 'panel-header');
    th.append(el('h2', '', 'Test Kayıtları'));
    const addTestBtn = el('button', 'primary-btn compact-btn', '+ Test ekle');
    addTestBtn.type = 'button';
    addTestBtn.addEventListener('click', () => openTestModal(null));
    th.append(addTestBtn);
    testPanel.append(th);

    const tList = el('div', 'compact-list');
    for (const t of state.testLogs || []) {
      const tm = TEST_RESULT_META[t.result] || TEST_RESULT_META.planned;
      const item = el('div', 'compact-item');
      const main = el('div', 'compact-item-main');
      main.append(
        el('strong', '', `${t.title} (${t.subsystem})`),
        el('small', '', `${formatShortDate(t.testDate)}${t.summary ? ` · ${t.summary}` : ''}`),
      );
      const right = el('div', 'row-actions');
      const pill = el('span', 'status-pill', tm.label);
      pill.dataset.tone = tm.tone;
      if (t.evidenceUrl && onOpenDocument) {
        const evBtn = el('button', 'secondary-btn compact-btn', 'Kanıtı gör');
        evBtn.type = 'button';
        evBtn.addEventListener('click', () => {
          onOpenDocument({
            title: `${t.title} (Test Kaydı)`,
            url: t.evidenceUrl,
            subtitle: `${t.subsystem} · ${formatShortDate(t.testDate)}`,
          });
        });
        right.append(evBtn);
      }
      const editBtn = el('button', 'ghost-btn compact-btn', 'Düzenle');
      editBtn.type = 'button';
      editBtn.addEventListener('click', () => openTestModal(t));
      right.append(pill, editBtn);
      item.append(main, right);
      tList.append(item);
    }
    testPanel.append(tList);

    // Sağ: Risk Matrisi (FMEA)
    const riskPanel = el('section', 'card panel-card');
    const rh = el('div', 'panel-header');
    rh.append(el('h2', '', 'Risk Matrisi (FMEA)'));
    const addRiskBtn = el('button', 'primary-btn compact-btn', '+ Risk ekle');
    addRiskBtn.type = 'button';
    addRiskBtn.addEventListener('click', () => openRiskModal(null));
    rh.append(addRiskBtn);
    riskPanel.append(rh);

    const rList = el('div', 'compact-list');
    for (const r of state.riskItems || []) {
      const lvl = computeRiskLevel(r.likelihood, r.impact);
      const st = RISK_STATUS_META[r.status] || RISK_STATUS_META.open;
      const item = el('div', 'compact-item');
      const main = el('div', 'compact-item-main');
      main.append(
        el('strong', '', `${r.title} (${r.subsystem})`),
        el('small', '', r.mitigation || 'Önlem planı eklenmemiş'),
      );
      const right = el('div', 'row-actions');
      const scorePill = el('span', 'status-pill', lvl.label);
      scorePill.dataset.tone = lvl.tone;
      const stPill = el('span', 'status-pill', st.label);
      stPill.dataset.tone = st.tone;
      const editBtn = el('button', 'ghost-btn compact-btn', 'Düzenle');
      editBtn.type = 'button';
      editBtn.addEventListener('click', () => openRiskModal(r));
      right.append(scorePill, stPill, editBtn);
      item.append(main, right);
      rList.append(item);
    }
    riskPanel.append(rList);

    cols.append(testPanel, riskPanel);
    container.append(cols);
  }

  function openTestModal(existing) {
    openModal(existing ? 'Test Kaydını Düzenle' : 'Yeni Test Kaydı', (body) => {
      const form = el('form', 'form-grid');
      const tLbl = el('label', 'span-full', 'Test Başlığı');
      const tInp = document.createElement('input');
      tInp.required = true;
      tInp.value = existing?.title || '';
      tLbl.append(tInp);

      const sLbl = el('label', '', 'Alt Sistem');
      const sSel = document.createElement('select');
      populateSubteamSelect(sSel, existing?.subsystem, 'Özgün Ayrılma');
      sLbl.append(sSel);

      const dLbl = el('label', '', 'Test Tarihi');
      const dInp = document.createElement('input');
      dInp.type = 'date';
      dInp.required = true;
      dInp.value = existing?.testDate || '2026-12-14';
      dLbl.append(dInp);

      const rLbl = el('label', '', 'Sonuç');
      const rSel = document.createElement('select');
      for (const [k, v] of Object.entries(TEST_RESULT_META)) rSel.append(new Option(v.label, k));
      rSel.value = existing?.result || 'planned';
      rLbl.append(rSel);

      const uLbl = el('label', '', 'Video / Log Linki');
      const uInp = document.createElement('input');
      uInp.type = 'url';
      uInp.value = existing?.evidenceUrl || '';
      uLbl.append(uInp);

      const sumLbl = el('label', 'span-full', 'Test Özeti ve Çıkarımlar');
      const sumArea = document.createElement('textarea');
      sumArea.rows = 3;
      sumArea.value = existing?.summary || '';
      sumLbl.append(sumArea);

      const footer = el('div', 'modal-footer span-full');
      const cancelBtn = el('button', 'ghost-btn', 'Vazgeç');
      cancelBtn.type = 'button';
      cancelBtn.addEventListener('click', closeModal);
      const saveBtn = el('button', 'primary-btn', 'Kaydet');
      saveBtn.type = 'submit';
      footer.append(cancelBtn, saveBtn);

      form.append(tLbl, sLbl, dLbl, rLbl, uLbl, sumLbl, footer);
      form.addEventListener('submit', async (e) => {
        e.preventDefault();
        saveBtn.disabled = true;
        try {
          const saved = await state.backend.saveTestLog({
            id: existing?.id,
            title: tInp.value,
            subsystem: sSel.value,
            testDate: dInp.value,
            result: rSel.value,
            evidenceUrl: uInp.value,
            summary: sumArea.value,
          });
          const idx = state.testLogs.findIndex((x) => x.id === saved.id);
          if (idx >= 0) state.testLogs[idx] = saved;
          else state.testLogs.unshift(saved);
          closeModal();
          onShowToast('Test kaydı kaydedildi.', 'success');
          renderEngineeringView({ container, state, onOpenDocument, openModal, closeModal, onShowToast, onShowBanner });
        } catch (err) {
          onShowBanner(err.message, 'error');
        } finally {
          saveBtn.disabled = false;
        }
      });
      body.append(form);
    });
  }

  function openRiskModal(existing) {
    openModal(existing ? 'Risk Kaydını Düzenle' : 'Yeni Risk Ekle', (body) => {
      const form = el('form', 'form-grid');
      const tLbl = el('label', 'span-full', 'Risk Tanımı');
      const tInp = document.createElement('input');
      tInp.required = true;
      tInp.value = existing?.title || '';
      tLbl.append(tInp);

      const sLbl = el('label', '', 'Alt Sistem');
      const sSel = document.createElement('select');
      populateSubteamSelect(sSel, existing?.subsystem, 'Özgün Ayrılma');
      sLbl.append(sSel);

      const stLbl = el('label', '', 'Durum');
      const stSel = document.createElement('select');
      for (const [k, v] of Object.entries(RISK_STATUS_META)) stSel.append(new Option(v.label, k));
      stSel.value = existing?.status || 'open';
      stLbl.append(stSel);

      const lLbl = el('label', '', 'Olasılık (1–5)');
      const lInp = document.createElement('input');
      lInp.type = 'number';
      lInp.min = '1';
      lInp.max = '5';
      lInp.value = String(existing?.likelihood || 2);
      lLbl.append(lInp);

      const iLbl = el('label', '', 'Etki (1–5)');
      const iInp = document.createElement('input');
      iInp.type = 'number';
      iInp.min = '1';
      iInp.max = '5';
      iInp.value = String(existing?.impact || 3);
      iLbl.append(iInp);

      const mLbl = el('label', 'span-full', 'Azaltma / Önlem Planı');
      const mArea = document.createElement('textarea');
      mArea.rows = 3;
      mArea.value = existing?.mitigation || '';
      mLbl.append(mArea);

      const footer = el('div', 'modal-footer span-full');
      const cancelBtn = el('button', 'ghost-btn', 'Vazgeç');
      cancelBtn.type = 'button';
      cancelBtn.addEventListener('click', closeModal);
      const saveBtn = el('button', 'primary-btn', 'Kaydet');
      saveBtn.type = 'submit';
      footer.append(cancelBtn, saveBtn);

      form.append(tLbl, sLbl, stLbl, lLbl, iLbl, mLbl, footer);
      form.addEventListener('submit', async (e) => {
        e.preventDefault();
        saveBtn.disabled = true;
        try {
          const saved = await state.backend.saveRiskItem({
            id: existing?.id,
            title: tInp.value,
            subsystem: sSel.value,
            status: stSel.value,
            likelihood: Number(lInp.value),
            impact: Number(iInp.value),
            mitigation: mArea.value,
          });
          const idx = state.riskItems.findIndex((x) => x.id === saved.id);
          if (idx >= 0) state.riskItems[idx] = saved;
          else state.riskItems.unshift(saved);
          closeModal();
          onShowToast('Risk kaydı kaydedildi.', 'success');
          renderEngineeringView({ container, state, onOpenDocument, openModal, closeModal, onShowToast, onShowBanner });
        } catch (err) {
          onShowBanner(err.message, 'error');
        } finally {
          saveBtn.disabled = false;
        }
      });
      body.append(form);
    });
  }

  function renderOnboardingTab() {
    const member = state.context.member;
    const savedSet = new Set(state.onboardingSteps || []);
    const autoDone = new Set();
    if (member.pickerBoundAt) autoDone.add('drive_folder_bound');
    if (state.submissions.some((s) => s.memberId === member.id)) autoDone.add('first_task_delivered');

    const totalDone = ONBOARDING_STEPS.filter((s) => savedSet.has(s.key) || autoDone.has(s.key)).length;
    const pct = Math.round((totalDone / ONBOARDING_STEPS.length) * 100);

    const progCard = el('div', 'card panel-card');
    progCard.append(
      el('h2', '', `Oryantasyon İlerlemesi: ${totalDone} / ${ONBOARDING_STEPS.length} (%${pct})`),
    );
    const track = el('div', 'progress-track');
    const fill = el('div', 'progress-fill');
    fill.style.width = `${pct}%`;
    track.append(fill);
    progCard.append(track);
    container.append(progCard);

    const stack = el('div', 'task-stack');
    for (const step of ONBOARDING_STEPS) {
      const isAuto = autoDone.has(step.key);
      const isChecked = isAuto || savedSet.has(step.key);
      const card = el('article', 'card task-card');
      const row = el('div', 'task-row');
      const main = el('div', 'task-row-main');
      main.append(el('strong', '', step.title), el('span', 'muted-copy', step.detail));

      const label = el('label', 'check-chip');
      const cb = document.createElement('input');
      cb.type = 'checkbox';
      cb.checked = isChecked;
      cb.disabled = isAuto;
      cb.addEventListener('change', async () => {
        try {
          await state.backend.toggleOnboardingStep(member.id, step.key, cb.checked);
          if (cb.checked) {
            if (!state.onboardingSteps.includes(step.key)) state.onboardingSteps.push(step.key);
          } else {
            state.onboardingSteps = state.onboardingSteps.filter((k) => k !== step.key);
          }
          renderEngineeringView({ container, state, onOpenDocument, openModal, closeModal, onShowToast, onShowBanner });
        } catch (err) {
          onShowBanner(err.message, 'error');
        }
      });
      label.append(cb, el('span', '', isAuto ? 'Otomatik doğrulandı' : isChecked ? 'Tamamlandı' : 'İşaretle'));
      row.append(main, label);
      card.append(row);
      stack.append(card);
    }
    container.append(stack);
  }
}
