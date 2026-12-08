// CORE Roket 2027 · Arayüz ve Durum Yardımcıları
// Durum etiketleri renk bağımsız, düz metin olarak da her zaman okunaklıdır.

export const SHARED_CATEGORIES = [
  { id: 'all', label: 'Tümü' },
  { id: 'announcement', label: 'Duyurular' },
  { id: 'milestone', label: 'Kilometre Taşları' },
  { id: 'calendar', label: 'Takvim' },
  { id: 'meeting', label: 'Toplantılar' },
  { id: 'spec', label: 'Şartnameler' },
  { id: 'training', label: 'Eğitim' },
  { id: 'weekly_pdf', label: 'Haftalık PDF Arşivi' },
];

export const CATEGORY_LABELS = Object.fromEntries(
  SHARED_CATEGORIES.filter((c) => c.id !== 'all').map((c) => [c.id, c.label]),
);

export const DOC_CATEGORIES = [
  { id: 'all', label: 'Tümü' },
  { id: 'spec', label: 'Şartname' },
  { id: 'annex', label: 'Ekler (EK-1..14)' },
  { id: 'template', label: 'Rapor Şablonları' },
  { id: 'past_report', label: 'Geçmiş Raporlar' },
  { id: 'training', label: 'Eğitim & Kaynaklar' },
  { id: 'general', label: 'Genel Bilgilendirme' },
  { id: 'weekly', label: 'Haftalık Arşiv' },
  { id: 'sponsor', label: 'Sponsorluk & Tanıtım' },
  { id: 'feedback', label: 'Geri Bildirim' },
  { id: 'other', label: 'Diğer' },
];

export const DRIVE_ROOT_FOLDERS = [
  '01 - Genel Bilgilendirme',
  '02 - Şartnameler ve Raporlar',
  '03 - Eğitim ve Kaynaklar',
  '04 - Haftalık Görevlendirmeler',
  '05 - Alt Ekip Çalışma Alanları',
  '06 - Kişisel Görev Teslimleri',
  '07 - Takım İçi Geri Bildirim',
];

export const DOC_CATEGORY_LABELS = Object.fromEntries(
  DOC_CATEGORIES.filter((c) => c.id !== 'all').map((c) => [c.id, c.label]),
);

export function extractDriveResourceInfo(rawUrl) {
  const url = String(rawUrl ?? '').trim();
  if (!url) {
    return { driveFileId: '', resourceType: 'unknown', guessedMimeType: 'application/pdf', canonicalUrl: '' };
  }

  const folderMatch = /drive\.google\.com\/drive\/(?:u\/\d+\/)?folders\/([A-Za-z0-9_-]{8,})/i.exec(url);
  if (folderMatch) {
    const id = folderMatch[1];
    return {
      driveFileId: id,
      resourceType: 'drive_folder',
      guessedMimeType: 'application/vnd.google-apps.folder',
      canonicalUrl: `https://drive.google.com/drive/folders/${id}`,
    };
  }

  const docMatch = /docs\.google\.com\/document\/(?:u\/\d+\/)?d\/([A-Za-z0-9_-]{8,})/i.exec(url);
  if (docMatch) {
    const id = docMatch[1];
    return {
      driveFileId: id,
      resourceType: 'google_doc',
      guessedMimeType: 'application/vnd.google-apps.document',
      canonicalUrl: `https://docs.google.com/document/d/${id}/edit`,
    };
  }

  const sheetMatch = /docs\.google\.com\/spreadsheets\/(?:u\/\d+\/)?d\/([A-Za-z0-9_-]{8,})/i.exec(url);
  if (sheetMatch) {
    const id = sheetMatch[1];
    return {
      driveFileId: id,
      resourceType: 'google_sheet',
      guessedMimeType: 'application/vnd.google-apps.spreadsheet',
      canonicalUrl: `https://docs.google.com/spreadsheets/d/${id}/edit`,
    };
  }

  const slideMatch = /docs\.google\.com\/presentation\/(?:u\/\d+\/)?d\/([A-Za-z0-9_-]{8,})/i.exec(url);
  if (slideMatch) {
    const id = slideMatch[1];
    return {
      driveFileId: id,
      resourceType: 'google_slide',
      guessedMimeType: 'application/vnd.google-apps.presentation',
      canonicalUrl: `https://docs.google.com/presentation/d/${id}/edit`,
    };
  }

  const fileMatch = /drive\.google\.com\/file\/d\/([A-Za-z0-9_-]{8,})/i.exec(url);
  if (fileMatch) {
    const id = fileMatch[1];
    return {
      driveFileId: id,
      resourceType: 'drive_file',
      guessedMimeType: 'application/pdf',
      canonicalUrl: `https://drive.google.com/file/d/${id}/view`,
    };
  }

  const openMatch = /drive\.google\.com\/(?:open|uc)\?[^#]*\bid=([A-Za-z0-9_-]{8,})/i.exec(url);
  if (openMatch) {
    const id = openMatch[1];
    return {
      driveFileId: id,
      resourceType: 'drive_file',
      guessedMimeType: 'application/pdf',
      canonicalUrl: `https://drive.google.com/file/d/${id}/view`,
    };
  }

  const lower = url.toLowerCase();
  let guessedMimeType = 'application/pdf';
  if (/\.docx(\?|$)/i.test(lower)) guessedMimeType = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
  else if (/\.xlsx(\?|$)/i.test(lower)) guessedMimeType = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
  else if (/\.pptx(\?|$)/i.test(lower)) guessedMimeType = 'application/vnd.openxmlformats-officedocument.presentationml.presentation';
  else if (/\.(png|jpg|jpeg|webp|gif|svg)(\?|$)/i.test(lower)) guessedMimeType = 'image/png';
  else if (/\.zip(\?|$)/i.test(lower)) guessedMimeType = 'application/x-zip-compressed';
  else if (/\.(mp4|webm|mov)(\?|$)/i.test(lower)) guessedMimeType = 'video/mp4';

  return {
    driveFileId: '',
    resourceType: 'external',
    guessedMimeType,
    canonicalUrl: url,
  };
}

export function getFileTypeBadge(mimeType = '', url = '') {
  const m = String(mimeType || '').toLowerCase();
  const u = String(url || '').toLowerCase();
  if (m === 'application/vnd.google-apps.folder' || u.includes('/drive/folders/')) {
    return { label: 'KLASÖR', tone: 'folder', iconName: 'folderOpen' };
  }
  if (m === 'application/vnd.google-apps.spreadsheet' || m.includes('spreadsheet') || /\.(xlsx|xls|csv)(\?|$)/.test(u)) {
    return { label: 'E-TABLO', tone: 'sheet', iconName: 'table' };
  }
  if (m === 'application/vnd.google-apps.presentation' || m.includes('presentation') || /\.(pptx|ppt)(\?|$)/.test(u)) {
    return { label: 'SUNUM', tone: 'slide', iconName: 'fileText' };
  }
  if (m.includes('wordprocessingml') || m === 'application/msword' || m === 'application/vnd.google-apps.document' || /\.(docx|doc)(\?|$)/.test(u)) {
    return { label: 'DOCX', tone: 'doc', iconName: 'fileText' };
  }
  if (m.startsWith('image/') || /\.(png|jpg|jpeg|webp|gif|svg)(\?|$)/.test(u)) {
    return { label: 'GÖRSEL', tone: 'image', iconName: 'image' };
  }
  if (m.startsWith('video/') || /\.(mp4|webm|mov)(\?|$)/.test(u)) {
    return { label: 'VİDEO', tone: 'video', iconName: 'video' };
  }
  if (m.includes('zip') || m.includes('compressed') || m.includes('tar') || /\.(zip|rar|7z|ork|step|stl)(\?|$)/.test(u)) {
    return { label: 'ZIP', tone: 'archive', iconName: 'archive' };
  }
  if (m === 'application/pdf' || /\.pdf(\?|$)/.test(u)) {
    return { label: 'PDF', tone: 'pdf', iconName: 'fileText' };
  }
  return { label: 'BELGE', tone: 'other', iconName: 'fileText' };
}

export const PRIORITY_META = {
  high: { code: 'high', label: 'Yüksek', tone: 'high' },
  normal: { code: 'normal', label: 'Normal', tone: 'normal' },
  low: { code: 'low', label: 'Düşük', tone: 'low' },
};

export const SUBTEAM_OPTIONS = [
  'Genel',
  'Yönetim',
  'PCB',
  'Arayüz',
  'Analiz',
  'Çizim',
  'Özgün Ayrılma',
  'Simülasyon',
  'Haberleşme',
  'Bilimsel Görev',
];

export function computeTaskStatus(task, submission, todayIso = new Date().toISOString().slice(0, 10)) {
  if (submission?.reviewStatus === 'approved') {
    return {
      code: 'approved',
      label: 'Onaylandı',
      tone: 'approved',
    };
  }
  if (submission?.reviewStatus === 'revision_requested') {
    return {
      code: 'revision_requested',
      label: 'Revizyon istendi',
      tone: 'revision',
    };
  }
  if (submission) {
    return {
      code: 'submitted',
      label: 'İncelemede',
      tone: 'submitted',
    };
  }
  if (task.dueDate && task.dueDate < todayIso) {
    return {
      code: 'overdue',
      label: 'Gecikti · Bekliyor',
      tone: 'overdue',
    };
  }
  return {
    code: 'pending',
    label: 'Bekliyor',
    tone: 'pending',
  };
}

export function computeCountdown(isoDate, todayIso = new Date().toISOString().slice(0, 10)) {
  if (!isoDate) return null;
  const target = new Date(`${String(isoDate).slice(0, 10)}T00:00:00Z`);
  const today = new Date(`${String(todayIso).slice(0, 10)}T00:00:00Z`);
  if (Number.isNaN(target.getTime()) || Number.isNaN(today.getTime())) return null;

  const daysDiff = Math.round((target.getTime() - today.getTime()) / 86_400_000);
  if (daysDiff < 0) {
    return { daysDiff, label: `${Math.abs(daysDiff)} gün geçti`, tone: 'overdue' };
  }
  if (daysDiff === 0) {
    return { daysDiff, label: 'Bugün son', tone: 'urgent' };
  }
  if (daysDiff === 1) {
    return { daysDiff, label: 'Yarın son', tone: 'soon' };
  }
  if (daysDiff <= 3) {
    return { daysDiff, label: `${daysDiff} gün kaldı`, tone: 'soon' };
  }
  return { daysDiff, label: `${daysDiff} gün kaldı`, tone: 'calm' };
}

export function extractDriveFolderId(rawInput) {
  const value = String(rawInput ?? '').trim();
  if (!value) return '';
  const folderPathMatch = /\/folders\/([A-Za-z0-9_-]{8,})/i.exec(value);
  if (folderPathMatch) return folderPathMatch[1];
  const idParamMatch = /[?&]id=([A-Za-z0-9_-]{8,})/i.exec(value);
  if (idParamMatch) return idParamMatch[1];
  return value.replace(/[^A-Za-z0-9_-]/g, '').length === value.length ? value : value;
}

export function getInitials(name) {
  const words = String(name ?? '')
    .trim()
    .split(/\s+/)
    .filter((w) => w && !w.startsWith('('));
  if (!words.length) return 'CR';
  if (words.length === 1) return words[0].slice(0, 2).toUpperCase();
  return `${words[0][0] ?? ''}${words[words.length - 1][0] ?? ''}`.toUpperCase();
}

export function getSubteamTone(subteam) {
  const key = String(subteam ?? '').toLowerCase();
  if (key.includes('pcb') || key.includes('aviyonik')) return 'teal';
  if (key.includes('haberleşme')) return 'sky';
  if (key.includes('arayüz')) return 'indigo';
  if (key.includes('analiz') || key.includes('itki')) return 'amber';
  if (key.includes('çizim') || key.includes('yapısal')) return 'slate';
  if (key.includes('ayrılma') || key.includes('kurtarma')) return 'emerald';
  if (key.includes('simülasyon') || key.includes('aero')) return 'sky';
  if (key.includes('bilimsel') || key.includes('faydalı')) return 'amber';
  if (key.includes('yönetim')) return 'indigo';
  return 'neutral';
}

const TR_MONTHS_SHORT = [
  'Ocak', 'Şubat', 'Mart', 'Nisan', 'Mayıs', 'Haziran',
  'Temmuz', 'Ağustos', 'Eylül', 'Ekim', 'Kasım', 'Aralık',
];

export function formatShortDate(isoDate) {
  if (!isoDate) return '';
  const parts = String(isoDate).slice(0, 10).split('-').map(Number);
  if (parts.length !== 3 || parts.some(Number.isNaN)) return isoDate;
  const [, month, day] = parts;
  const monthName = TR_MONTHS_SHORT[month - 1] ?? '';
  return `${day} ${monthName}`;
}

export function formatDateTimeShort(isoTimestamp) {
  if (!isoTimestamp) return '';
  const date = new Date(isoTimestamp);
  if (Number.isNaN(date.getTime())) return '';
  const day = date.getDate();
  const month = TR_MONTHS_SHORT[date.getMonth()] ?? '';
  const hh = String(date.getHours()).padStart(2, '0');
  const mm = String(date.getMinutes()).padStart(2, '0');
  return `${day} ${month} ${hh}:${mm}`;
}

export function formatBytes(bytes) {
  const n = Number(bytes ?? 0);
  if (!Number.isFinite(n) || n <= 0) return '0 B';
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / (1024 * 1024)).toFixed(2)} MB`;
}

function getIsoWeekInfo(date) {
  const d = new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()));
  const dayNum = d.getUTCDay() || 7;
  d.setUTCDate(d.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
  const weekNo = Math.ceil((((d - yearStart) / 86_400_000) + 1) / 7);
  const monday = new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()));
  monday.setUTCDate(monday.getUTCDate() - ((monday.getUTCDay() || 7) - 1));
  const sunday = new Date(monday);
  sunday.setUTCDate(monday.getUTCDate() + 6);
  const friday = new Date(monday);
  friday.setUTCDate(monday.getUTCDate() + 4);
  const range = monday.getUTCMonth() === sunday.getUTCMonth()
    ? `${monday.getUTCDate()}–${sunday.getUTCDate()} ${TR_MONTHS_SHORT[sunday.getUTCMonth()]}`
    : `${monday.getUTCDate()} ${TR_MONTHS_SHORT[monday.getUTCMonth()]}–${sunday.getUTCDate()} ${TR_MONTHS_SHORT[sunday.getUTCMonth()]}`;
  return {
    weekCode: `${d.getUTCFullYear()}-W${String(weekNo).padStart(2, '0')}`,
    range,
    fridayIso: friday.toISOString().slice(0, 10),
  };
}

export function getWeekPresets(referenceDate = new Date()) {
  const thisInfo = getIsoWeekInfo(referenceDate);
  const nextDate = new Date(referenceDate);
  nextDate.setDate(nextDate.getDate() + 7);
  const nextInfo = getIsoWeekInfo(nextDate);
  return [
    {
      id: 'this',
      buttonLabel: 'Bu hafta',
      weekCode: thisInfo.weekCode,
      weekLabel: `Bu hafta · ${thisInfo.range}`,
      dueDate: thisInfo.fridayIso,
    },
    {
      id: 'next',
      buttonLabel: 'Gelecek hafta',
      weekCode: nextInfo.weekCode,
      weekLabel: `Gelecek hafta · ${nextInfo.range}`,
      dueDate: nextInfo.fridayIso,
    },
  ];
}

export function parseResourceLines(rawText) {
  if (!rawText || !rawText.trim()) return [];
  return rawText
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => {
      const pipeIdx = line.indexOf('|');
      if (pipeIdx > 0) {
        const title = line.slice(0, pipeIdx).trim();
        const url = line.slice(pipeIdx + 1).trim();
        return { title, url };
      }
      return { title: 'İlgili kaynak', url: line };
    })
    .filter((item) => /^https?:\/\//i.test(item.url));
}

export function serializeResourceLines(links = []) {
  if (!Array.isArray(links) || !links.length) return '';
  return links.map((item) => `${item.title || 'Kaynak'} | ${item.url}`).join('\n');
}

export function parseLinesList(rawText) {
  if (!rawText || !rawText.trim()) return [];
  return rawText
    .split(/\r?\n/)
    .map((line) => line.replace(/^[-*•]\s*/, '').trim())
    .filter(Boolean);
}

export function serializeLinesList(items = []) {
  if (!Array.isArray(items) || !items.length) return '';
  return items.join('\n');
}

function escapeCsvCell(value) {
  const str = String(value ?? '');
  if (/[",\r\n;]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function buildSubmissionsCsv(rows = []) {
  const header = ['Kod', 'Üye', 'Alt Ekip', 'Görev', 'Hafta', 'Son Tarih', 'Durum', 'Sürüm', 'Dosya Adı', 'Boyut', 'Teslim Tarihi', 'Üye Notu', 'İnceleme Notu', 'Drive Bağlantısı'];
  const lines = [header.map(escapeCsvCell).join(',')];
  for (const row of rows) {
    lines.push(
      [
        row.task?.taskCode || '',
        row.member?.displayName || 'Üye',
        row.member?.subteam || 'Genel',
        row.task?.title || '',
        row.task?.weekCode || '',
        row.task?.dueDate || '',
        row.statusInfo?.label || '',
        row.submission ? `v${row.submission.versionNumber || 1}` : '',
        row.submission?.fileName || '',
        row.submission ? formatBytes(row.submission.fileSizeBytes) : '',
        row.submission ? formatDateTimeShort(row.submission.submittedAt) : '',
        row.submission?.memberNote || '',
        row.submission?.reviewNote || '',
        row.submission?.driveWebUrl || '',
      ]
        .map(escapeCsvCell)
        .join(','),
    );
  }
  return `\uFEFF${lines.join('\r\n')}\r\n`;
}

export const GATE_META = [
  { id: 'otr', label: 'ÖTR · Ön Tasarım', shortLabel: 'ÖTR' },
  { id: 'ktr', label: 'KTR · Kritik Tasarım', shortLabel: 'KTR' },
  { id: 'ahr', label: 'AHR · Atışa Hazırlık', shortLabel: 'AHR' },
  { id: 'field', label: 'Saha Emniyet', shortLabel: 'Saha' },
];

export const GATE_STATUS_META = {
  not_started: { label: 'Başlanmadı', tone: 'pending' },
  in_progress: { label: 'Sürüyor', tone: 'submitted' },
  verified: { label: 'Doğrulandı', tone: 'approved' },
};

export const PROCUREMENT_STATUS_META = {
  planned: { label: 'Planlandı', tone: 'pending' },
  ordered: { label: 'Sipariş edildi', tone: 'submitted' },
  received: { label: 'Teslim alındı', tone: 'approved' },
  manufactured: { label: 'Üretildi', tone: 'approved' },
};

export const TEST_RESULT_META = {
  planned: { label: 'Planlandı', tone: 'pending' },
  passed: { label: 'Başarılı', tone: 'approved' },
  partial: { label: 'Kısmi', tone: 'revision' },
  failed: { label: 'Başarısız', tone: 'overdue' },
};

export const RISK_STATUS_META = {
  open: { label: 'Açık Risk', tone: 'overdue' },
  mitigated: { label: 'Azaltıldı', tone: 'submitted' },
  closed: { label: 'Kapatıldı', tone: 'approved' },
};

export const ONBOARDING_STEPS = [
  {
    key: 'drive_folder_bound',
    title: 'Kişisel Drive teslim klasörünü bağla',
    detail: 'Görevlerim ekranından sana atanan Google Drive klasörünü Picker ile doğrula.',
  },
  {
    key: 'read_competition_spec',
    title: '2027 Yarışma Teknik Şartnamesini incele',
    detail: 'Ortak Alan → Şartnameler sekmesinden güncel teknik kuralları ve irtifa hedeflerini oku.',
  },
  {
    key: 'review_otr_gates',
    title: 'ÖTR / KTR aşama kapılarını gözden geçir',
    detail: 'Kapılar ekranında kendi alt ekibinin sorumlu olduğu rapor maddelerini kontrol et.',
  },
  {
    key: 'first_task_delivered',
    title: 'İlk haftalık görev teslimini gerçekleştir',
    detail: 'Görevlerim üzerinden en az bir görev için Drive’a doğrulanmış dosya yükle.',
  },
  {
    key: 'workshop_safety_ack',
    title: 'Atölye ve test sahası güvenlik kurallarını onayla',
    detail: 'Kompozit, lehim ve piroteknik çalışma kurallarını okuyup alt ekip liderinle teyitleş.',
  },
];

export function generateTaskCodePrefix(subteam) {
  const clean = String(subteam || 'COR')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/ı/g, 'I')
    .replace(/[^A-Za-z0-9]/g, '')
    .toUpperCase();
  return (clean.slice(0, 3) || 'COR').padEnd(3, 'X');
}

export function groupMemberTasks(tasks, getSubmissionFn, currentWeekCode = '') {
  const groups = [
    { id: 'urgent', label: 'Acil · Revizyon ve Öncelikli', items: [] },
    { id: 'current', label: 'Bu Hafta', items: [] },
    { id: 'upcoming', label: 'Yaklaşan ve Diğer Haftalar', items: [] },
    { id: 'completed', label: 'Tamamlananlar ve İncelemedekiler', items: [] },
  ];

  for (const task of tasks) {
    const sub = getSubmissionFn(task.id);
    const st = computeTaskStatus(task, sub);
    if (st.code === 'approved' || st.code === 'submitted') {
      groups[3].items.push(task);
    } else if (st.code === 'revision_requested' || st.code === 'overdue' || task.priority === 'high') {
      groups[0].items.push(task);
    } else if (!currentWeekCode || task.weekCode === currentWeekCode) {
      groups[1].items.push(task);
    } else {
      groups[2].items.push(task);
    }
  }
  return groups.filter((g) => g.items.length > 0);
}

export function computeRiskLevel(likelihood, impact) {
  const score = Number(likelihood || 1) * Number(impact || 1);
  if (score >= 15) return { score, label: `Kritik (${score})`, tone: 'overdue' };
  if (score >= 8) return { score, label: `Orta (${score})`, tone: 'revision' };
  return { score, label: `Düşük (${score})`, tone: 'approved' };
}

export function buildMonthGrid(year, monthIndex) {
  const firstDay = new Date(Date.UTC(year, monthIndex, 1));
  const startOffset = (firstDay.getUTCDay() || 7) - 1; // Pazartesi = 0
  const daysInMonth = new Date(Date.UTC(year, monthIndex + 1, 0)).getUTCDate();
  const cells = [];
  for (let i = 0; i < startOffset; i += 1) {
    cells.push({ empty: true });
  }
  for (let day = 1; day <= daysInMonth; day += 1) {
    const iso = `${year}-${String(monthIndex + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    cells.push({ empty: false, day, iso });
  }
  while (cells.length % 7 !== 0) {
    cells.push({ empty: true });
  }
  return cells;
}

export function parseChecklistLines(rawText) {
  if (!rawText || !rawText.trim()) return [];
  return rawText
    .split(/\r?\n/)
    .map((line) => line.replace(/^[-*\[\]x\s•]+/i, '').trim())
    .filter(Boolean)
    .map((text, idx) => ({ id: `chk_${idx + 1}`, text, checked: false }));
}

export function serializeChecklistLines(items = []) {
  if (!Array.isArray(items) || !items.length) return '';
  return items.map((item) => item.text || '').filter(Boolean).join('\n');
}

export function buildBomCsv(items = []) {
  const header = ['Alt Sistem', 'Parça Adı', 'Tip', 'Adet', 'Birim Kütle (g)', 'Toplam Kütle (g)', 'Birim Maliyet (TRY)', 'Toplam Maliyet (TRY)', 'Tedarik Durumu', 'Revizyon', 'Not'];
  const lines = [header.map(escapeCsvCell).join(',')];
  for (const item of items) {
    const qty = Number(item.quantity || 0);
    const mass = Number(item.unitMassG || 0);
    const cost = Number(item.unitCostTry || 0);
    lines.push(
      [
        item.subsystem || 'Genel',
        item.partName || '',
        item.partType === 'srad' ? 'Özgün (SRAD)' : 'Hazır (COTS)',
        qty,
        mass.toFixed(1),
        (qty * mass).toFixed(1),
        cost.toFixed(2),
        (qty * cost).toFixed(2),
        PROCUREMENT_STATUS_META[item.procurementStatus]?.label || item.procurementStatus,
        item.revision || 'Rev A',
        item.notes || '',
      ]
        .map(escapeCsvCell)
        .join(','),
    );
  }
  return `\uFEFF${lines.join('\r\n')}\r\n`;
}

export function sortDriveDocuments(docs = []) {
  return [...docs].sort(
    (a, b) => Number(Boolean(b.pinned)) - Number(Boolean(a.pinned))
      || Number(a.sortOrder ?? 100) - Number(b.sortOrder ?? 100)
      || String(a.title || '').localeCompare(String(b.title || ''), 'tr', { numeric: true }),
  );
}

export function parseFolderSegments(folderPath = '') {
  const segments = String(folderPath || '')
    .split('/')
    .map((s) => s.trim())
    .filter(Boolean);
  return segments.length ? segments : ['Genel'];
}

export function buildDocumentFolderTree(docs = [], { baseFolders = [] } = {}) {
  const byPath = new Map();
  const roots = [];

  function ensureFolderSegments(segments) {
    let currentList = roots;
    let currentPath = '';
    let targetNode = null;

    segments.forEach((seg, idx) => {
      currentPath = idx === 0 ? seg : `${currentPath} / ${seg}`;
      let node = byPath.get(currentPath);
      if (!node) {
        node = {
          path: currentPath,
          name: seg,
          depth: idx,
          directDocs: [],
          children: [],
          totalCount: 0,
        };
        byPath.set(currentPath, node);
        currentList.push(node);
      }
      targetNode = node;
      currentList = node.children;
    });

    return targetNode;
  }

  for (const basePath of baseFolders) {
    const clean = String(basePath || '').trim();
    if (!clean) continue;
    ensureFolderSegments(parseFolderSegments(clean));
  }

  for (const doc of docs) {
    const targetNode = ensureFolderSegments(parseFolderSegments(doc.folderPath));
    if (targetNode) {
      targetNode.directDocs.push(doc);
    }
  }

  function finalizeNode(node) {
    node.directDocs = sortDriveDocuments(node.directDocs);
    node.children.sort((a, b) => a.name.localeCompare(b.name, 'tr', { numeric: true }));
    let sum = node.directDocs.length;
    for (const child of node.children) {
      sum += finalizeNode(child);
    }
    node.totalCount = sum;
    return sum;
  }

  roots.sort((a, b) => a.name.localeCompare(b.name, 'tr', { numeric: true }));
  for (const r of roots) {
    finalizeNode(r);
  }

  return { roots, byPath };
}

export function collectNodeDocs(node) {
  if (!node) return [];
  const acc = [...node.directDocs];
  for (const child of node.children) {
    acc.push(...collectNodeDocs(child));
  }
  return sortDriveDocuments(acc);
}

export function filterDocumentsBySelection(
  docs = [],
  { selectedFolder = '__root__', gateFilter = 'all', query = '', baseFolders = [] } = {},
) {
  const q = String(query || '').trim().toLowerCase();
  const gate = gateFilter || 'all';

  const scopedDocs = docs.filter((d) => {
    if (gate !== 'all' && !(d.gateTags || []).includes(gate)) return false;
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

  const isSearching = Boolean(q) || gate !== 'all';
  const tree = buildDocumentFolderTree(scopedDocs, {
    baseFolders: isSearching ? [] : baseFolders,
  });

  if (isSearching) {
    return {
      scopedDocs,
      tree,
      isSearching: true,
      activeNode: null,
      subfolders: [],
      visibleDocs: sortDriveDocuments(scopedDocs),
    };
  }

  if (selectedFolder === '__pinned__') {
    return {
      scopedDocs,
      tree,
      isSearching: false,
      activeNode: null,
      subfolders: [],
      visibleDocs: sortDriveDocuments(scopedDocs.filter((d) => d.pinned)),
    };
  }

  if (selectedFolder === '__all__') {
    return {
      scopedDocs,
      tree,
      isSearching: false,
      activeNode: null,
      subfolders: [],
      visibleDocs: sortDriveDocuments(scopedDocs),
    };
  }

  if (selectedFolder === '__root__' || !tree.byPath.has(selectedFolder)) {
    return {
      scopedDocs,
      tree,
      isSearching: false,
      activeNode: null,
      subfolders: tree.roots,
      visibleDocs: sortDriveDocuments(scopedDocs.filter((d) => d.pinned)),
    };
  }

  const activeNode = tree.byPath.get(selectedFolder);
  const visibleDocs = activeNode.directDocs.length > 0
    ? activeNode.directDocs
    : collectNodeDocs(activeNode);

  return {
    scopedDocs,
    tree,
    isSearching: false,
    activeNode,
    subfolders: activeNode.children,
    visibleDocs,
  };
}
