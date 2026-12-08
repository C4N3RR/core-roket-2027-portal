// CORE Roket 2027 · Evrensel Site İçi Belge ve Drive Önizleyici (Sağ Zarf + Tam Ekran)

import { icon } from './icons.mjs';
import { extractDriveResourceInfo, formatBytes, getFileTypeBadge } from './ui-helpers.mjs';

const STORAGE_WIDTH_KEY = 'core_roket_doc_pane_w';
const MAX_OPEN_TABS = 6;

function el(tag, className = '', text = '') {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== '') node.textContent = text;
  return node;
}

function isSafePreviewUrl(rawUrl) {
  const url = String(rawUrl || '').trim();
  if (!url) return false;
  if (url.startsWith('/') && !url.startsWith('//')) return true;
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

export function resolveDocumentPreview(doc) {
  const rawUrl = String(doc?.driveUrl || doc?.url || '').trim();
  const mimeType = String(doc?.mimeType || '').toLowerCase();
  const explicitDriveId = String(doc?.driveFileId || '').trim();

  if (!rawUrl && !explicitDriveId) {
    return {
      kind: 'invalid',
      error: 'Belge bağlantısı bulunamadı.',
      embedUrl: '',
      externalUrl: '',
      downloadUrl: '',
      isDrive: false,
      badge: getFileTypeBadge(mimeType, rawUrl),
    };
  }

  if (rawUrl && !isSafePreviewUrl(rawUrl)) {
    return {
      kind: 'invalid',
      error: 'Güvenli olmayan bağlantı biçimi açılmadı.',
      embedUrl: '',
      externalUrl: '',
      downloadUrl: '',
      isDrive: false,
      badge: getFileTypeBadge(mimeType, rawUrl),
    };
  }

  const parsedInfo = extractDriveResourceInfo(rawUrl);
  const driveId = explicitDriveId || parsedInfo.driveFileId;
  const effectiveMime = mimeType || parsedInfo.guessedMimeType;
  const badge = getFileTypeBadge(effectiveMime, rawUrl);

  // 1. Google Drive / Workspace kaynakları
  if (driveId) {
    if (
      parsedInfo.resourceType === 'drive_folder' ||
      effectiveMime === 'application/vnd.google-apps.folder'
    ) {
      return {
        kind: 'iframe',
        embedUrl: `https://drive.google.com/embeddedfolderview?id=${encodeURIComponent(driveId)}#list`,
        externalUrl: rawUrl || `https://drive.google.com/drive/folders/${encodeURIComponent(driveId)}`,
        downloadUrl: '',
        isDrive: true,
        badge: getFileTypeBadge('application/vnd.google-apps.folder', rawUrl),
      };
    }

    if (
      parsedInfo.resourceType === 'google_doc' ||
      effectiveMime === 'application/vnd.google-apps.document'
    ) {
      return {
        kind: 'iframe',
        embedUrl: `https://docs.google.com/document/d/${encodeURIComponent(driveId)}/preview`,
        externalUrl: rawUrl || `https://docs.google.com/document/d/${encodeURIComponent(driveId)}/edit`,
        downloadUrl: `https://docs.google.com/document/d/${encodeURIComponent(driveId)}/export?format=pdf`,
        isDrive: true,
        badge: getFileTypeBadge('application/vnd.google-apps.document', rawUrl),
      };
    }

    if (
      parsedInfo.resourceType === 'google_sheet' ||
      effectiveMime === 'application/vnd.google-apps.spreadsheet'
    ) {
      return {
        kind: 'iframe',
        embedUrl: `https://docs.google.com/spreadsheets/d/${encodeURIComponent(driveId)}/preview`,
        externalUrl: rawUrl || `https://docs.google.com/spreadsheets/d/${encodeURIComponent(driveId)}/edit`,
        downloadUrl: `https://docs.google.com/spreadsheets/d/${encodeURIComponent(driveId)}/export?format=xlsx`,
        isDrive: true,
        badge: getFileTypeBadge('application/vnd.google-apps.spreadsheet', rawUrl),
      };
    }

    if (
      parsedInfo.resourceType === 'google_slide' ||
      effectiveMime === 'application/vnd.google-apps.presentation'
    ) {
      return {
        kind: 'iframe',
        embedUrl: `https://docs.google.com/presentation/d/${encodeURIComponent(driveId)}/preview`,
        externalUrl: rawUrl || `https://docs.google.com/presentation/d/${encodeURIComponent(driveId)}/edit`,
        downloadUrl: `https://docs.google.com/presentation/d/${encodeURIComponent(driveId)}/export/pdf`,
        isDrive: true,
        badge: getFileTypeBadge('application/vnd.google-apps.presentation', rawUrl),
      };
    }

    // Drive üzerindeki arşiv/binary dosyalar için önizleme yine /preview ile denenebilir ve direkt indirme sunulur
    return {
      kind: 'iframe',
      embedUrl: `https://drive.google.com/file/d/${encodeURIComponent(driveId)}/preview`,
      externalUrl: rawUrl || `https://drive.google.com/file/d/${encodeURIComponent(driveId)}/view`,
      downloadUrl: `https://drive.google.com/uc?export=download&id=${encodeURIComponent(driveId)}`,
      isDrive: true,
      badge,
    };
  }

  // 2. Doğrudan medya / arşiv / harici belge URL'leri
  const lowerUrl = rawUrl.toLowerCase();

  if (effectiveMime.startsWith('image/') || /\.(png|jpe?g|gif|webp|svg)(\?|$)/.test(lowerUrl)) {
    return {
      kind: 'image',
      embedUrl: rawUrl,
      externalUrl: rawUrl,
      downloadUrl: rawUrl,
      isDrive: false,
      badge,
    };
  }

  if (effectiveMime.startsWith('video/') || /\.(mp4|webm|mov)(\?|$)/.test(lowerUrl)) {
    return {
      kind: 'video',
      embedUrl: rawUrl,
      externalUrl: rawUrl,
      downloadUrl: rawUrl,
      isDrive: false,
      badge,
    };
  }

  if (effectiveMime.startsWith('audio/') || /\.(mp3|wav|ogg|m4a)(\?|$)/.test(lowerUrl)) {
    return {
      kind: 'audio',
      embedUrl: rawUrl,
      externalUrl: rawUrl,
      downloadUrl: rawUrl,
      isDrive: false,
      badge,
    };
  }

  if (
    effectiveMime.includes('zip') ||
    effectiveMime.includes('compressed') ||
    /\.(zip|rar|7z|tar|gz|ork|step|stp|stl)(\?|$)/.test(lowerUrl)
  ) {
    return {
      kind: 'download',
      embedUrl: '',
      externalUrl: rawUrl,
      downloadUrl: rawUrl,
      isDrive: false,
      badge,
    };
  }

  if (
    rawUrl.startsWith('https://') &&
    (effectiveMime.includes('wordprocessingml') ||
      effectiveMime.includes('spreadsheetml') ||
      effectiveMime.includes('presentationml') ||
      /\.(docx?|xlsx?|pptx?)(\?|$)/.test(lowerUrl))
  ) {
    return {
      kind: 'iframe',
      embedUrl: `https://docs.google.com/gview?embedded=true&url=${encodeURIComponent(rawUrl)}`,
      externalUrl: rawUrl,
      downloadUrl: rawUrl,
      isDrive: false,
      badge,
    };
  }

  return {
    kind: 'iframe',
    embedUrl: rawUrl,
    externalUrl: rawUrl,
    downloadUrl: rawUrl,
    isDrive: false,
    badge,
  };
}

function makeDocKey(doc) {
  return String(doc?.id || doc?.driveFileId || doc?.driveUrl || doc?.url || doc?.title || '').trim();
}

export function createDocumentViewerController({ paneEl, pillEl, backdropEl, onStateChange }) {
  const state = {
    mode: 'closed', // 'closed' | 'docked' | 'minimized' | 'fullscreen'
    activeKey: '',
    openDocs: [],
    zoom: 1,
    widthPx: 480,
  };

  try {
    const savedW = Number(globalThis.localStorage?.getItem(STORAGE_WIDTH_KEY));
    if (Number.isFinite(savedW) && savedW >= 360 && savedW <= 780) {
      state.widthPx = savedW;
    }
  } catch {
    // yoksay
  }

  let dragActive = false;

  function applyWidthCss() {
    document.documentElement.style.setProperty('--doc-pane-width', `${state.widthPx}px`);
  }

  function getActiveDoc() {
    return state.openDocs.find((d) => d._key === state.activeKey) ?? null;
  }

  function syncBodyMode() {
    if (state.mode === 'closed') {
      delete document.body.dataset.docViewer;
    } else {
      document.body.dataset.docViewer = state.mode;
    }
  }

  function notify() {
    onStateChange?.({
      mode: state.mode,
      activeDoc: getActiveDoc(),
      openDocs: state.openDocs,
    });
  }

  function renderPill() {
    const active = getActiveDoc();
    if (state.mode !== 'minimized' || !active) {
      pillEl.hidden = true;
      pillEl.replaceChildren();
      return;
    }

    const resolved = resolveDocumentPreview(active);
    pillEl.replaceChildren();

    const badge = el('span', 'doc-type-badge', resolved.badge.label);
    badge.dataset.tone = resolved.badge.tone;

    const titleBtn = el('button', 'doc-pill-title', active.title || 'Açık Belge');
    titleBtn.type = 'button';
    titleBtn.title = 'Zarfı yeniden aç';
    titleBtn.addEventListener('click', restore);

    const fsBtn = el('button', 'ghost-btn icon-only-btn');
    fsBtn.type = 'button';
    fsBtn.setAttribute('aria-label', 'Tam ekranda aç');
    fsBtn.title = 'Tam ekranda aç';
    fsBtn.append(icon('maximize', 'ui-icon'));
    fsBtn.addEventListener('click', () => {
      state.mode = 'fullscreen';
      renderAll();
    });

    const closeBtn = el('button', 'ghost-btn icon-only-btn');
    closeBtn.type = 'button';
    closeBtn.setAttribute('aria-label', 'Belgeyi kapat');
    closeBtn.append(icon('close', 'ui-icon'));
    closeBtn.addEventListener('click', close);

    pillEl.append(badge, titleBtn, fsBtn, closeBtn);
    pillEl.hidden = false;
  }

  function renderPane({ preserveStage = false } = {}) {
    const active = getActiveDoc();
    const isVisible = (state.mode === 'docked' || state.mode === 'fullscreen') && Boolean(active);

    if (!isVisible) {
      paneEl.hidden = true;
      if (backdropEl) backdropEl.hidden = true;
      if (state.mode === 'closed') {
        paneEl.replaceChildren();
      }
      return;
    }

    applyWidthCss();
    paneEl.hidden = false;
    if (backdropEl) {
      backdropEl.hidden = state.mode !== 'docked';
    }

    if (preserveStage && paneEl.dataset.renderedKey === active._key) {
      const fsBtn = paneEl.querySelector('[data-doc-action="fullscreen"]');
      if (fsBtn) {
        const isFs = state.mode === 'fullscreen';
        fsBtn.setAttribute('aria-label', isFs ? 'Yan zarfa dön' : 'Tam ekran yap');
        fsBtn.title = isFs ? 'Yan zarfa dön (Esc)' : 'Tam ekran yap';
        fsBtn.replaceChildren(icon(isFs ? 'minimize' : 'maximize', 'ui-icon'));
      }
      const footerNote = paneEl.querySelector('.doc-viewer-footer-note');
      if (footerNote) {
        const resolvedCur = resolveDocumentPreview(active);
        const sizeText = active.fileSizeBytes > 0 ? formatBytes(active.fileSizeBytes) : '';
        footerNote.textContent = [
          sizeText,
          state.mode === 'fullscreen'
            ? 'Tam ekran görünüm · Yan zarfa dönmek için Esc tuşuna veya sağ üst simgeye bas.'
            : resolvedCur.isDrive
              ? 'Önizleme açılmazsa Google oturumunun bu Drive dosyasına yetkili olduğundan emin ol.'
              : 'Sağ kenarda açıkken sol menüden diğer sayfalara geçebilirsin.',
        ]
          .filter(Boolean)
          .join(' · ');
      }
      return;
    }

    const resolved = resolveDocumentPreview(active);
    paneEl.dataset.renderedKey = active._key;
    paneEl.replaceChildren();

    // Sol sürüklenebilir genişlik tutamacı (yalnızca masaüstü zarf modunda görünür)
    const resizer = el('div', 'doc-viewer-resizer');
    resizer.setAttribute('role', 'separator');
    resizer.setAttribute('aria-orientation', 'vertical');
    resizer.setAttribute('aria-label', 'Belge paneli genişliğini ayarla');
    resizer.addEventListener('pointerdown', (e) => {
      if (state.mode !== 'docked') return;
      e.preventDefault();
      dragActive = true;
      document.body.dataset.resizingDoc = 'true';
      const onMove = (ev) => {
        if (!dragActive) return;
        const nextW = Math.min(780, Math.max(360, window.innerWidth - ev.clientX));
        state.widthPx = Math.round(nextW);
        applyWidthCss();
      };
      const onUp = () => {
        dragActive = false;
        delete document.body.dataset.resizingDoc;
        try {
          globalThis.localStorage?.setItem(STORAGE_WIDTH_KEY, String(state.widthPx));
        } catch {
          // yoksay
        }
        window.removeEventListener('pointermove', onMove);
        window.removeEventListener('pointerup', onUp);
      };
      window.addEventListener('pointermove', onMove);
      window.addEventListener('pointerup', onUp);
    });
    paneEl.append(resizer);

    // Üst Araç Çubuğu
    const header = el('div', 'doc-viewer-header');
    const titleBlock = el('div', 'doc-viewer-title-block');
    const topMeta = el('div', 'doc-viewer-meta-row');
    const typeBadge = el('span', 'doc-type-badge', resolved.badge.label);
    typeBadge.dataset.tone = resolved.badge.tone;
    topMeta.append(typeBadge);
    if (active.subtitle || active.folderPath) {
      topMeta.append(el('span', 'doc-viewer-sub', active.subtitle || active.folderPath));
    }
    titleBlock.append(topMeta, el('h2', 'doc-viewer-title', active.title || 'Belge Önizleme'));

    const controls = el('div', 'doc-viewer-controls');

    const fsBtn = el('button', 'ghost-btn icon-only-btn');
    fsBtn.type = 'button';
    fsBtn.dataset.docAction = 'fullscreen';
    const isFs = state.mode === 'fullscreen';
    fsBtn.setAttribute('aria-label', isFs ? 'Yan zarfa dön' : 'Tam ekran yap');
    fsBtn.title = isFs ? 'Yan zarfa dön (Esc)' : 'Tam ekran yap';
    fsBtn.append(icon(isFs ? 'minimize' : 'maximize', 'ui-icon'));
    fsBtn.addEventListener('click', toggleFullscreen);
    controls.append(fsBtn);

    const minBtn = el('button', 'ghost-btn icon-only-btn');
    minBtn.type = 'button';
    minBtn.setAttribute('aria-label', 'Zarfı küçült');
    minBtn.title = 'Sağ alt simgeye küçült';
    minBtn.append(icon('panelRight', 'ui-icon'));
    minBtn.addEventListener('click', minimize);
    controls.append(minBtn);

    if (resolved.kind === 'iframe') {
      const reloadBtn = el('button', 'ghost-btn icon-only-btn');
      reloadBtn.type = 'button';
      reloadBtn.setAttribute('aria-label', 'Belgeyi yenile');
      reloadBtn.title = 'Yenile';
      reloadBtn.append(icon('refresh', 'ui-icon'));
      reloadBtn.addEventListener('click', () => {
        const iframe = paneEl.querySelector('.doc-viewer-iframe');
        if (iframe) {
          iframe.src = resolved.embedUrl;
        }
      });
      controls.append(reloadBtn);
    }

    if (resolved.downloadUrl) {
      const dlLink = el('a', 'ghost-btn icon-only-btn');
      dlLink.href = resolved.downloadUrl;
      dlLink.target = '_blank';
      dlLink.rel = 'noopener noreferrer';
      dlLink.setAttribute('aria-label', 'Belgeyi indir');
      dlLink.title = 'İndir';
      dlLink.append(icon('download', 'ui-icon'));
      controls.append(dlLink);
    }

    if (resolved.externalUrl) {
      const extLink = el('a', 'ghost-btn icon-only-btn');
      extLink.href = resolved.externalUrl;
      extLink.target = '_blank';
      extLink.rel = 'noopener noreferrer';
      extLink.setAttribute('aria-label', 'Yeni sekmede aç');
      extLink.title = resolved.isDrive ? 'Drive’da aç' : 'Yeni sekmede aç';
      extLink.append(icon('external', 'ui-icon'));
      controls.append(extLink);
    }

    const closeBtn = el('button', 'ghost-btn icon-only-btn');
    closeBtn.type = 'button';
    closeBtn.setAttribute('aria-label', 'Belge önizleyiciyi kapat');
    closeBtn.title = 'Kapat';
    closeBtn.append(icon('close', 'ui-icon'));
    closeBtn.addEventListener('click', close);
    controls.append(closeBtn);

    header.append(titleBlock, controls);
    paneEl.append(header);

    // Açık Belgeler Sekme Şeridi
    if (state.openDocs.length > 1) {
      const tabStrip = el('div', 'doc-viewer-tabs');
      tabStrip.setAttribute('role', 'tablist');
      for (const tabDoc of state.openDocs) {
        const chip = el('div', 'doc-tab-chip');
        chip.dataset.active = String(tabDoc._key === state.activeKey);

        const selectBtn = el('button', 'doc-tab-btn', tabDoc.title || 'Belge');
        selectBtn.type = 'button';
        selectBtn.title = tabDoc.title;
        selectBtn.addEventListener('click', () => {
          state.activeKey = tabDoc._key;
          state.zoom = 1;
          renderAll();
        });

        const rmBtn = el('button', 'doc-tab-close', '×');
        rmBtn.type = 'button';
        rmBtn.setAttribute('aria-label', `${tabDoc.title} sekmesini kapat`);
        rmBtn.addEventListener('click', (e) => {
          e.stopPropagation();
          closeTab(tabDoc._key);
        });

        chip.append(selectBtn, rmBtn);
        tabStrip.append(chip);
      }
      paneEl.append(tabStrip);
    }

    // Önizleme Sahnesi
    const stage = el('div', 'doc-viewer-stage');

    if (resolved.kind === 'invalid') {
      const box = el('div', 'doc-fallback-card');
      box.append(el('strong', '', 'Belge açılamadı'), el('p', 'muted-copy', resolved.error));
      stage.append(box);
    } else if (resolved.kind === 'download') {
      const box = el('div', 'doc-fallback-card');
      const iconBox = el('div', 'doc-fallback-icon');
      iconBox.append(icon(resolved.badge.iconName || 'archive', 'ui-icon'));
      box.append(
        iconBox,
        el('strong', '', active.title || 'Arşiv / Paket Dosyası'),
        el(
          'p',
          'muted-copy',
          'Bu dosya biçimi (.zip / CAD / simülasyon paketi) tarayıcıda doğrudan görüntülenemez. Aşağıdan bilgisayarına indirebilirsin.',
        ),
      );
      const actRow = el('div', 'row-actions');
      if (resolved.downloadUrl) {
        const btn = el('a', 'primary-btn', 'Dosyayı indir');
        btn.href = resolved.downloadUrl;
        btn.target = '_blank';
        btn.rel = 'noopener noreferrer';
        actRow.append(btn);
      }
      if (resolved.externalUrl) {
        const ext = el('a', 'secondary-btn', 'Kaynağı aç →');
        ext.href = resolved.externalUrl;
        ext.target = '_blank';
        ext.rel = 'noopener noreferrer';
        actRow.append(ext);
      }
      box.append(actRow);
      stage.append(box);
    } else if (resolved.kind === 'image') {
      const imgBar = el('div', 'doc-image-toolbar');
      const zoomOut = el('button', 'secondary-btn compact-btn', '−');
      zoomOut.type = 'button';
      const zoomLbl = el('span', 'mono doc-zoom-label', `${Math.round(state.zoom * 100)}%`);
      const zoomIn = el('button', 'secondary-btn compact-btn', '+');
      zoomIn.type = 'button';
      const zoomReset = el('button', 'ghost-btn compact-btn', 'Sığdır');
      zoomReset.type = 'button';

      const imgWrap = el('div', 'doc-viewer-image-stage');
      const img = document.createElement('img');
      img.src = resolved.embedUrl;
      img.alt = active.title || 'Belge görseli';
      img.className = 'doc-viewer-image';
      const applyZoom = () => {
        zoomLbl.textContent = `${Math.round(state.zoom * 100)}%`;
        img.style.width = state.zoom === 1 ? '' : `${Math.round(state.zoom * 100)}%`;
        img.style.maxWidth = state.zoom === 1 ? '100%' : 'none';
      };
      zoomOut.addEventListener('click', () => {
        state.zoom = Math.max(0.4, Number((state.zoom - 0.2).toFixed(2)));
        applyZoom();
      });
      zoomIn.addEventListener('click', () => {
        state.zoom = Math.min(3, Number((state.zoom + 0.2).toFixed(2)));
        applyZoom();
      });
      zoomReset.addEventListener('click', () => {
        state.zoom = 1;
        applyZoom();
      });

      imgBar.append(zoomOut, zoomLbl, zoomIn, zoomReset);
      imgWrap.append(img);
      stage.append(imgBar, imgWrap);
    } else if (resolved.kind === 'video') {
      const wrap = el('div', 'doc-viewer-media-stage');
      const video = document.createElement('video');
      video.src = resolved.embedUrl;
      video.controls = true;
      video.preload = 'metadata';
      video.className = 'doc-viewer-video';
      wrap.append(video);
      stage.append(wrap);
    } else if (resolved.kind === 'audio') {
      const wrap = el('div', 'doc-viewer-media-stage');
      const audio = document.createElement('audio');
      audio.src = resolved.embedUrl;
      audio.controls = true;
      wrap.append(audio);
      stage.append(wrap);
    } else {
      const loader = el('div', 'doc-viewer-loading');
      loader.append(el('span', 'doc-spinner'), el('span', '', 'Belge yükleniyor…'));
      const iframe = document.createElement('iframe');
      iframe.className = 'doc-viewer-iframe';
      iframe.title = active.title || 'Belge önizleme';
      iframe.src = resolved.embedUrl;
      iframe.setAttribute('allow', 'autoplay; fullscreen');
      iframe.setAttribute('allowfullscreen', '');
      iframe.referrerPolicy = 'no-referrer-when-downgrade';

      const hideLoader = () => {
        loader.hidden = true;
      };
      iframe.addEventListener('load', hideLoader);
      setTimeout(hideLoader, 4500);

      stage.append(loader, iframe);
    }

    paneEl.append(stage);

    // Alt Bilgi Şeridi
    const footer = el('div', 'doc-viewer-footer');
    const sizeText = active.fileSizeBytes > 0 ? formatBytes(active.fileSizeBytes) : '';
    const leftInfo = el(
      'span',
      'doc-viewer-footer-note',
      [
        sizeText,
        state.mode === 'fullscreen'
          ? 'Tam ekran görünüm · Yan zarfa dönmek için Esc tuşuna veya sağ üst simgeye bas.'
          : resolved.isDrive
            ? 'Önizleme açılmazsa Google oturumunun bu Drive dosyasına yetkili olduğundan emin ol.'
            : 'Sağ kenarda açıkken sol menüden diğer sayfalara geçebilirsin.',
      ]
        .filter(Boolean)
        .join(' · '),
    );
    footer.append(leftInfo);
    paneEl.append(footer);
  }

  function renderAll(opts = {}) {
    syncBodyMode();
    renderPane(opts);
    renderPill();
    notify();
  }

  function open(doc, { fullscreen = false } = {}) {
    if (!doc) return;
    const key = makeDocKey(doc);
    if (!key) return;
    const normalized = { ...doc, _key: key };
    const existingIdx = state.openDocs.findIndex((d) => d._key === key);
    if (existingIdx >= 0) {
      state.openDocs[existingIdx] = normalized;
    } else {
      state.openDocs.push(normalized);
      if (state.openDocs.length > MAX_OPEN_TABS) {
        state.openDocs.shift();
      }
    }

    const sameActive = state.activeKey === key && (state.mode === 'docked' || state.mode === 'fullscreen');
    state.activeKey = key;
    if (!sameActive) state.zoom = 1;
    state.mode = fullscreen ? 'fullscreen' : 'docked';
    renderAll({ preserveStage: sameActive });
  }

  function closeTab(key) {
    const idx = state.openDocs.findIndex((d) => d._key === key);
    if (idx < 0) return;
    state.openDocs.splice(idx, 1);
    if (!state.openDocs.length) {
      close();
      return;
    }
    if (state.activeKey === key) {
      const next = state.openDocs[Math.max(0, idx - 1)] || state.openDocs[0];
      state.activeKey = next._key;
      state.zoom = 1;
    }
    renderAll();
  }

  function toggleFullscreen() {
    if (!getActiveDoc()) return;
    const isFs = state.mode === 'fullscreen';
    state.mode = isFs ? 'docked' : 'fullscreen';
    renderAll({ preserveStage: true });
  }

  function minimize() {
    if (!getActiveDoc()) return;
    state.mode = 'minimized';
    renderAll();
  }

  function restore() {
    if (!getActiveDoc()) return;
    state.mode = 'docked';
    renderAll();
  }

  function close() {
    state.mode = 'closed';
    state.activeKey = '';
    state.openDocs = [];
    state.zoom = 1;
    delete paneEl.dataset.renderedKey;
    renderAll();
  }

  function handleEscape() {
    if (state.mode === 'fullscreen') {
      state.mode = 'docked';
      renderAll({ preserveStage: true });
      return true;
    }
    if (state.mode === 'docked' && globalThis.innerWidth < 1180) {
      close();
      return true;
    }
    return false;
  }

  if (backdropEl) {
    backdropEl.addEventListener('click', () => {
      if (globalThis.innerWidth < 1180 && state.mode === 'docked') {
        minimize();
      }
    });
  }

  return {
    open,
    close,
    minimize,
    restore,
    toggleFullscreen,
    handleEscape,
    getState: () => ({ mode: state.mode, activeDoc: getActiveDoc(), openDocs: state.openDocs }),
  };
}
