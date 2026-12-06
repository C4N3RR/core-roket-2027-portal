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

export const PRIORITY_META = {
  high: { code: 'high', label: 'Yüksek', tone: 'high' },
  normal: { code: 'normal', label: 'Normal', tone: 'normal' },
  low: { code: 'low', label: 'Düşük', tone: 'low' },
};

export const SUBTEAM_OPTIONS = [
  'Genel',
  'Aviyonik',
  'İtki',
  'Yapısal',
  'Kurtarma',
  'Aerodinamik',
  'Faydalı Yük',
  'Yönetim',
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
  if (key.includes('aviyonik')) return 'teal';
  if (key.includes('itki')) return 'amber';
  if (key.includes('yapısal')) return 'slate';
  if (key.includes('kurtarma')) return 'emerald';
  if (key.includes('aero')) return 'sky';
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
  const header = ['Üye', 'Alt Ekip', 'Görev', 'Hafta', 'Son Tarih', 'Durum', 'Dosya Adı', 'Boyut', 'Teslim Tarihi', 'Üye Notu', 'İnceleme Notu', 'Drive Bağlantısı'];
  const lines = [header.map(escapeCsvCell).join(',')];
  for (const row of rows) {
    lines.push(
      [
        row.member?.displayName || 'Üye',
        row.member?.subteam || 'Genel',
        row.task?.title || '',
        row.task?.weekCode || '',
        row.task?.dueDate || '',
        row.statusInfo?.label || '',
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
