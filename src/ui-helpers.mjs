// CORE Roket 2027 · Arayüz ve Durum Yardımcıları
// Durum etiketleri renk bağımsız, düz metin olarak da her zaman okunaklıdır.

export const SHARED_CATEGORIES = [
  { id: 'all', label: 'Tümü' },
  { id: 'announcement', label: 'Duyurular' },
  { id: 'calendar', label: 'Takvim' },
  { id: 'spec', label: 'Şartnameler' },
  { id: 'training', label: 'Eğitim' },
  { id: 'weekly_pdf', label: 'Haftalık PDF Arşivi' },
];

export const CATEGORY_LABELS = Object.fromEntries(
  SHARED_CATEGORIES.filter((c) => c.id !== 'all').map((c) => [c.id, c.label]),
);

export function computeTaskStatus(task, submission, todayIso = new Date().toISOString().slice(0, 10)) {
  if (submission) {
    return {
      code: 'submitted',
      label: 'Teslim edildi',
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
