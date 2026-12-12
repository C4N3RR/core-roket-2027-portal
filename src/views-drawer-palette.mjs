// CORE Roket 2027 · Sağ İnceleme Çekmecesi, Komut Paleti, Gelen Kutusu, Kanban ve Aylık Takvim

import { icon } from './icons.mjs';
import {
  CATEGORY_LABELS,
  DOC_CATEGORY_LABELS,
  PRIORITY_META,
  buildMonthGrid,
  computeCountdown,
  computeTaskStatus,
  formatBytes,
  formatDateTimeShort,
  formatShortDate,
} from './ui-helpers.mjs';

function el(tag, className = '', text = '') {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== '') node.textContent = text;
  return node;
}

/* ------------------ SAĞ İNCELEME ÇEKMECESİ (SLIDE-OVER INSPECTOR) ------------------ */
export function renderInspectorDrawer({
  container,
  state,
  task,
  queueTasks = [],
  onClose,
  onSelectTask,
  onUploadTask,
  onOpenDocument,
  onAfterMutation,
  onShowToast,
  onShowBanner,
  buildCommentsBlock,
}) {
  if (!task) return;
  const isCaptain = state.context?.member?.role === 'captain';
  const member = state.members.find((m) => m.id === task.assigneeId)
    || state.teamDirectory.find((m) => m.id === task.assigneeId)
    || state.context.member;
  const submission = state.submissions.find((s) => s.taskId === task.id && s.memberId === task.assigneeId) ?? null;
  const versions = (state.submissionVersions || [])
    .filter((v) => v.taskId === task.id && v.memberId === task.assigneeId)
    .sort((a, b) => b.versionNumber - a.versionNumber);
  const statusInfo = computeTaskStatus(task, submission);
  const countdown = submission ? null : computeCountdown(task.dueDate);
  const priorityInfo = PRIORITY_META[task.priority] || PRIORITY_META.normal;
  const comments = state.taskComments.filter((c) => c.taskId === task.id);

  container.replaceChildren();

  // Üst Çekmece Başlığı
  const header = el('div', 'drawer-header');
  const titleWrap = el('div', 'drawer-title-wrap');
  const codeRow = el('div', 'row-actions');
  if (task.taskCode) codeRow.append(el('span', 'week-chip mono', task.taskCode));
  const pill = el('span', 'status-pill', statusInfo.label);
  pill.dataset.tone = statusInfo.tone;
  codeRow.append(pill);
  if (submission?.versionNumber) {
    codeRow.append(el('span', 'meta-pill mono', `v${submission.versionNumber}`));
  }
  titleWrap.append(codeRow, el('h2', '', task.title));

  const closeBtn = el('button', 'ghost-btn icon-only-btn');
  closeBtn.type = 'button';
  closeBtn.setAttribute('aria-label', 'Çekmeceyi kapat');
  closeBtn.append(icon('close', 'ui-icon'));
  closeBtn.addEventListener('click', onClose);
  header.append(titleWrap, closeBtn);
  container.append(header);

  // Kaptan Hızlı Gezinme Şeridi (Önceki / Sonraki İncelenmemiş)
  if (isCaptain && queueTasks.length > 1) {
    const navBar = el('div', 'drawer-nav-bar');
    const idx = queueTasks.findIndex((t) => t.id === task.id);
    const prevTask = idx > 0 ? queueTasks[idx - 1] : null;
    const nextTask = idx >= 0 && idx < queueTasks.length - 1 ? queueTasks[idx + 1] : null;
    const nextPending = queueTasks.find((t, i) => {
      if (i === idx) return false;
      const sub = state.submissions.find((s) => s.taskId === t.id && s.memberId === t.assigneeId);
      return sub && sub.reviewStatus === 'submitted';
    });

    const prevBtn = el('button', 'ghost-btn compact-btn');
    prevBtn.type = 'button';
    prevBtn.disabled = !prevTask;
    prevBtn.append(icon('arrowLeft', 'ui-icon'), el('span', '', 'Önceki'));
    if (prevTask) prevBtn.addEventListener('click', () => onSelectTask(prevTask));

    const nextPendingBtn = el('button', 'secondary-btn compact-btn');
    nextPendingBtn.type = 'button';
    nextPendingBtn.disabled = !nextPending;
    nextPendingBtn.append(el('span', '', 'Sonraki İncelenmemiş'), icon('arrowRight', 'ui-icon'));
    if (nextPending) nextPendingBtn.addEventListener('click', () => onSelectTask(nextPending));

    const nextBtn = el('button', 'ghost-btn compact-btn');
    nextBtn.type = 'button';
    nextBtn.disabled = !nextTask;
    nextBtn.append(el('span', '', 'Sonraki'), icon('arrowRight', 'ui-icon'));
    if (nextTask) nextBtn.addEventListener('click', () => onSelectTask(nextTask));

    navBar.append(prevBtn, nextPendingBtn, nextBtn);
    container.append(navBar);
  }

  // Gövde
  const body = el('div', 'drawer-body');

  const metaGrid = el('div', 'detail-grid');
  const m1 = el('div');
  m1.append(el('span', 'detail-label', 'Sorumlu ve Alt Ekip'), el('p', 'detail-value', `${member?.displayName || 'Üye'} · ${task.subteamTag || member?.subteam || 'Genel'}`));
  const m2 = el('div');
  m2.append(
    el('span', 'detail-label', 'Son Tarih ve Öncelik'),
    el('p', 'detail-value', `${formatShortDate(task.dueDate)} (${task.weekLabel}) · ${priorityInfo.label}${countdown ? ` · ${countdown.label}` : ''}`),
  );
  const m3 = el('div', 'span-full');
  m3.append(el('span', 'detail-label', 'Beklenen Çıktı'), el('p', 'detail-value', task.expectedOutput));
  metaGrid.append(m1, m2, m3);
  if (task.description) {
    const m4 = el('div', 'span-full');
    m4.append(el('span', 'detail-label', 'Görev Açıklaması'), el('p', 'detail-value', task.description));
    metaGrid.append(m4);
  }
  body.append(metaGrid);

  if (task.resourceLinks?.length) {
    const resWrap = el('div');
    resWrap.append(el('span', 'detail-label', 'İlgili Kaynaklar'));
    const ul = el('ul', 'resource-list');
    for (const link of task.resourceLinks) {
      const li = el('li');
      if (onOpenDocument) {
        const btn = el('button', 'resource-link link-as-btn');
        btn.type = 'button';
        btn.append(el('span', '', link.title || 'Kaynağı aç'), icon('panelRight', 'ui-icon'));
        btn.addEventListener('click', () => {
          onOpenDocument({
            title: link.title || 'Görev Kaynağı',
            url: link.url,
            subtitle: task.taskCode ? `${task.taskCode} · Kaynak` : 'Görev Kaynağı',
          });
        });
        li.append(btn);
      } else {
        const a = el('a', 'resource-link');
        a.href = link.url;
        a.target = '_blank';
        a.rel = 'noopener noreferrer';
        a.append(el('span', '', link.title || 'Kaynağı aç'), icon('external', 'ui-icon'));
        li.append(a);
      }
      ul.append(li);
    }
    resWrap.append(ul);
    body.append(resWrap);
  }

  // Kriter Kontrol Listesi (Checklist)
  const taskChecklist = Array.isArray(task.checklist) ? task.checklist : [];
  const mergedChecklist = taskChecklist.map((item, idx) => {
    const savedItem = (submission?.checklistResults || []).find((r) => r.id === item.id || r.text === item.text);
    return {
      id: item.id || `chk_${idx + 1}`,
      text: item.text,
      checked: savedItem ? Boolean(savedItem.checked) : Boolean(item.checked),
    };
  });

  if (mergedChecklist.length > 0) {
    const chkBox = el('div', 'card panel-card');
    chkBox.append(el('span', 'detail-label', 'Teslim Kriterleri (Kontrol Listesi)'));
    const list = el('div', 'checklist-stack');
    for (const chk of mergedChecklist) {
      const row = el('label', 'check-chip');
      const cb = document.createElement('input');
      cb.type = 'checkbox';
      cb.checked = chk.checked;
      cb.disabled = !isCaptain || !submission;
      cb.addEventListener('change', () => {
        chk.checked = cb.checked;
      });
      row.append(cb, el('span', '', chk.text));
      list.append(row);
    }
    chkBox.append(list);
    body.append(chkBox);
  }

  // Mevcut Teslim Makbuzu
  if (submission) {
    const receipt = el('div', 'submission-receipt');
    receipt.append(
      el('span', '', `Son sürüm v${submission.versionNumber || 1}: ${submission.fileName} (${formatBytes(submission.fileSizeBytes)}) · ${formatDateTimeShort(submission.submittedAt)}`),
    );
    const receiptActions = el('div', 'row-actions');
    if (onOpenDocument) {
      const previewBtn = el('button', 'secondary-btn compact-btn', 'Site içinde aç');
      previewBtn.type = 'button';
      previewBtn.addEventListener('click', () => {
        onOpenDocument({
          title: submission.fileName,
          url: submission.driveWebUrl,
          driveFileId: submission.driveFileId,
          mimeType: submission.mimeType,
          fileSizeBytes: submission.fileSizeBytes,
          subtitle: `${task.taskCode || 'Teslim'} · v${submission.versionNumber || 1}`,
        });
      });
      receiptActions.append(previewBtn);
    }
    const openLink = el('a', '', 'Drive’da aç →');
    openLink.href = submission.driveWebUrl;
    openLink.target = '_blank';
    openLink.rel = 'noopener noreferrer';
    receiptActions.append(openLink);
    receipt.append(receiptActions);
    body.append(receipt);

    if (submission.memberNote) {
      const note = el('div', 'review-callout');
      note.append(el('strong', '', 'Üye teslim notu'), el('span', '', submission.memberNote));
      body.append(note);
    }

    if (submission.reviewStatus !== 'submitted' || submission.reviewNote) {
      const callout = el('div', 'review-callout');
      callout.dataset.tone = submission.reviewStatus === 'approved' ? 'approved' : 'revision';
      callout.append(
        el('strong', '', submission.reviewStatus === 'approved' ? 'Onaylandı' : 'Revizyon istendi'),
        ...(submission.reviewNote ? [el('span', '', submission.reviewNote)] : []),
      );
      body.append(callout);
    }
  }

  // Kaptan İnceleme Formu (Çekmece içinde kesintisiz)
  if (isCaptain && submission) {
    const revCard = el('form', 'card panel-card');
    revCard.append(el('h3', '', 'Kaptan İncelemesi'));
    const stLabel = el('label', '', 'Karar');
    const stSel = document.createElement('select');
    stSel.append(
      new Option('İncelemede (Beklet)', 'submitted'),
      new Option('Onayla (Tamamlandı)', 'approved'),
      new Option('Revizyon iste', 'revision_requested'),
    );
    stSel.value = submission.reviewStatus || 'submitted';
    stLabel.append(stSel);

    const noteLabel = el('label', '', 'Geri Bildirim Notu');
    const noteArea = document.createElement('textarea');
    noteArea.rows = 2;
    noteArea.maxLength = 500;
    noteArea.placeholder = 'Üyeye kısa geri bildirim veya revizyon talebi yaz…';
    noteArea.value = submission.reviewNote || '';
    noteLabel.append(noteArea);

    const saveBtn = el('button', 'primary-btn', 'Kararı kaydet');
    saveBtn.type = 'submit';
    revCard.append(stLabel, noteLabel, saveBtn);

    revCard.addEventListener('submit', async (e) => {
      e.preventDefault();
      saveBtn.disabled = true;
      try {
        const updated = await state.backend.reviewSubmission(
          submission.id,
          stSel.value,
          noteArea.value.trim(),
          mergedChecklist,
        );
        const idx = state.submissions.findIndex((s) => s.id === updated.id);
        if (idx >= 0) state.submissions[idx] = updated;
        const vMatch = (state.submissionVersions || []).find(
          (v) => v.submissionId === updated.id && v.versionNumber === updated.versionNumber,
        );
        if (vMatch) {
          vMatch.reviewStatus = updated.reviewStatus;
          vMatch.reviewNote = updated.reviewNote;
        }
        if (stSel.value !== 'submitted') {
          const ev = await state.backend.pushInboxEvent({
            recipientId: task.assigneeId,
            eventType: stSel.value === 'approved' ? 'submission_approved' : 'revision_requested',
            title: stSel.value === 'approved'
              ? `${task.title} teslimin onaylandı`
              : `${task.title} için revizyon istendi`,
            body: noteArea.value.trim(),
            targetTab: 'my-tasks',
            targetId: task.id,
          });
          if (ev && task.assigneeId === state.context.member.id) {
            state.inboxEvents.unshift(ev);
          }
        }
        onShowToast('İnceleme kaydedildi.', 'success');
        onAfterMutation();
      } catch (err) {
        onShowBanner(err.message, 'error');
      } finally {
        saveBtn.disabled = false;
      }
    });

    body.append(revCard);
  }

  // Üye Kişisel Yükleme Kutusu (Pre-flight Kontrol ile)
  if (task.assigneeId === state.context.member.id) {
    const uploadBox = el('div', 'upload-box');
    uploadBox.append(
      el('span', 'detail-label', submission ? 'Yeni sürüm yükle (Drive’a doğrulanarak kaydedilir)' : 'Kişisel Drive klasörüne teslim yükle'),
    );

    const dropzone = el('label', 'dropzone');
    const dzInfo = el('div', 'dropzone-info');
    dzInfo.append(icon('upload', 'ui-icon'), el('span', '', 'Dosyayı sürükle ya da seçmek için dokun'));
    const fileInput = document.createElement('input');
    fileInput.type = 'file';
    fileInput.setAttribute('aria-label', `${task.title} için dosya seç`);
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
        renderInspectorDrawer({ container, state, task, queueTasks, onClose, onSelectTask, onUploadTask, onOpenDocument, onAfterMutation, onShowToast, onShowBanner, buildCommentsBlock });
      }
    });
    fileInput.addEventListener('change', () => {
      const chosen = fileInput.files?.[0] ?? null;
      if (chosen) state.selectedFiles.set(task.id, chosen);
      else state.selectedFiles.delete(task.id);
      renderInspectorDrawer({ container, state, task, queueTasks, onClose, onSelectTask, onUploadTask, onOpenDocument, onAfterMutation, onShowToast, onShowBanner, buildCommentsBlock });
    });

    if (!member.pickerBoundAt) {
      uploadBox.append(
        el(
          'div',
          'drive-first-time-note',
          'İlk tesliminde Google Picker üzerinden sana atanan Drive klasörünü bir kez doğrulaman istenir; sonraki teslimler doğrudan aynı klasöre yüklenir.',
        ),
      );
    }

    uploadBox.append(dropzone);

    const selectedFile = state.selectedFiles.get(task.id);
    if (selectedFile) {
      const chip = el('div', 'selected-file-chip');
      chip.append(el('span', '', `Seçili: ${selectedFile.name} (${formatBytes(selectedFile.size)})`));
      const clearBtn = el('button', 'ghost-btn compact-btn', 'Kaldır');
      clearBtn.type = 'button';
      clearBtn.addEventListener('click', () => {
        state.selectedFiles.delete(task.id);
        renderInspectorDrawer({ container, state, task, queueTasks, onClose, onSelectTask, onUploadTask, onOpenDocument, onAfterMutation, onShowToast, onShowBanner, buildCommentsBlock });
      });
      chip.append(clearBtn);
      uploadBox.append(chip);

      if (selectedFile.size > 25 * 1024 * 1024) {
        uploadBox.append(el('p', 'inline-feedback error-text', 'Uyarı: Dosya 25 MB üzerinde, yükleme bağlantına göre uzun sürebilir.'));
      }
    }

    const submitRow = el('div', 'upload-submit-row');
    const noteWrap = el('label', 'upload-note-wrap');
    noteWrap.append(el('span', 'detail-label', 'Teslim notu'));
    const noteInput = document.createElement('input');
    noteInput.type = 'text';
    noteInput.maxLength = 500;
    noteInput.placeholder = 'Örn. v2 revizyon notları uygulandı';
    noteInput.value = state.taskNotes.get(task.id) ?? '';
    noteInput.addEventListener('input', () => state.taskNotes.set(task.id, noteInput.value));
    noteWrap.append(noteInput);

    const isUploading = state.uploadingTaskId === task.id;
    const uploadBtn = el(
      'button',
      'primary-btn',
      isUploading ? 'Yükleniyor…' : submission ? `v${(submission.versionNumber || 1) + 1} Yükle` : 'Teslim yükle',
    );
    uploadBtn.type = 'button';
    uploadBtn.disabled = isUploading || !selectedFile;
    uploadBtn.addEventListener('click', () => onUploadTask(task.id));
    submitRow.append(noteWrap, uploadBtn);
    uploadBox.append(submitRow);

    const taskErr = state.taskErrors.get(task.id);
    if (taskErr) {
      uploadBox.append(el('p', 'inline-feedback error-text', taskErr));
    }

    body.append(uploadBox);
  }

  // Sürüm Geçmişi Zaman Çizelgesi
  if (versions.length > 0) {
    const verBox = el('div', 'card panel-card');
    const vh = el('div', 'panel-header');
    vh.append(el('span', 'detail-label', `Teslim Sürüm Geçmişi (${versions.length})`), icon('history', 'ui-icon'));
    verBox.append(vh);
    const list = el('div', 'compact-list');
    for (const v of versions) {
      const item = el('div', 'compact-item');
      const main = el('div', 'compact-item-main');
      main.append(
        el('strong', '', `v${v.versionNumber} · ${v.fileName}`),
        el('small', '', `${formatBytes(v.fileSizeBytes)} · ${formatDateTimeShort(v.submittedAt)}${v.reviewNote ? ` · Not: ${v.reviewNote}` : ''}`),
      );
      const vAct = el('div', 'row-actions');
      if (onOpenDocument) {
        const vPreviewBtn = el('button', 'ghost-btn compact-btn', 'Önizle');
        vPreviewBtn.type = 'button';
        vPreviewBtn.addEventListener('click', () => {
          onOpenDocument({
            title: `${v.fileName} (v${v.versionNumber})`,
            url: v.driveWebUrl,
            driveFileId: v.driveFileId,
            fileSizeBytes: v.fileSizeBytes,
            subtitle: `${task.taskCode || 'Sürüm'} · v${v.versionNumber}`,
          });
        });
        vAct.append(vPreviewBtn);
      }
      const link = el('a', 'table-link', 'Drive →');
      link.href = v.driveWebUrl;
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      vAct.append(link);
      item.append(main, vAct);
      list.append(item);
    }
    verBox.append(list);
    body.append(verBox);
  }

  // Görev İçi Yorumlar
  body.append(buildCommentsBlock(task.id, comments));

  container.append(body);
}

/* ------------------ EVRENSEL KOMUT PALETİ (CTRL + K) ------------------ */
export function buildPaletteItems({ state, onSwitchTab, onOpenTask, onOpenDocument, onToggleTheme, onOpenTaskModal, onExportCsv }) {
  const isCaptain = state.context?.member?.role === 'captain';
  const items = [];

  // Hızlı Eylemler
  items.push({
    group: 'Hızlı Eylem',
    label: 'Tema değiştir (Açık / Karanlık)',
    hint: 'Görünüm',
    iconName: 'moon',
    run: onToggleTheme,
  });
  items.push({
    group: 'Gezinme',
    label: 'Gelen Kutusu’nu aç',
    hint: 'Bildirimler',
    iconName: 'bell',
    run: () => onSwitchTab('inbox'),
  });
  items.push({
    group: 'Gezinme',
    label: 'Yarışma Kapıları (ÖTR · KTR · AHR)',
    hint: 'Kontrol Listesi',
    iconName: 'shield',
    run: () => onSwitchTab('gates'),
  });
  items.push({
    group: 'Gezinme',
    label: 'Drive Belgeleri (Şartname · Ekler · Şablon · Raporlar)',
    hint: 'Belgeler',
    iconName: 'folderOpen',
    run: () => onSwitchTab('documents'),
  });
  items.push({
    group: 'Gezinme',
    label: 'Mühendislik Merkezi (BOM · Test · Risk · Oryantasyon)',
    hint: 'Mühendislik',
    iconName: 'scale',
    run: () => onSwitchTab('engineering'),
  });
  items.push({
    group: 'Gezinme',
    label: 'Ortak Alan (Takvim · Duyurular · Toplantılar)',
    hint: 'Kaynaklar',
    iconName: 'calendar',
    run: () => onSwitchTab('shared'),
  });
  items.push({
    group: 'Gezinme',
    label: 'Takım Rehberi (İletişim ve alt ekipler)',
    hint: 'Üyeler',
    iconName: 'users',
    run: () => onSwitchTab('team-directory'),
  });
  items.push({
    group: 'Hesap',
    label: 'Profilim (İletişim bilgileri ve hesap)',
    hint: 'Profil',
    iconName: 'user',
    run: () => onSwitchTab('profile'),
  });

  if (isCaptain) {
    items.push({
      group: 'Kaptan Eylemi',
      label: 'Yeni haftalık görev ata',
      hint: 'Oluştur',
      iconName: 'plus',
      run: () => onOpenTaskModal(),
    });
    items.push({
      group: 'Kaptan Eylemi',
      label: 'Teslim raporunu CSV indir',
      hint: 'Dışa Aktar',
      iconName: 'download',
      run: onExportCsv,
    });
  }

  for (const t of state.tasks) {
    items.push({
      group: 'Görev',
      label: `${t.taskCode ? `${t.taskCode} · ` : ''}${t.title}`,
      hint: t.weekCode || formatShortDate(t.dueDate),
      iconName: 'tasks',
      run: () => onOpenTask(t),
    });
  }

  for (const s of state.sharedItems) {
    items.push({
      group: CATEGORY_LABELS[s.category] || 'Ortak Alan',
      label: s.title,
      hint: s.eventLabel || s.subteamScope || '',
      iconName: 'megaphone',
      run: () => onSwitchTab('shared'),
    });
  }

  for (const d of state.driveDocuments || []) {
    items.push({
      group: `Drive (${DOC_CATEGORY_LABELS[d.category] || 'Belge'})`,
      label: d.title,
      hint: d.folderPath || '',
      iconName: 'fileText',
      run: () => (onOpenDocument ? onOpenDocument(d) : onSwitchTab('documents')),
    });
  }

  for (const g of state.gateChecklists || []) {
    items.push({
      group: `Kapı (${g.gateCode.toUpperCase()})`,
      label: g.title,
      hint: g.subteam,
      iconName: 'checklist',
      run: () => onSwitchTab('gates'),
    });
  }

  for (const b of state.bomItems || []) {
    items.push({
      group: 'BOM Parçası',
      label: `${b.partName} (${b.subsystem})`,
      hint: `${b.quantity}x · ${b.unitMassG} g`,
      iconName: 'scale',
      run: () => onSwitchTab('engineering'),
    });
  }

  return items;
}

/* ------------------ GELEN KUTUSU (INBOX) ------------------ */
export function renderInboxView({ container, state, onOpenEvent, onAfterRead, onShowBanner }) {
  container.replaceChildren();
  const events = state.inboxEvents || [];
  const unreadCount = events.filter((e) => !e.isRead).length;

  const header = el('div', 'section-header');
  const left = el('div');
  left.append(
    el('h1', '', 'Gelen Kutusu'),
    el('p', 'section-caption', unreadCount ? `${unreadCount} okunmamış portal bildirimi` : 'Tüm bildirimler okundu'),
  );

  const actions = el('div', 'row-actions');
  const markAllBtn = el('button', 'secondary-btn compact-btn', 'Tümünü okundu yap');
  markAllBtn.type = 'button';
  markAllBtn.disabled = unreadCount === 0;
  markAllBtn.addEventListener('click', async () => {
    markAllBtn.disabled = true;
    try {
      await state.backend.markAllInboxRead();
      for (const ev of state.inboxEvents) ev.isRead = true;
      onAfterRead();
    } catch (err) {
      onShowBanner(err.message, 'error');
      markAllBtn.disabled = false;
    }
  });
  actions.append(markAllBtn);
  header.append(left, actions);
  container.append(header);

  const filterBar = el('div', 'filter-pills');
  for (const mode of [{ id: 'all', label: `Tümü (${events.length})` }, { id: 'unread', label: `Okunmamış (${unreadCount})` }]) {
    const pill = el('button', 'filter-pill', mode.label);
    pill.type = 'button';
    pill.setAttribute('aria-pressed', String((state.inboxFilter || 'all') === mode.id));
    pill.addEventListener('click', () => {
      state.inboxFilter = mode.id;
      renderInboxView({ container, state, onOpenEvent, onAfterRead, onShowBanner });
    });
    filterBar.append(pill);
  }
  container.append(filterBar);

  const visible = (state.inboxFilter || 'all') === 'unread' ? events.filter((e) => !e.isRead) : events;
  if (!visible.length) {
    container.append(el('div', 'card empty-state', 'Gelen kutunda gösterilecek bildirim bulunmuyor.'));
    return;
  }

  const stack = el('div', 'task-stack');
  for (const ev of visible) {
    const card = el('article', 'card inbox-card');
    card.dataset.unread = String(!ev.isRead);

    const row = el('div', 'task-row');
    const main = el('div', 'task-row-main');
    const titleLine = el('div', 'task-title-line');
    if (!ev.isRead) titleLine.append(el('span', 'dot'));
    const titleBtn = el('button', 'task-title-btn', ev.title);
    titleBtn.type = 'button';
    titleBtn.addEventListener('click', () => onOpenEvent(ev));
    titleLine.append(titleBtn);

    const meta = el('div', 'task-meta-inline');
    meta.append(el('span', '', ev.actorName || 'Portal'), el('span', '', formatDateTimeShort(ev.createdAt)));
    if (ev.body) meta.append(el('span', '', `· ${ev.body}`));
    main.append(titleLine, meta);

    const right = el('div', 'row-actions');
    if (!ev.isRead) {
      const readBtn = el('button', 'ghost-btn compact-btn', 'Okundu');
      readBtn.type = 'button';
      readBtn.addEventListener('click', async () => {
        await state.backend.markInboxRead(ev.id);
        ev.isRead = true;
        onAfterRead();
      });
      right.append(readBtn);
    }
    const goBtn = el('button', 'secondary-btn compact-btn', 'Aç →');
    goBtn.type = 'button';
    goBtn.addEventListener('click', () => onOpenEvent(ev));
    right.append(goBtn);

    row.append(main, right);
    card.append(row);
    stack.append(card);
  }
  container.append(stack);
}

/* ------------------ KANBAN PANO VE AYLIK TAKVİM ------------------ */
export function renderKanbanBoard({ container, rows, onInspect }) {
  container.replaceChildren();
  const columns = [
    { id: 'pending', label: 'Bekliyor / Gecikti', codes: ['pending', 'overdue'] },
    { id: 'submitted', label: 'İncelemede', codes: ['submitted'] },
    { id: 'revision', label: 'Revizyon İstendi', codes: ['revision_requested'] },
    { id: 'approved', label: 'Onaylandı', codes: ['approved'] },
  ];

  const board = el('div', 'kanban-board');
  for (const col of columns) {
    const colRows = rows.filter((r) => col.codes.includes(r.statusInfo.code));
    const colEl = el('section', 'card kanban-col');
    colEl.dataset.col = col.id;
    const head = el('div', 'kanban-col-head');
    head.append(el('h3', '', col.label), el('span', 'nav-count', String(colRows.length)));
    colEl.append(head);

    if (!colRows.length) {
      colEl.append(el('p', 'muted-copy', 'Kayıt yok'));
    } else {
      const cards = el('div', 'kanban-cards');
      for (const r of colRows) {
        const card = el('button', 'kanban-card');
        card.type = 'button';
        card.dataset.tone = r.statusInfo.tone;
        const top = el('div', 'shared-card-top');
        top.append(el('span', 'mono', r.task.taskCode || r.task.weekCode), el('span', '', formatShortDate(r.task.dueDate)));
        card.append(top, el('strong', '', r.task.title), el('small', 'muted-copy', `${r.member?.displayName || 'Üye'} · ${r.member?.subteam || 'Genel'}`));
        card.addEventListener('click', () => onInspect(r.task));
        cards.append(card);
      }
      colEl.append(cards);
    }
    board.append(colEl);
  }
  container.append(board);
}

export function renderCalendarView({ container, state, rows, onInspectTask }) {
  container.replaceChildren();
  const baseDate = new Date(2026, 11, 1); // Aralık 2026 başlangıç varsayılanı
  if (state.calendarMonth === undefined) {
    state.calendarYear = baseDate.getFullYear();
    state.calendarMonth = baseDate.getMonth();
  }

  const monthNames = [
    'Ocak', 'Şubat', 'Mart', 'Nisan', 'Mayıs', 'Haziran',
    'Temmuz', 'Ağustos', 'Eylül', 'Ekim', 'Kasım', 'Aralık',
  ];

  const bar = el('div', 'calendar-toolbar');
  const title = el('h2', '', `${monthNames[state.calendarMonth]} ${state.calendarYear}`);
  const nav = el('div', 'row-actions');
  const prevBtn = el('button', 'secondary-btn compact-btn', '← Önceki Ay');
  prevBtn.type = 'button';
  prevBtn.addEventListener('click', () => {
    state.calendarMonth -= 1;
    if (state.calendarMonth < 0) {
      state.calendarMonth = 11;
      state.calendarYear -= 1;
    }
    renderCalendarView({ container, state, rows, onInspectTask });
  });
  const nextBtn = el('button', 'secondary-btn compact-btn', 'Sonraki Ay →');
  nextBtn.type = 'button';
  nextBtn.addEventListener('click', () => {
    state.calendarMonth += 1;
    if (state.calendarMonth > 11) {
      state.calendarMonth = 0;
      state.calendarYear += 1;
    }
    renderCalendarView({ container, state, rows, onInspectTask });
  });
  nav.append(prevBtn, nextBtn);
  bar.append(title, nav);
  container.append(bar);

  const grid = el('div', 'calendar-grid');
  for (const dayName of ['Pzt', 'Sal', 'Çar', 'Per', 'Cum', 'Cmt', 'Paz']) {
    grid.append(el('div', 'calendar-weekday', dayName));
  }

  const cells = buildMonthGrid(state.calendarYear, state.calendarMonth);
  for (const cell of cells) {
    if (cell.empty) {
      grid.append(el('div', 'calendar-cell calendar-cell-empty'));
      continue;
    }
    const cellEl = el('div', 'calendar-cell');
    cellEl.append(el('span', 'calendar-day-num', String(cell.day)));

    const dayTasks = rows.filter((r) => String(r.task.dueDate || '').slice(0, 10) === cell.iso);
    const dayShared = state.sharedItems.filter((s) => String(s.eventDate || '').slice(0, 10) === cell.iso);

    for (const dt of dayTasks) {
      const chip = el('button', 'calendar-event');
      chip.type = 'button';
      chip.dataset.tone = dt.statusInfo.tone;
      chip.textContent = `${dt.task.taskCode || ''} ${dt.task.title}`.trim();
      chip.addEventListener('click', () => onInspectTask(dt.task));
      cellEl.append(chip);
    }
    for (const ds of dayShared) {
      const chip = el('span', 'calendar-event');
      chip.dataset.tone = 'milestone';
      chip.textContent = ds.title;
      cellEl.append(chip);
    }

    grid.append(cellEl);
  }
  container.append(grid);
}
