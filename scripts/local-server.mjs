// CORE Roket 2027 · Yerel Doğrulama ve Geliştirme Sunucusu (http://localhost:4173)
// - Supabase RLS ve RPC kurallarının birebir aynısını her HTTP isteğinde sunucu tarafında uygular.
// - local/portal.local.json mevcutsa (gitignore altındadır) gerçek Google OAuth + Picker kişisel test
//   klasörü akışını çalıştırır; gerçek takım Drive'ına asla dokunmaz ve kimseye bildirim göndermez.
// - Yerel doğrulama profilleri için bellek içi Drive v3 protokol simülatörü barındırır.

import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import crypto from 'node:crypto';

const ROOT_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const LOCAL_CONFIG_PATH = path.join(ROOT_DIR, 'local', 'portal.local.json');

const STATIC_FILES = new Map([
  ['/', ['index.html', 'text/html; charset=utf-8']],
  ['/index.html', ['index.html', 'text/html; charset=utf-8']],
  ['/404.html', ['404.html', 'text/html; charset=utf-8']],
  ['/assets/styles.css', ['assets/styles.css', 'text/css; charset=utf-8']],
  ['/assets/favicon.svg', ['assets/favicon.svg', 'image/svg+xml']],
  ['/assets/brand/core-logo.png', ['assets/brand/core-logo.png', 'image/png']],
  ['/assets/brand/core-emblem.png', ['assets/brand/core-emblem.png', 'image/png']],
  ['/src/main.mjs', ['src/main.mjs', 'text/javascript; charset=utf-8']],
  ['/src/backend.mjs', ['src/backend.mjs', 'text/javascript; charset=utf-8']],
  ['/src/drive.mjs', ['src/drive.mjs', 'text/javascript; charset=utf-8']],
  ['/src/ui-helpers.mjs', ['src/ui-helpers.mjs', 'text/javascript; charset=utf-8']],
  ['/src/icons.mjs', ['src/icons.mjs', 'text/javascript; charset=utf-8']],
  ['/src/views-drawer-palette.mjs', ['src/views-drawer-palette.mjs', 'text/javascript; charset=utf-8']],
  ['/src/views-engineering.mjs', ['src/views-engineering.mjs', 'text/javascript; charset=utf-8']],
  ['/src/doc-viewer.mjs', ['src/doc-viewer.mjs', 'text/javascript; charset=utf-8']],
  ['/src/views-documents.mjs', ['src/views-documents.mjs', 'text/javascript; charset=utf-8']],
]);

async function loadOptionalSandboxConfig() {
  try {
    const raw = await readFile(LOCAL_CONFIG_PATH, 'utf8');
    const parsed = JSON.parse(raw);
    if (parsed?.clientId && parsed?.projectNumber && parsed?.pickerKey && parsed?.folderId) {
      return parsed;
    }
  } catch {
    // Yerel Google test dosyası yoksa yalnızca sentetik yerel profillerle çalışır
  }
  return null;
}

function parseMultipartUpload(buffer, contentType) {
  const match = /boundary=([^\s;]+)/i.exec(contentType || '');
  if (!match) {
    throw new Error('Multipart sınırı bulunamadı.');
  }
  const boundary = `--${match[1]}`;
  const text = buffer.toString('latin1');
  const parts = text.split(boundary).slice(1, -1);
  if (parts.length < 2) {
    throw new Error('Eksik multipart gövdesi.');
  }

  const metaPart = parts[0];
  const metaSplit = metaPart.indexOf('\r\n\r\n');
  const metaJson = Buffer.from(metaPart.slice(metaSplit + 4).replace(/\r\n$/, ''), 'latin1').toString('utf8');
  const metadata = JSON.parse(metaJson);

  const mediaPart = parts[1];
  const mediaSplit = mediaPart.indexOf('\r\n\r\n');
  const rawContent = mediaPart.slice(mediaSplit + 4).replace(/\r\n$/, '');
  const contentBuffer = Buffer.from(rawContent, 'latin1');

  return { metadata, contentBuffer };
}

function createSeedState(sandboxConfig) {
  const parentFolderId = 'sandbox_submissions_root';
  const member1FolderId = 'sandbox_folder_caner';
  const member2FolderId = 'sandbox_folder_uye2';

  const members = [
    {
      id: '11111111-1111-4111-8111-111111111101',
      email: 'caner.test@example.com',
      display_name: 'Caner (Test Üyesi)',
      subteam: 'Analiz',
      role: 'member',
      status: 'active',
      drive_folder_id: member1FolderId,
      drive_folder_label: 'Özel Test Alanı / Caner',
      picker_bound_at: null,
      phone: '',
      contact_email: '',
      bio: '',
      discord_handle: '',
      github_url: '',
      linkedin_url: '',
      contact_visible: true,
    },
    {
      id: '11111111-1111-4111-8111-111111111102',
      email: 'uye2.test@example.com',
      display_name: 'Deniz (2. Test Üyesi)',
      subteam: 'PCB',
      role: 'member',
      status: 'active',
      drive_folder_id: member2FolderId,
      drive_folder_label: 'Özel Test Alanı / Deniz',
      picker_bound_at: null,
      phone: '',
      contact_email: '',
      bio: '',
      discord_handle: '',
      github_url: '',
      linkedin_url: '',
      contact_visible: true,
    },
    {
      id: '11111111-1111-4111-8111-111111111103',
      email: 'kaptan.test@example.com',
      display_name: 'Takım Kaptanı (Test)',
      subteam: 'Yönetim',
      role: 'captain',
      status: 'active',
      drive_folder_id: null,
      drive_folder_label: null,
      picker_bound_at: null,
      phone: '',
      contact_email: '',
      bio: '',
      discord_handle: '',
      github_url: '',
      linkedin_url: '',
      contact_visible: true,
    },
    {
      id: '11111111-1111-4111-8111-111111111104',
      email: 'aday.test@example.com',
      display_name: 'Onaysız Aday (Test)',
      subteam: 'Genel',
      role: 'member',
      status: 'pending',
      drive_folder_id: null,
      drive_folder_label: null,
      picker_bound_at: null,
    },
    {
      id: '11111111-1111-4111-8111-111111111105',
      email: 'pasif.test@example.com',
      display_name: 'Erişimi Kaldırılan Hesap (Test)',
      subteam: 'Çizim',
      role: 'member',
      status: 'revoked',
      drive_folder_id: null,
      drive_folder_label: null,
      picker_bound_at: null,
    },
  ];

  // Gerçek Google test hesabı (local/portal.local.json) varsa yalnız yerel bellekte eşle
  if (sandboxConfig?.accountEmail && sandboxConfig?.folderId) {
    members.push({
      id: '11111111-1111-4111-8111-111111111199',
      email: sandboxConfig.accountEmail.trim().toLowerCase(),
      display_name: 'Kişisel Drive Test Üyesi',
      subteam: 'Test Ortamı',
      role: 'member',
      status: 'active',
      drive_folder_id: sandboxConfig.folderId.trim(),
      drive_folder_label: 'Kişisel Test Alanı / Üye Klasörü',
      picker_bound_at: null,
      isRealGoogleSandbox: true,
    });
  }

  const tasks = [
    {
      id: '22222222-2222-4222-8222-222222222201',
      task_code: 'AVI-01',
      week_code: '2026-W50',
      week_label: 'Bu hafta · 7–13 Aralık',
      assignee_id: members[0].id,
      title: 'Kaynak özeti',
      description: 'Uçuş bilgisayarı ve LoRa telemetri modülü için güncel literatür karşılaştırmasını tamamla.',
      expected_output: 'Aviyonik telemetri literatür taraması — tek sayfa PDF veya metin özeti',
      due_date: '2026-12-11',
      priority: 'high',
      subteam_tag: 'Analiz',
      checklist: [
        { id: 'chk_1', text: '433 MHz ve 868 MHz link bütçesi karşılaştırması eklendi', checked: false },
        { id: 'chk_2', text: 'Tek sayfa PDF / metin formatında özetlendi', checked: false },
      ],
      resource_links: [
        { title: 'Özet Şablonu (Test)', url: 'https://example.com/core-2027-ozet-sablonu.pdf' },
      ],
      published: true,
      updated_at: '2026-12-06T00:00:00Z',
    },
    {
      id: '22222222-2222-4222-8222-222222222202',
      task_code: 'ITK-02',
      week_code: '2026-W50',
      week_label: 'Bu hafta · 7–13 Aralık',
      assignee_id: members[1].id,
      title: 'Not özeti',
      description: 'Yanma odası basınç ölçüm sensörü seçimi ve test standı kararlarını özetle.',
      expected_output: 'İtki alt ekip toplantı karar özeti (PDF / TXT)',
      due_date: '2026-12-12',
      priority: 'normal',
      subteam_tag: 'PCB',
      checklist: [],
      resource_links: [],
      published: true,
      updated_at: '2026-12-06T00:00:00Z',
    },
  ];

  if (sandboxConfig?.accountEmail && sandboxConfig?.folderId) {
    tasks.push({
      id: '22222222-2222-4222-8222-222222222299',
      task_code: 'TST-99',
      week_code: '2026-W50',
      week_label: 'Bu hafta · 7–13 Aralık',
      assignee_id: '11111111-1111-4111-8111-111111111199',
      title: 'Kaynak özeti (Kişisel Drive Testi)',
      description: 'Özel test klasörüne tekilleştirilmiş yükleme doğrulaması.',
      expected_output: 'Özel kişisel test klasörüne yüklenecek deneme teslim belgesi',
      due_date: '2026-12-11',
      priority: 'normal',
      subteam_tag: 'Test Ortamı',
      checklist: [],
      resource_links: [],
      published: true,
      updated_at: '2026-12-06T00:00:00Z',
    });
  }

  const sharedItems = [
    {
      id: '33333333-3333-4333-8333-333333333301',
      category: 'announcement',
      title: 'Haftalık görev teslim düzeni başladı',
      summary: 'Kişisel görev çıktıları doğrudan atanmış Drive klasörüne portal üzerinden yüklenir.',
      event_label: '6 Aralık',
      event_date: null,
      subteam_scope: 'Tüm Takım',
      decisions: [],
      external_url: '',
      pinned: true,
      created_at: '2026-12-06T00:00:00Z',
    },
    {
      id: '33333333-3333-4333-8333-333333333306',
      category: 'milestone',
      title: 'Ön Tasarım Raporu (ÖTR) Teslimi',
      summary: 'Tüm alt ekiplerin hesaplama, CAD ve sistem mimarisi bölümlerinin birleştirilmesi.',
      event_label: '15 Şubat 2027',
      event_date: '2027-02-15',
      subteam_scope: 'Tüm Takım',
      decisions: [],
      external_url: '',
      pinned: true,
      created_at: '2026-12-06T12:00:00Z',
    },
    {
      id: '33333333-3333-4333-8333-333333333302',
      category: 'calendar',
      title: 'Alt ekip haftalık değerlendirme toplantısı',
      summary: 'Ön tasarım çıktıları ve açık aksiyonların gözden geçirilmesi.',
      event_label: '12 Aralık · 20:00',
      event_date: '2026-12-12',
      subteam_scope: 'Tüm Takım',
      decisions: [],
      external_url: '',
      pinned: false,
      created_at: '2026-12-05T18:00:00Z',
    },
    {
      id: '33333333-3333-4333-8333-333333333307',
      category: 'meeting',
      title: 'Hafta 50 Genel Koordinasyon Toplantısı',
      summary: 'Haftalık görev dağılımı ve alt sistem arayüz kararları.',
      event_label: '6 Aralık · 20:00',
      event_date: '2026-12-06',
      subteam_scope: 'Tüm Takım',
      decisions: [
        'Aviyonik ve kurtarma arayüz şemaları cuma akşamına kadar kesinleşecek',
        'Haftalık çıktılar yalnızca portal üzerinden kişisel Drive klasörüne yüklenecek',
        'ÖTR şablon başlıkları alt ekip liderlerince paylaşılacak',
      ],
      external_url: '',
      pinned: false,
      created_at: '2026-12-06T17:00:00Z',
    },
    {
      id: '33333333-3333-4333-8333-333333333303',
      category: 'spec',
      title: '2027 Yarışma Teknik Şartname Özeti',
      summary: 'İrtifa, faydalı yük ve kurtarma alt sistem gereksinimleri başvuru belgesi.',
      event_label: 'Sürüm 1.2',
      event_date: null,
      subteam_scope: 'Tüm Takım',
      decisions: [],
      external_url: 'https://example.com/core-2027-sartname-ozeti.pdf',
      pinned: false,
      created_at: '2026-12-04T12:00:00Z',
    },
    {
      id: '33333333-3333-4333-8333-333333333304',
      category: 'training',
      title: 'OpenRocket ve Teknik Raporlama Başlangıç Rehberi',
      summary: 'Yeni üyeler için simülasyon doğrulama adımları ve kaynakça kuralları.',
      event_label: 'Eğitim',
      event_date: null,
      subteam_scope: 'Tüm Takım',
      decisions: [],
      external_url: 'https://example.com/core-2027-egitim-rehberi.pdf',
      pinned: false,
      created_at: '2026-12-03T12:00:00Z',
    },
    {
      id: '33333333-3333-4333-8333-333333333305',
      category: 'weekly_pdf',
      title: 'Hafta 09 Çalışma Bülteni (PDF Arşiv)',
      summary: 'Geçen haftanın görev özetleri ve test notları arşivi.',
      event_label: '2026-W49',
      event_date: null,
      subteam_scope: 'Tüm Takım',
      decisions: [],
      external_url: 'https://example.com/core-2027-hafta-09-arsiv.pdf',
      pinned: false,
      created_at: '2026-11-30T12:00:00Z',
    },
  ];

  const taskComments = [
    {
      id: '44444444-4444-4444-8444-444444444401',
      task_id: tasks[0].id,
      author_id: members[2].id,
      author_name: members[2].display_name,
      author_role: 'captain',
      body: 'Kaynak özetinde 433 MHz ve 868 MHz menzil karşılaştırmasını tabloya eklemeyi unutma.',
      created_at: '2026-12-06T09:15:00Z',
    },
  ];

  // Yerel Drive v3 simülasyon klasörleri ve erişim denetim listeleri (ACL)
  const simulatedFolders = new Map([
    [
      member1FolderId,
      {
        id: member1FolderId,
        name: 'Caner',
        mimeType: 'application/vnd.google-apps.folder',
        parents: [parentFolderId],
        trashed: false,
        ownerMemberId: members[0].id,
        allowedMemberIds: new Set([members[0].id, members[2].id]),
        revokedForOwner: false,
      },
    ],
    [
      member2FolderId,
      {
        id: member2FolderId,
        name: 'Deniz',
        mimeType: 'application/vnd.google-apps.folder',
        parents: [parentFolderId],
        trashed: false,
        ownerMemberId: members[1].id,
        allowedMemberIds: new Set([members[1].id, members[2].id]),
        revokedForOwner: false,
      },
    ],
  ]);

  const gateChecklists = [
    { id: 'e1111111-1111-4111-8111-111111111101', gate_code: 'otr', title: 'Genel sistem mimarisi, boy/çap ve motor seçimi', subteam: 'Yönetim', status: 'verified', evidence_url: '', notes: 'ÖTR taslak parametreleri belirlendi.', sort_order: 1 },
    { id: 'e1111111-1111-4111-8111-111111111102', gate_code: 'otr', title: 'OpenRocket irtifa ve stabilite (1.5–2 cal) simülasyonu', subteam: 'Simülasyon', status: 'in_progress', evidence_url: '', notes: 'Kanatçık geometrisi optimize ediliyor.', sort_order: 2 },
    { id: 'e1111111-1111-4111-8111-111111111103', gate_code: 'otr', title: 'Çift kademeli kurtarma ve ayrılma senaryosu', subteam: 'Özgün Ayrılma', status: 'not_started', evidence_url: '', notes: '', sort_order: 3 },
    { id: 'e1111111-1111-4111-8111-111111111104', gate_code: 'otr', title: 'Aviyonik blok diyagram ve link bütçesi özeti', subteam: 'Haberleşme', status: 'in_progress', evidence_url: '', notes: '', sort_order: 4 },
    { id: 'e1111111-1111-4111-8111-111111111105', gate_code: 'ktr', title: 'ANSYS / SolidWorks mukavemet ve burkulma analizleri', subteam: 'Analiz', status: 'not_started', evidence_url: '', notes: '', sort_order: 1 },
    { id: 'e1111111-1111-4111-8111-111111111106', gate_code: 'ktr', title: 'Çift yedekli uçuş bilgisayarı PCB şeması ve üretimi', subteam: 'PCB', status: 'not_started', evidence_url: '', notes: '', sort_order: 2 },
    { id: 'e1111111-1111-4111-8111-111111111107', gate_code: 'ahr', title: 'Tam roket mekanik entegrasyon provası', subteam: 'Çizim', status: 'not_started', evidence_url: '', notes: '', sort_order: 1 },
    { id: 'e1111111-1111-4111-8111-111111111108', gate_code: 'field', title: 'Emniyet pinleri ve kurtarma devresi süreklilik kontrolü', subteam: 'PCB', status: 'not_started', evidence_url: '', notes: '', sort_order: 1 },
  ];

  const bomItems = [
    { id: 'f1111111-1111-4111-8111-111111111101', subsystem: 'PCB', part_name: 'STM32 + LoRa Uçuş Bilgisayarı PCB', part_type: 'srad', quantity: 2, unit_mass_g: 145, unit_cost_try: 3200, procurement_status: 'planned', revision: 'Rev B', supplier_url: '', notes: 'Yedekli çift kart' },
    { id: 'f1111111-1111-4111-8111-111111111102', subsystem: 'Çizim', part_name: 'Karbon Fiber Gövde Borusu (130mm)', part_type: 'srad', quantity: 2, unit_mass_g: 1850, unit_cost_try: 6400, procurement_status: 'ordered', revision: 'Rev A', supplier_url: '', notes: 'Üst + alt gövde' },
    { id: 'f1111111-1111-4111-8111-111111111103', subsystem: 'Özgün Ayrılma', part_name: 'Ana Paraşüt (Ripstop Naylon 2.4m)', part_type: 'cots', quantity: 1, unit_mass_g: 620, unit_cost_try: 4100, procurement_status: 'received', revision: 'Rev A', supplier_url: '', notes: 'İniş hızı 6.2 m/s' },
    { id: 'f1111111-1111-4111-8111-111111111104', subsystem: 'Çizim', part_name: '6061-T6 Alüminyum Motor Yuvası & Tutucu', part_type: 'srad', quantity: 1, unit_mass_g: 410, unit_cost_try: 2250, procurement_status: 'manufactured', revision: 'Rev A', supplier_url: '', notes: 'CNC işleme tamam' },
  ];

  const testLogs = [
    { id: 'f2222222-2222-4222-8222-222222222201', title: 'LoRa 868 MHz Açık Alan Menzil Testi', subsystem: 'Haberleşme', test_date: '2026-12-03', result: 'passed', summary: '3.2 km görüş hattında paket kaybı %1.2 altında doğrulandı.', evidence_url: '' },
    { id: 'f2222222-2222-4222-8222-222222222202', title: 'Soğuk Gaz Ayrılma Mekanizması İlk Denemesi', subsystem: 'Özgün Ayrılma', test_date: '2026-12-14', result: 'planned', summary: 'CO2 tüpü ile burun konisi ayrılma kuvveti ölçülecek.', evidence_url: '' },
  ];

  const riskItems = [
    { id: 'f3333333-3333-4333-8333-333333333301', title: 'Yüksek İrtifada Telemetri Anten Polarizasyon Kaybı', subsystem: 'Haberleşme', likelihood: 3, impact: 4, mitigation: 'Gövde içi fiberglass pencere + yer istasyonunda dairesel polarizasyonlu yagi anten.', status: 'mitigated' },
    { id: 'f3333333-3333-4333-8333-333333333302', title: 'Ayrılma Anında Şok Kordonu Sürtünme Hasarı', subsystem: 'Özgün Ayrılma', likelihood: 2, impact: 5, mitigation: 'Gövde ağzında Kevlar koruyucu kılıf ve alüminyum dudak pahı uygulaması.', status: 'open' },
  ];

  const driveDocuments = [
    {
      id: 'd1111111-1111-4111-8111-111111111101',
      title: 'TEKNOFEST-2026 Roket Yarışması Şartnamesi',
      description: 'Ana yarışma teknik şartnamesi, kategori kuralları, güvenlik isterleri ve değerlendirme ölçütleri.',
      folder_path: '02 - Şartnameler ve Raporlar / Şartname',
      category: 'spec',
      drive_file_id: '',
      drive_url: '/api/local/preview/sartname',
      mime_type: 'application/pdf',
      file_size_bytes: 3040870,
      gate_tags: ['otr', 'ktr', 'ahr', 'field'],
      subteam_scope: 'Tüm Takım',
      pinned: true,
      sort_order: 1,
    },
    {
      id: 'd1111111-1111-4111-8111-111111111102',
      title: 'TEKNOFEST-2026 A2/A3 AHR Rapor Şablonu',
      description: 'ÖTR, KTR ve AHR rapor hazırlıklarında kullanılacak resmi TEKNOFEST şablonu.',
      folder_path: '02 - Şartnameler ve Raporlar / Rapor Şablonları',
      category: 'template',
      drive_file_id: '',
      drive_url: '/api/local/preview/ahr-sablon',
      mime_type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      file_size_bytes: 133066,
      gate_tags: ['otr', 'ktr', 'ahr'],
      subteam_scope: 'Tüm Takım',
      pinned: true,
      sort_order: 5,
    },
    {
      id: 'd1111111-1111-4111-8111-111111111103',
      title: 'Adana Gençlik KTR Raporu (Referans)',
      description: 'Geçmiş yıl referans Kritik Tasarım Raporu (KTR) örneği.',
      folder_path: '03 - Eğitim ve Kaynaklar / Geçmiş Takım Raporları',
      category: 'past_report',
      drive_file_id: '',
      drive_url: '/api/local/preview/ornek-ktr',
      mime_type: 'application/pdf',
      file_size_bytes: 9949196,
      gate_tags: ['otr', 'ktr', 'ahr'],
      subteam_scope: 'Tüm Takım',
      pinned: true,
      sort_order: 10,
    },
    {
      id: 'd1111111-1111-4111-8111-111111111104',
      title: 'EK-2 Hakem Altimetresi',
      description: 'Yarışma şartnamesi EK-2: Hakem altimetresi mekanik ve elektriksel yerleşim kuralları.',
      folder_path: '02 - Şartnameler ve Raporlar / Ekler',
      category: 'annex',
      drive_file_id: '',
      drive_url: '/api/local/preview/ek-2-altimetre',
      mime_type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      file_size_bytes: 213712,
      gate_tags: ['otr', 'ktr', 'ahr'],
      subteam_scope: 'PCB',
      pinned: false,
      sort_order: 22,
    },
    {
      id: 'd1111111-1111-4111-8111-111111111105',
      title: 'EK-8 Yarışma Alanında Uyulması Gereken Kurallar',
      description: 'Yarışma şartnamesi EK-8: Atış alanı ve saha emniyet kuralları.',
      folder_path: '02 - Şartnameler ve Raporlar / Ekler',
      category: 'annex',
      drive_file_id: '',
      drive_url: '/api/local/preview/ek-8-saha',
      mime_type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      file_size_bytes: 224806,
      gate_tags: ['ahr', 'field'],
      subteam_scope: 'Tüm Takım',
      pinned: false,
      sort_order: 28,
    },
    {
      id: 'd1111111-1111-4111-8111-111111111106',
      title: 'Organizasyon Şeması',
      description: 'Takım alt ekipleri ve görev dağılımı organizasyon şeması.',
      folder_path: '01 - Genel Bilgilendirme',
      category: 'general',
      drive_file_id: '',
      drive_url: '/api/local/preview/org-semasi.svg',
      mime_type: 'image/svg+xml',
      file_size_bytes: 215552,
      gate_tags: [],
      subteam_scope: 'Tüm Takım',
      pinned: false,
      sort_order: 42,
    },
    {
      id: 'd1111111-1111-4111-8111-111111111107',
      title: 'Hafta 1 Görevlendirme Bülteni',
      description: '30 Kasım – 6 Aralık haftalık görevlendirme ve çalışma bülteni PDF arşivi.',
      folder_path: '04 - Haftalık Görevlendirmeler / Hafta 1',
      category: 'weekly',
      drive_file_id: '',
      drive_url: '/api/local/preview/hafta-01',
      mime_type: 'application/pdf',
      file_size_bytes: 3355443,
      gate_tags: [],
      subteam_scope: 'Tüm Takım',
      pinned: false,
      sort_order: 70,
    },
    {
      id: 'd1111111-1111-4111-8111-111111111108',
      title: 'Aerotech Motorları Teknik Bilgiler ve OpenRocket (.zip)',
      description: 'Resmi Aerotech motor eğrileri, boyut verileri ve OpenRocket paketi.',
      folder_path: '02 - Şartnameler ve Raporlar / Ekler',
      category: 'annex',
      drive_file_id: '',
      drive_url: '/api/local/preview/aerotech-paket.zip',
      mime_type: 'application/x-zip-compressed',
      file_size_bytes: 2041371,
      gate_tags: ['otr', 'ktr'],
      subteam_scope: 'Simülasyon',
      pinned: false,
      sort_order: 35,
    },
    {
      id: 'd1111111-1111-4111-8111-111111111109',
      title: 'Alt Ekip Çalışma Alanları (Drive Klasörü)',
      description: 'Alt ekiplerin ortak çalışma klasörü — site içinde veya Google Drive üzerinde açılabilir.',
      folder_path: '05 - Alt Ekip Çalışma Alanları',
      category: 'other',
      drive_file_id: '',
      drive_url: '/api/local/preview/alt-ekip-calisma-alani',
      mime_type: 'application/vnd.google-apps.folder',
      file_size_bytes: 0,
      gate_tags: [],
      subteam_scope: 'Tüm Takım',
      pinned: false,
      sort_order: 80,
    },
    {
      id: 'd1111111-1111-4111-8111-111111111110',
      title: 'Takım İçi Geri Bildirim Formu',
      description: 'Haftalık süreç, koordinasyon ve portal iyileştirme önerileri geri bildirim formu.',
      folder_path: '07 - Takım İçi Geri Bildirim',
      category: 'feedback',
      drive_file_id: '',
      drive_url: '/api/local/preview/geri-bildirim-formu',
      mime_type: 'application/vnd.google-apps.document',
      file_size_bytes: 0,
      gate_tags: [],
      subteam_scope: 'Tüm Takım',
      pinned: false,
      sort_order: 90,
    },
  ];

  const inboxEvents = [
    {
      id: '55555555-5555-4555-8555-555555555501',
      recipient_id: members[0].id,
      actor_name: members[2].display_name,
      event_type: 'task_assigned',
      title: 'Yeni görev atandı: Kaynak özeti (AVI-01)',
      body: 'Son teslim tarihi 11 Aralık. İlgili şablon eklendi.',
      target_tab: 'my-tasks',
      target_id: tasks[0].id,
      is_read: false,
      created_at: '2026-12-06T09:00:00Z',
    },
    {
      id: '55555555-5555-4555-8555-555555555502',
      recipient_id: members[0].id,
      actor_name: members[2].display_name,
      event_type: 'comment',
      title: 'AVI-01 görevine yeni yorum eklendi',
      body: '433 MHz ve 868 MHz menzil karşılaştırmasını tabloya eklemeyi unutma.',
      target_tab: 'my-tasks',
      target_id: tasks[0].id,
      is_read: false,
      created_at: '2026-12-06T09:15:00Z',
    },
  ];

  return {
    parentFolderId,
    currentWeekCode: '2026-W50',
    members,
    tasks,
    submissions: [],
    submissionVersions: [],
    sharedItems,
    taskComments,
    inboxEvents,
    gateChecklists,
    bomItems,
    testLogs,
    riskItems,
    driveDocuments,
    onboardingProgress: new Map(), // memberId -> Set(stepKey)
    sessions: new Map(),
    driveTokens: new Map([
      ['sim_drive_token_caner', members[0].id],
      ['sim_drive_token_uye2', members[1].id],
      ['sim_drive_token_kaptan', members[2].id],
    ]),
    simulatedFolders,
    simulatedFiles: new Map(),
    faultInjection: {
      dropAfterCreateOnce: false,
    },
  };
}

function sendJson(res, status, payload) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(payload));
}

async function readBodyBuffer(req, maxBytes = 15 * 1024 * 1024) {
  const chunks = [];
  let total = 0;
  for await (const chunk of req) {
    total += chunk.length;
    if (total > maxBytes) {
      const err = new Error('İstek boyutu sınırı aşıldı.');
      err.status = 413;
      throw err;
    }
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

async function readJsonBody(req) {
  const buf = await readBodyBuffer(req, 128 * 1024);
  if (!buf.length) return {};
  return JSON.parse(buf.toString('utf8'));
}

export async function createLocalPortalServer(options = {}) {
  const sandboxConfig = options.sandboxConfig !== undefined
    ? options.sandboxConfig
    : await loadOptionalSandboxConfig();
  const db = createSeedState(sandboxConfig);

  const personaCatalog = [
    { key: 'caner', memberId: db.members[0].id, simToken: 'sim_drive_token_caner', label: 'Caner (Üye)', note: 'Analiz · Görevlerim ve teslim yükleme' },
    { key: 'uye2', memberId: db.members[1].id, simToken: 'sim_drive_token_uye2', label: 'Deniz (2. Üye)', note: 'PCB · Kişisel görev/teslim yalıtımı' },
    { key: 'kaptan', memberId: db.members[2].id, simToken: 'sim_drive_token_kaptan', label: 'Takım Kaptanı', note: 'Genel Bakış, görev atama, inceleme, üye onayı' },
    { key: 'onaysiz', memberId: db.members[3].id, simToken: '', label: 'Onaysız Hesap', note: 'Bekleyen hesap · Ortak ve özel alan erişim engeli' },
    { key: 'pasif', memberId: db.members[4].id, simToken: '', label: 'Pasif Hesap', note: 'Erişimi kaldırılmış hesap' },
  ];

  function getBearerToken(req) {
    const header = req.headers.authorization || '';
    return header.startsWith('Bearer ') ? header.slice(7).trim() : '';
  }

  function resolvePortalSession(req) {
    const token = getBearerToken(req);
    if (!token) return null;
    const sess = db.sessions.get(token);
    if (!sess) return null;
    const member = db.members.find((m) => m.id === sess.memberId);
    if (!member) return null;
    return { token, session: sess, member };
  }

  function requireActiveMember(req, res) {
    const auth = resolvePortalSession(req);
    if (!auth) {
      sendJson(res, 401, { error: 'Oturum doğrulanamadı.' });
      return null;
    }
    if (auth.member.status !== 'active') {
      sendJson(res, 403, { error: 'Bu işlem için onaylı aktif üyelik gereklidir.' });
      return null;
    }
    return auth;
  }

  function requireActiveCaptain(req, res) {
    const auth = requireActiveMember(req, res);
    if (!auth) return null;
    if (auth.member.role !== 'captain') {
      sendJson(res, 403, { error: 'Bu işlem yalnızca takım kaptanı yetkisine açıktır.' });
      return null;
    }
    return auth;
  }

  const server = createServer(async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cross-Origin-Opener-Policy', 'same-origin-allow-popups');

    const hostHeader = req.headers.host || 'localhost';
    const hostname = hostHeader.split(':')[0];
    if (!['localhost', '127.0.0.1'].includes(hostname)) {
      res.writeHead(421).end();
      return;
    }

    const reqUrl = new URL(req.url || '/', `http://${hostHeader}`);
    const { pathname } = reqUrl;

    try {
      // 1. Çalışma zamanı genel yapılandırması
      if (pathname === '/runtime-config.json' && req.method === 'GET') {
        sendJson(res, 200, {
          mode: 'local',
          hasGoogleSandbox: Boolean(sandboxConfig?.clientId),
          googleClientId: sandboxConfig?.clientId || '',
          personas: personaCatalog.map(({ key, label, note }) => ({ key, label, note })),
        });
        return;
      }

      // 2. Yerel doğrulama oturumu başlatma
      if (pathname === '/api/auth/local-signin' && req.method === 'POST') {
        const { personaKey } = await readJsonBody(req);
        const found = personaCatalog.find((p) => p.key === personaKey);
        if (!found) {
          sendJson(res, 400, { error: 'Geçersiz doğrulama profili.' });
          return;
        }
        const sessionToken = crypto.randomBytes(24).toString('hex');
        db.sessions.set(sessionToken, {
          memberId: found.memberId,
          mode: 'simulated',
          simDriveToken: found.simToken,
        });
        sendJson(res, 200, { sessionToken });
        return;
      }

      // 3. Gerçek Google kişisel test hesabı oturumu
      if (pathname === '/api/auth/google-sandbox-signin' && req.method === 'POST') {
        if (!sandboxConfig) {
          sendJson(res, 400, { error: 'Yerel Google test yapılandırması bulunamadı.' });
          return;
        }
        const { googleAccessToken } = await readJsonBody(req);
        const aboutRes = await fetch('https://www.googleapis.com/drive/v3/about?fields=user(emailAddress)', {
          headers: { Authorization: `Bearer ${googleAccessToken}` },
          signal: AbortSignal.timeout(15000),
        });
        if (!aboutRes.ok) {
          sendJson(res, 401, { error: 'Google oturumu doğrulanamadı.' });
          return;
        }
        const aboutData = await aboutRes.json();
        const email = String(aboutData?.user?.emailAddress || '').trim().toLowerCase();
        if (!email) {
          sendJson(res, 401, { error: 'Google e-posta bilgisi okunamadı.' });
          return;
        }

        let member = db.members.find((m) => m.email === email);
        if (!member) {
          member = {
            id: crypto.randomUUID(),
            email,
            display_name: email.split('@')[0],
            subteam: 'Aday',
            role: 'member',
            status: 'pending',
            drive_folder_id: null,
            drive_folder_label: null,
            picker_bound_at: null,
          };
          db.members.push(member);
        }

        const sessionToken = crypto.randomBytes(24).toString('hex');
        db.sessions.set(sessionToken, {
          memberId: member.id,
          mode: 'google',
        });
        sendJson(res, 200, { sessionToken });
        return;
      }

      if (pathname === '/api/auth/signout' && req.method === 'POST') {
        const token = getBearerToken(req);
        if (token) db.sessions.delete(token);
        sendJson(res, 200, { ok: true });
        return;
      }

      // 4. Oturum bağlamı
      if (pathname === '/api/context' && req.method === 'GET') {
        const auth = resolvePortalSession(req);
        if (!auth) {
          sendJson(res, 401, { error: 'Oturum bulunamadı.' });
          return;
        }
        const { member, session } = auth;
        if (member.status !== 'active') {
          sendJson(res, 200, {
            authenticated: true,
            status: member.status,
            email: member.email,
            displayName: member.display_name,
          });
          return;
        }

        const isGoogleMode = session.mode === 'google' && sandboxConfig;
        const driveConfig = isGoogleMode
          ? {
              clientId: sandboxConfig.clientId,
              projectNumber: sandboxConfig.projectNumber,
              pickerKey: sandboxConfig.pickerKey,
              sandboxParentId: sandboxConfig.sandboxParentId || null,
              currentWeekCode: db.currentWeekCode,
            }
          : {
              clientId: '',
              projectNumber: '',
              pickerKey: '',
              sandboxParentId: db.parentFolderId,
              currentWeekCode: db.currentWeekCode,
              localDriveOrigin: `http://${hostHeader}/local-drive`,
              simulatedDriveToken: session.simDriveToken || '',
            };

        sendJson(res, 200, {
          authenticated: true,
          status: 'active',
          member: {
            id: member.id,
            email: member.email,
            displayName: member.display_name,
            subteam: member.subteam,
            role: member.role,
            driveFolderId: member.drive_folder_id,
            driveFolderLabel: member.drive_folder_label,
            pickerBoundAt: member.picker_bound_at,
            phone: member.phone || '',
            contactEmail: member.contact_email || '',
            bio: member.bio || '',
            discordHandle: member.discord_handle || '',
            githubUrl: member.github_url || '',
            linkedinUrl: member.linkedin_url || '',
            contactVisible: member.contact_visible !== false,
          },
          driveConfig,
        });
        return;
      }

      // Aktif hafta güncelleme (yalnız kaptan)
      if (pathname === '/api/portal-settings/week' && req.method === 'PATCH') {
        const auth = requireActiveCaptain(req, res);
        if (!auth) return;
        const { weekCode } = await readJsonBody(req);
        const clean = String(weekCode || '').trim();
        if (clean.length < 4 || clean.length > 24) {
          sendJson(res, 400, { error: 'Geçerli bir hafta kodu gir (ör. 2026-W50).' });
          return;
        }
        db.currentWeekCode = clean;
        sendJson(res, 200, { currentWeekCode: clean });
        return;
      }

      // 5. Görevler
      if (pathname === '/api/tasks' && req.method === 'GET') {
        const auth = requireActiveMember(req, res);
        if (!auth) return;
        const visible = auth.member.role === 'captain'
          ? db.tasks
          : db.tasks.filter((t) => t.published && t.assignee_id === auth.member.id);
        sendJson(res, 200, { tasks: visible });
        return;
      }

      if (pathname === '/api/tasks' && req.method === 'POST') {
        const auth = requireActiveCaptain(req, res);
        if (!auth) return;
        const body = await readJsonBody(req);
        if (!body.title?.trim() || !body.assigneeId || !body.dueDate || !body.expectedOutput?.trim()) {
          sendJson(res, 400, { error: 'Görev adı, üye, beklenen çıktı ve son tarih zorunludur.' });
          return;
        }
        const assignee = db.members.find((m) => m.id === body.assigneeId && m.status === 'active');
        if (!assignee) {
          sendJson(res, 400, { error: 'Görev yalnızca aktif onaylı üyeye atanabilir.' });
          return;
        }
        const newTask = {
          id: crypto.randomUUID(),
          task_code: body.taskCode?.trim() || `TSK-${String(db.tasks.length + 1).padStart(2, '0')}`,
          week_code: (body.weekCode || db.currentWeekCode).trim(),
          week_label: (body.weekLabel || 'Bu hafta · 7–13 Aralık').trim(),
          assignee_id: assignee.id,
          title: body.title.trim(),
          description: (body.description || '').trim(),
          expected_output: body.expectedOutput.trim(),
          due_date: body.dueDate,
          priority: ['low', 'normal', 'high'].includes(body.priority) ? body.priority : 'normal',
          subteam_tag: body.subteamTag?.trim() || assignee.subteam || null,
          checklist: Array.isArray(body.checklist) ? body.checklist : [],
          resource_links: Array.isArray(body.resourceLinks) ? body.resourceLinks : [],
          published: body.published !== false,
          updated_at: new Date().toISOString(),
        };
        db.tasks.unshift(newTask);
        sendJson(res, 201, { task: newTask });
        return;
      }

      if (pathname === '/api/tasks/rollover' && req.method === 'POST') {
        const auth = requireActiveCaptain(req, res);
        if (!auth) return;
        const { fromWeek, toWeek, toWeekLabel, daysShift = 7 } = await readJsonBody(req);
        let movedCount = 0;
        for (const t of db.tasks) {
          if (t.week_code !== String(fromWeek || '').trim() || !t.published) continue;
          const sub = db.submissions.find((s) => s.task_id === t.id && s.member_id === t.assignee_id);
          if (sub && (sub.review_status === 'submitted' || sub.review_status === 'approved')) continue;
          t.week_code = String(toWeek || '').trim();
          t.week_label = String(toWeekLabel || t.week_label).trim();
          const d = new Date(`${t.due_date}T00:00:00Z`);
          if (!Number.isNaN(d.getTime())) {
            d.setUTCDate(d.getUTCDate() + Number(daysShift || 7));
            t.due_date = d.toISOString().slice(0, 10);
          }
          t.updated_at = new Date().toISOString();
          movedCount += 1;
        }
        sendJson(res, 200, { movedCount, toWeek: String(toWeek || '').trim() });
        return;
      }

      if (pathname === '/api/tasks/bulk' && req.method === 'POST') {
        const auth = requireActiveCaptain(req, res);
        if (!auth) return;
        const body = await readJsonBody(req);
        const inputs = Array.isArray(body.tasks) ? body.tasks : [];
        if (!inputs.length) {
          sendJson(res, 400, { error: 'En az bir üye seçilmelidir.' });
          return;
        }
        const created = [];
        for (const item of inputs) {
          const assignee = db.members.find((m) => m.id === item.assigneeId && m.status === 'active');
          if (!assignee || !item.title?.trim() || !item.expectedOutput?.trim() || !item.dueDate) {
            sendJson(res, 400, { error: 'Toplu görev alanları eksik veya üye aktif değil.' });
            return;
          }
          created.push({
            id: crypto.randomUUID(),
            task_code: item.taskCode?.trim() || `TSK-${String(db.tasks.length + created.length + 1).padStart(2, '0')}`,
            week_code: (item.weekCode || db.currentWeekCode).trim(),
            week_label: (item.weekLabel || 'Bu hafta · 7–13 Aralık').trim(),
            assignee_id: assignee.id,
            title: item.title.trim(),
            description: (item.description || '').trim(),
            expected_output: item.expectedOutput.trim(),
            due_date: item.dueDate,
            priority: ['low', 'normal', 'high'].includes(item.priority) ? item.priority : 'normal',
            subteam_tag: item.subteamTag?.trim() || assignee.subteam || null,
            checklist: Array.isArray(item.checklist) ? item.checklist : [],
            resource_links: Array.isArray(item.resourceLinks) ? item.resourceLinks : [],
            published: item.published !== false,
            updated_at: new Date().toISOString(),
          });
        }
        db.tasks.unshift(...created);
        sendJson(res, 201, { tasks: created });
        return;
      }

      if (pathname.startsWith('/api/tasks/') && req.method === 'PATCH') {
        const auth = requireActiveCaptain(req, res);
        if (!auth) return;
        const taskId = decodeURIComponent(pathname.slice('/api/tasks/'.length));
        const existing = db.tasks.find((t) => t.id === taskId);
        if (!existing) {
          sendJson(res, 404, { error: 'Görev bulunamadı.' });
          return;
        }
        const body = await readJsonBody(req);
        if (body.taskCode !== undefined) existing.task_code = body.taskCode?.trim() || existing.task_code;
        if (body.weekCode) existing.week_code = body.weekCode.trim();
        if (body.weekLabel) existing.week_label = body.weekLabel.trim();
        if (body.assigneeId) existing.assignee_id = body.assigneeId;
        if (body.title) existing.title = body.title.trim();
        if (body.description !== undefined) existing.description = String(body.description).trim();
        if (body.expectedOutput) existing.expected_output = body.expectedOutput.trim();
        if (body.dueDate) existing.due_date = body.dueDate;
        if (['low', 'normal', 'high'].includes(body.priority)) existing.priority = body.priority;
        if (body.subteamTag !== undefined) existing.subteam_tag = body.subteamTag?.trim() || null;
        if (Array.isArray(body.checklist)) existing.checklist = body.checklist;
        if (body.published !== undefined) existing.published = Boolean(body.published);
        if (Array.isArray(body.resourceLinks)) existing.resource_links = body.resourceLinks;
        existing.updated_at = new Date().toISOString();
        sendJson(res, 200, { task: existing });
        return;
      }

      if (pathname.startsWith('/api/tasks/') && req.method === 'DELETE') {
        const auth = requireActiveCaptain(req, res);
        if (!auth) return;
        const taskId = decodeURIComponent(pathname.slice('/api/tasks/'.length));
        const idx = db.tasks.findIndex((t) => t.id === taskId);
        if (idx < 0) {
          sendJson(res, 404, { error: 'Görev bulunamadı.' });
          return;
        }
        db.tasks.splice(idx, 1);
        db.submissions = db.submissions.filter((s) => s.task_id !== taskId);
        db.taskComments = db.taskComments.filter((c) => c.task_id !== taskId);
        sendJson(res, 204, null);
        return;
      }

      // 6. Picker klasör eşleme doğrulaması
      if (pathname === '/api/picker-bind' && req.method === 'POST') {
        const auth = requireActiveMember(req, res);
        if (!auth) return;
        const { selectedFolderId } = await readJsonBody(req);
        if (!auth.member.drive_folder_id || selectedFolderId !== auth.member.drive_folder_id) {
          sendJson(res, 403, { error: 'Atanmış kişisel teslim klasörünü seç.' });
          return;
        }
        auth.member.picker_bound_at = new Date().toISOString();
        sendJson(res, 200, { bound: true, pickerBoundAt: auth.member.picker_bound_at });
        return;
      }

      // 7. Teslimler, Sürüm Geçmişi ve Kaptan İncelemesi
      if (pathname === '/api/submissions' && req.method === 'GET') {
        const auth = requireActiveMember(req, res);
        if (!auth) return;
        const visible = auth.member.role === 'captain'
          ? db.submissions
          : db.submissions.filter((s) => s.member_id === auth.member.id);
        sendJson(res, 200, { submissions: visible });
        return;
      }

      if (pathname === '/api/submission-versions' && req.method === 'GET') {
        const auth = requireActiveMember(req, res);
        if (!auth) return;
        const visible = auth.member.role === 'captain'
          ? db.submissionVersions
          : db.submissionVersions.filter((v) => v.member_id === auth.member.id);
        sendJson(res, 200, { versions: visible });
        return;
      }

      if (pathname === '/api/submissions' && req.method === 'POST') {
        const auth = requireActiveMember(req, res);
        if (!auth) return;
        const body = await readJsonBody(req);
        const {
          taskId,
          clientUploadKey,
          driveFileId,
          driveFolderId,
          fileName,
          mimeType,
          fileSizeBytes,
          driveAccessToken,
          memberNote,
        } = body;

        if (!auth.member.drive_folder_id || driveFolderId !== auth.member.drive_folder_id) {
          sendJson(res, 403, { error: 'Hedef klasör atanmış kişisel Drive klasörüyle eşleşmiyor.' });
          return;
        }

        const task = db.tasks.find((t) => t.id === taskId && t.published);
        if (!task || task.assignee_id !== auth.member.id) {
          sendJson(res, 403, { error: 'Bu görev hesabına atanmamış.' });
          return;
        }

        let verifiedName = fileName;
        let verifiedMime = mimeType || 'application/octet-stream';
        let verifiedSize = Number(fileSizeBytes || 0);
        let webUrl = `https://drive.google.com/file/d/${encodeURIComponent(driveFileId)}/view`;

        if (auth.session.mode === 'google') {
          const gRes = await fetch(
            `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(driveFileId)}?fields=id,name,mimeType,parents,size,trashed`,
            {
              headers: { Authorization: `Bearer ${driveAccessToken}` },
              signal: AbortSignal.timeout(15000),
            },
          );
          if (!gRes.ok) {
            sendJson(res, 403, { error: 'Drive dosyası sunucu tarafından doğrulanamadı.' });
            return;
          }
          const gFile = await gRes.json();
          if (
            gFile.id !== driveFileId ||
            gFile.trashed ||
            gFile.parents?.length !== 1 ||
            gFile.parents[0] !== auth.member.drive_folder_id ||
            Number(gFile.size) <= 0
          ) {
            sendJson(res, 422, { error: 'Dosya beklenen Drive klasöründe doğrulanmadı.' });
            return;
          }
          verifiedName = gFile.name;
          verifiedMime = gFile.mimeType || verifiedMime;
          verifiedSize = Number(gFile.size);
        } else {
          const simFolder = db.simulatedFolders.get(auth.member.drive_folder_id);
          const simFile = db.simulatedFiles.get(driveFileId);
          if (!simFolder || simFolder.revokedForOwner) {
            sendJson(res, 403, { error: 'Drive klasör yetkisi kaldırılmış.' });
            return;
          }
          if (
            !simFile ||
            simFile.trashed ||
            simFile.parents?.length !== 1 ||
            simFile.parents[0] !== auth.member.drive_folder_id ||
            Number(simFile.size) <= 0
          ) {
            sendJson(res, 422, { error: 'Dosya atanmış klasörde bulunamadı; sahte teslim kaydedilmedi.' });
            return;
          }
          verifiedName = simFile.name;
          verifiedMime = simFile.mimeType;
          verifiedSize = Number(simFile.size);
          webUrl = `http://${hostHeader}/local-drive/view/${encodeURIComponent(simFile.id)}`;
        }

        const cleanNote = String(memberNote || '').trim().slice(0, 500);
        const existingIdx = db.submissions.findIndex(
          (s) => s.task_id === task.id && s.member_id === auth.member.id,
        );

        const nowIso = new Date().toISOString();
        if (existingIdx >= 0) {
          const prev = db.submissions[existingIdx];
          const isSameRetry =
            prev.client_upload_key === clientUploadKey || prev.drive_file_id === driveFileId;
          const nextVersion = isSameRetry ? (prev.version_number || 1) : (prev.version_number || 1) + 1;
          const updated = {
            ...prev,
            client_upload_key: clientUploadKey,
            drive_file_id: driveFileId,
            drive_folder_id: auth.member.drive_folder_id,
            file_name: verifiedName,
            mime_type: verifiedMime,
            file_size_bytes: verifiedSize,
            drive_web_url: webUrl,
            member_note: isSameRetry ? (cleanNote || prev.member_note || '') : cleanNote,
            review_status: isSameRetry ? prev.review_status : 'submitted',
            review_note: isSameRetry ? prev.review_note : '',
            version_number: nextVersion,
            reviewed_at: isSameRetry ? prev.reviewed_at : null,
            reviewed_by: isSameRetry ? prev.reviewed_by : null,
            submitted_at: isSameRetry ? prev.submitted_at : nowIso,
            updated_at: nowIso,
          };
          db.submissions[existingIdx] = updated;
          if (!isSameRetry) {
            db.submissionVersions.unshift({
              id: crypto.randomUUID(),
              submission_id: updated.id,
              task_id: updated.task_id,
              member_id: updated.member_id,
              version_number: nextVersion,
              drive_file_id: updated.drive_file_id,
              file_name: updated.file_name,
              file_size_bytes: updated.file_size_bytes,
              drive_web_url: updated.drive_web_url,
              member_note: updated.member_note,
              review_status: updated.review_status,
              review_note: '',
              submitted_at: updated.submitted_at,
            });
          }
          sendJson(res, 200, { submission: updated });
          return;
        }

        const created = {
          id: crypto.randomUUID(),
          task_id: task.id,
          member_id: auth.member.id,
          client_upload_key: clientUploadKey,
          drive_file_id: driveFileId,
          drive_folder_id: auth.member.drive_folder_id,
          file_name: verifiedName,
          mime_type: verifiedMime,
          file_size_bytes: verifiedSize,
          drive_web_url: webUrl,
          member_note: cleanNote,
          review_status: 'submitted',
          review_note: '',
          version_number: 1,
          checklist_results: [],
          reviewed_at: null,
          reviewed_by: null,
          submitted_at: nowIso,
          updated_at: nowIso,
        };
        db.submissions.unshift(created);
        db.submissionVersions.unshift({
          id: crypto.randomUUID(),
          submission_id: created.id,
          task_id: created.task_id,
          member_id: created.member_id,
          version_number: 1,
          drive_file_id: created.drive_file_id,
          file_name: created.file_name,
          file_size_bytes: created.file_size_bytes,
          drive_web_url: created.drive_web_url,
          member_note: created.member_note,
          review_status: created.review_status,
          review_note: '',
          submitted_at: created.submitted_at,
        });
        sendJson(res, 201, { submission: created });
        return;
      }

      if (pathname.startsWith('/api/submissions/') && pathname.endsWith('/review') && req.method === 'POST') {
        const auth = requireActiveCaptain(req, res);
        if (!auth) return;
        const subId = decodeURIComponent(
          pathname.slice('/api/submissions/'.length, -'/review'.length),
        );
        const existing = db.submissions.find((s) => s.id === subId);
        if (!existing) {
          sendJson(res, 404, { error: 'Teslim kaydı bulunamadı.' });
          return;
        }
        const { reviewStatus, reviewNote, checklistResults } = await readJsonBody(req);
        if (!['submitted', 'approved', 'revision_requested'].includes(reviewStatus)) {
          sendJson(res, 400, { error: 'Geçersiz inceleme durumu.' });
          return;
        }
        existing.review_status = reviewStatus;
        existing.review_note = String(reviewNote || '').trim().slice(0, 500);
        if (Array.isArray(checklistResults)) {
          existing.checklist_results = checklistResults;
        }
        existing.reviewed_at = reviewStatus === 'submitted' ? null : new Date().toISOString();
        existing.reviewed_by = reviewStatus === 'submitted' ? null : auth.member.id;
        existing.updated_at = new Date().toISOString();
        const ver = db.submissionVersions.find(
          (v) => v.submission_id === existing.id && v.version_number === (existing.version_number || 1),
        );
        if (ver) {
          ver.review_status = existing.review_status;
          ver.review_note = existing.review_note;
        }
        sendJson(res, 200, { submission: existing });
        return;
      }

      // 7b. Görev İçi Yorumlar (Soru-Cevap)
      if (pathname === '/api/task-comments' && req.method === 'GET') {
        const auth = requireActiveMember(req, res);
        if (!auth) return;
        const visible = auth.member.role === 'captain'
          ? db.taskComments
          : db.taskComments.filter((c) =>
              db.tasks.some((t) => t.id === c.task_id && t.published && t.assignee_id === auth.member.id),
            );
        sendJson(res, 200, { comments: visible });
        return;
      }

      if (pathname === '/api/task-comments' && req.method === 'POST') {
        const auth = requireActiveMember(req, res);
        if (!auth) return;
        const { taskId, body } = await readJsonBody(req);
        const cleanBody = String(body || '').trim().slice(0, 1000);
        if (!taskId || !cleanBody) {
          sendJson(res, 400, { error: 'Yorum metni boş olamaz.' });
          return;
        }
        const task = db.tasks.find((t) => t.id === taskId);
        if (!task) {
          sendJson(res, 404, { error: 'Görev bulunamadı.' });
          return;
        }
        if (auth.member.role !== 'captain' && (!task.published || task.assignee_id !== auth.member.id)) {
          sendJson(res, 403, { error: 'Bu göreve yorum ekleme yetkin yok.' });
          return;
        }
        const comment = {
          id: crypto.randomUUID(),
          task_id: task.id,
          author_id: auth.member.id,
          author_name: auth.member.display_name,
          author_role: auth.member.role,
          body: cleanBody,
          created_at: new Date().toISOString(),
        };
        db.taskComments.push(comment);
        sendJson(res, 201, { comment });
        return;
      }

      if (pathname.startsWith('/api/task-comments/') && req.method === 'DELETE') {
        const auth = requireActiveMember(req, res);
        if (!auth) return;
        const commentId = decodeURIComponent(pathname.slice('/api/task-comments/'.length));
        const idx = db.taskComments.findIndex((c) => c.id === commentId);
        if (idx < 0) {
          sendJson(res, 404, { error: 'Yorum bulunamadı.' });
          return;
        }
        const comment = db.taskComments[idx];
        if (auth.member.role !== 'captain' && comment.author_id !== auth.member.id) {
          sendJson(res, 403, { error: 'Yalnızca kendi yorumunu silebilirsin.' });
          return;
        }
        db.taskComments.splice(idx, 1);
        sendJson(res, 204, null);
        return;
      }

      // 8. Ortak Alan (Yalnızca aktif onaylı üyelere açık!)
      if (pathname === '/api/shared-items' && req.method === 'GET') {
        const auth = requireActiveMember(req, res);
        if (!auth) return;
        const sorted = [...db.sharedItems].sort((a, b) => Number(b.pinned) - Number(a.pinned));
        sendJson(res, 200, { sharedItems: sorted });
        return;
      }

      if (pathname === '/api/shared-items' && req.method === 'POST') {
        const auth = requireActiveCaptain(req, res);
        if (!auth) return;
        const body = await readJsonBody(req);
        if (!body.title?.trim() || !body.category) {
          sendJson(res, 400, { error: 'Kategori ve başlık zorunludur.' });
          return;
        }
        const created = {
          id: crypto.randomUUID(),
          category: body.category,
          title: body.title.trim(),
          summary: (body.summary || '').trim(),
          event_label: (body.eventLabel || '').trim(),
          event_date: body.eventDate?.trim() || null,
          subteam_scope: (body.subteamScope || 'Tüm Takım').trim(),
          decisions: Array.isArray(body.decisions) ? body.decisions : [],
          external_url: (body.externalUrl || '').trim(),
          pinned: Boolean(body.pinned),
          created_at: new Date().toISOString(),
        };
        db.sharedItems.unshift(created);
        sendJson(res, 201, { sharedItem: created });
        return;
      }

      if (pathname.startsWith('/api/shared-items/') && req.method === 'PATCH') {
        const auth = requireActiveCaptain(req, res);
        if (!auth) return;
        const itemId = decodeURIComponent(pathname.slice('/api/shared-items/'.length));
        const existing = db.sharedItems.find((item) => item.id === itemId);
        if (!existing) {
          sendJson(res, 404, { error: 'Kayıt bulunamadı.' });
          return;
        }
        const body = await readJsonBody(req);
        if (body.category) existing.category = body.category;
        if (body.title) existing.title = body.title.trim();
        if (body.summary !== undefined) existing.summary = String(body.summary).trim();
        if (body.eventLabel !== undefined) existing.event_label = String(body.eventLabel).trim();
        if (body.eventDate !== undefined) existing.event_date = body.eventDate?.trim() || null;
        if (body.subteamScope !== undefined) existing.subteam_scope = (body.subteamScope || 'Tüm Takım').trim();
        if (Array.isArray(body.decisions)) existing.decisions = body.decisions;
        if (body.externalUrl !== undefined) existing.external_url = String(body.externalUrl).trim();
        if (body.pinned !== undefined) existing.pinned = Boolean(body.pinned);
        sendJson(res, 200, { sharedItem: existing });
        return;
      }

      if (pathname.startsWith('/api/shared-items/') && req.method === 'DELETE') {
        const auth = requireActiveCaptain(req, res);
        if (!auth) return;
        const itemId = decodeURIComponent(pathname.slice('/api/shared-items/'.length));
        const idx = db.sharedItems.findIndex((item) => item.id === itemId);
        if (idx < 0) {
          sendJson(res, 404, { error: 'Kayıt bulunamadı.' });
          return;
        }
        db.sharedItems.splice(idx, 1);
        sendJson(res, 204, null);
        return;
      }

      // 8b. Takım Rehberi (Aktif üyelere yalnız ad, alt ekip ve rol; e-posta/Drive ID asla dönülmez!)
      if (pathname === '/api/team-directory' && req.method === 'GET') {
        const auth = requireActiveMember(req, res);
        if (!auth) return;
        const directory = db.members
          .filter((m) => m.status === 'active')
          .map((m) => {
            const visible = m.contact_visible !== false;
            return {
              id: m.id,
              displayName: m.display_name,
              subteam: m.subteam,
              role: m.role,
              bio: m.bio || '',
              contactVisible: visible,
              contactEmail: visible ? (m.contact_email || '') : '',
              phone: visible ? (m.phone || '') : '',
              discordHandle: visible ? (m.discord_handle || '') : '',
              githubUrl: visible ? (m.github_url || '') : '',
              linkedinUrl: visible ? (m.linkedin_url || '') : '',
            };
          })
          .sort((a, b) => {
            if (a.role !== b.role) return a.role === 'captain' ? -1 : 1;
            return a.subteam.localeCompare(b.subteam, 'tr') || a.displayName.localeCompare(b.displayName, 'tr');
          });
        sendJson(res, 200, { directory });
        return;
      }

      // 8b-2. Kişisel Profil Güncelleme (yalnız kendi aktif üyeliği)
      if (pathname === '/api/profile' && req.method === 'PATCH') {
        const auth = requireActiveMember(req, res);
        if (!auth) return;
        const body = await readJsonBody(req);
        const displayName = String(body.displayName ?? auth.member.display_name).trim().slice(0, 80);
        if (displayName.length < 2) {
          sendJson(res, 400, { error: 'Ad soyad en az 2 karakter olmalıdır.' });
          return;
        }
        const githubUrl = String(body.githubUrl || '').trim().slice(0, 200);
        const linkedinUrl = String(body.linkedinUrl || '').trim().slice(0, 200);
        if (githubUrl && !githubUrl.startsWith('https://')) {
          sendJson(res, 400, { error: 'GitHub bağlantısı https:// ile başlamalıdır.' });
          return;
        }
        if (linkedinUrl && !linkedinUrl.startsWith('https://')) {
          sendJson(res, 400, { error: 'LinkedIn bağlantısı https:// ile başlamalıdır.' });
          return;
        }
        auth.member.display_name = displayName;
        auth.member.phone = String(body.phone || '').trim().slice(0, 30);
        auth.member.contact_email = String(body.contactEmail || '').trim().slice(0, 120);
        auth.member.bio = String(body.bio || '').trim().slice(0, 240);
        auth.member.discord_handle = String(body.discordHandle || '').trim().slice(0, 60);
        auth.member.github_url = githubUrl;
        auth.member.linkedin_url = linkedinUrl;
        auth.member.contact_visible = body.contactVisible !== false;
        sendJson(res, 200, {
          profile: {
            id: auth.member.id,
            displayName: auth.member.display_name,
            subteam: auth.member.subteam,
            role: auth.member.role,
            phone: auth.member.phone,
            contactEmail: auth.member.contact_email,
            bio: auth.member.bio,
            discordHandle: auth.member.discord_handle,
            githubUrl: auth.member.github_url,
            linkedinUrl: auth.member.linkedin_url,
            contactVisible: auth.member.contact_visible,
          },
        });
        return;
      }

      // 8c. Portal İçi Gelen Kutusu (Inbox)
      if (pathname === '/api/inbox' && req.method === 'GET') {
        const auth = requireActiveMember(req, res);
        if (!auth) return;
        const events = db.inboxEvents
          .filter((e) => e.recipient_id === auth.member.id)
          .sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)));
        sendJson(res, 200, { events });
        return;
      }

      if (pathname === '/api/inbox' && req.method === 'POST') {
        const auth = requireActiveMember(req, res);
        if (!auth) return;
        const body = await readJsonBody(req);
        if (!body.recipientId || !body.title?.trim()) {
          sendJson(res, 400, { error: 'Alıcı ve başlık zorunludur.' });
          return;
        }
        const created = {
          id: crypto.randomUUID(),
          recipient_id: body.recipientId,
          actor_name: auth.member.display_name,
          event_type: body.eventType || 'info',
          title: body.title.trim().slice(0, 180),
          body: String(body.body || '').trim().slice(0, 500),
          target_tab: body.targetTab || 'my-tasks',
          target_id: body.targetId || '',
          is_read: false,
          created_at: new Date().toISOString(),
        };
        db.inboxEvents.unshift(created);
        sendJson(res, 201, { event: created });
        return;
      }

      if (pathname === '/api/inbox/read-all' && req.method === 'POST') {
        const auth = requireActiveMember(req, res);
        if (!auth) return;
        for (const ev of db.inboxEvents) {
          if (ev.recipient_id === auth.member.id) ev.is_read = true;
        }
        sendJson(res, 200, { ok: true });
        return;
      }

      if (pathname.startsWith('/api/inbox/') && pathname.endsWith('/read') && req.method === 'POST') {
        const auth = requireActiveMember(req, res);
        if (!auth) return;
        const evId = decodeURIComponent(pathname.slice('/api/inbox/'.length, -'/read'.length));
        const ev = db.inboxEvents.find((e) => e.id === evId && e.recipient_id === auth.member.id);
        if (ev) ev.is_read = true;
        sendJson(res, 200, { ok: true });
        return;
      }

      // 8d. TEKNOFEST Yarışma Kapıları (ÖTR / KTR / AHR / Saha)
      if (pathname === '/api/gates' && req.method === 'GET') {
        const auth = requireActiveMember(req, res);
        if (!auth) return;
        sendJson(res, 200, { gates: db.gateChecklists });
        return;
      }

      if (pathname === '/api/gates' && req.method === 'POST') {
        const auth = requireActiveCaptain(req, res);
        if (!auth) return;
        const body = await readJsonBody(req);
        if (!body.title?.trim() || !body.gateCode) {
          sendJson(res, 400, { error: 'Kapı ve başlık zorunludur.' });
          return;
        }
        const gate = {
          id: crypto.randomUUID(),
          gate_code: body.gateCode,
          title: body.title.trim(),
          subteam: body.subteam || 'Genel',
          status: body.status || 'not_started',
          evidence_url: body.evidenceUrl?.trim() || '',
          notes: (body.notes || '').trim(),
          sort_order: Number(body.sortOrder ?? db.gateChecklists.length + 1),
        };
        db.gateChecklists.push(gate);
        sendJson(res, 201, { gate });
        return;
      }

      if (pathname.startsWith('/api/gates/') && req.method === 'PATCH') {
        const auth = requireActiveMember(req, res);
        if (!auth) return;
        const id = decodeURIComponent(pathname.slice('/api/gates/'.length));
        const existing = db.gateChecklists.find((g) => g.id === id);
        if (!existing) {
          sendJson(res, 404, { error: 'Kapı maddesi bulunamadı.' });
          return;
        }
        const body = await readJsonBody(req);
        if (body.title && auth.member.role === 'captain') existing.title = body.title.trim();
        if (body.subteam && auth.member.role === 'captain') existing.subteam = body.subteam;
        if (body.gateCode && auth.member.role === 'captain') existing.gate_code = body.gateCode;
        if (body.status) existing.status = body.status;
        if (body.evidenceUrl !== undefined) existing.evidence_url = String(body.evidenceUrl || '').trim();
        if (body.notes !== undefined) existing.notes = String(body.notes || '').trim();
        sendJson(res, 200, { gate: existing });
        return;
      }

      if (pathname.startsWith('/api/gates/') && req.method === 'DELETE') {
        const auth = requireActiveCaptain(req, res);
        if (!auth) return;
        const id = decodeURIComponent(pathname.slice('/api/gates/'.length));
        const idx = db.gateChecklists.findIndex((g) => g.id === id);
        if (idx >= 0) db.gateChecklists.splice(idx, 1);
        sendJson(res, 204, null);
        return;
      }

      // 8e. Oryantasyon Kontrol Listesi
      if (pathname === '/api/onboarding' && req.method === 'GET') {
        const auth = requireActiveMember(req, res);
        if (!auth) return;
        const steps = [...(db.onboardingProgress.get(auth.member.id) ?? [])];
        sendJson(res, 200, { steps });
        return;
      }

      if (pathname === '/api/onboarding' && req.method === 'POST') {
        const auth = requireActiveMember(req, res);
        if (!auth) return;
        const { stepKey, completed } = await readJsonBody(req);
        if (!stepKey) {
          sendJson(res, 400, { error: 'Adım anahtarı zorunludur.' });
          return;
        }
        let set = db.onboardingProgress.get(auth.member.id);
        if (!set) {
          set = new Set();
          db.onboardingProgress.set(auth.member.id, set);
        }
        if (completed) set.add(stepKey);
        else set.delete(stepKey);
        sendJson(res, 200, { steps: [...set] });
        return;
      }

      // 8f. Kütle Bütçesi & BOM, Test Kayıtları, Risk Matrisi
      if (pathname === '/api/bom' && req.method === 'GET') {
        const auth = requireActiveMember(req, res);
        if (!auth) return;
        sendJson(res, 200, { items: db.bomItems });
        return;
      }

      if (pathname === '/api/bom' && req.method === 'POST') {
        const auth = requireActiveMember(req, res);
        if (!auth) return;
        const body = await readJsonBody(req);
        if (!body.partName?.trim()) {
          sendJson(res, 400, { error: 'Parça adı zorunludur.' });
          return;
        }
        const item = {
          id: crypto.randomUUID(),
          subsystem: body.subsystem || 'Genel',
          part_name: body.partName.trim(),
          part_type: body.partType === 'srad' ? 'srad' : 'cots',
          quantity: Math.max(1, Number(body.quantity || 1)),
          unit_mass_g: Math.max(0, Number(body.unitMassG || 0)),
          unit_cost_try: Math.max(0, Number(body.unitCostTry || 0)),
          procurement_status: body.procurementStatus || 'planned',
          revision: (body.revision || 'Rev A').trim(),
          supplier_url: (body.supplierUrl || '').trim(),
          notes: (body.notes || '').trim(),
        };
        db.bomItems.unshift(item);
        sendJson(res, 201, { item });
        return;
      }

      if (pathname.startsWith('/api/bom/') && req.method === 'PATCH') {
        const auth = requireActiveMember(req, res);
        if (!auth) return;
        const id = decodeURIComponent(pathname.slice('/api/bom/'.length));
        const existing = db.bomItems.find((i) => i.id === id);
        if (!existing) {
          sendJson(res, 404, { error: 'BOM kalemi bulunamadı.' });
          return;
        }
        const body = await readJsonBody(req);
        if (body.subsystem) existing.subsystem = body.subsystem;
        if (body.partName) existing.part_name = body.partName.trim();
        if (body.partType) existing.part_type = body.partType;
        if (body.quantity !== undefined) existing.quantity = Math.max(1, Number(body.quantity));
        if (body.unitMassG !== undefined) existing.unit_mass_g = Math.max(0, Number(body.unitMassG));
        if (body.unitCostTry !== undefined) existing.unit_cost_try = Math.max(0, Number(body.unitCostTry));
        if (body.procurementStatus) existing.procurement_status = body.procurementStatus;
        if (body.revision !== undefined) existing.revision = String(body.revision).trim();
        if (body.supplierUrl !== undefined) existing.supplier_url = String(body.supplierUrl || '').trim();
        if (body.notes !== undefined) existing.notes = String(body.notes || '').trim();
        sendJson(res, 200, { item: existing });
        return;
      }

      if (pathname.startsWith('/api/bom/') && req.method === 'DELETE') {
        const auth = requireActiveCaptain(req, res);
        if (!auth) return;
        const id = decodeURIComponent(pathname.slice('/api/bom/'.length));
        const idx = db.bomItems.findIndex((i) => i.id === id);
        if (idx >= 0) db.bomItems.splice(idx, 1);
        sendJson(res, 204, null);
        return;
      }

      if (pathname === '/api/tests' && req.method === 'GET') {
        const auth = requireActiveMember(req, res);
        if (!auth) return;
        sendJson(res, 200, { tests: db.testLogs });
        return;
      }

      if (pathname === '/api/tests' && req.method === 'POST') {
        const auth = requireActiveMember(req, res);
        if (!auth) return;
        const body = await readJsonBody(req);
        if (!body.title?.trim() || !body.testDate) {
          sendJson(res, 400, { error: 'Test başlığı ve tarihi zorunludur.' });
          return;
        }
        const test = {
          id: crypto.randomUUID(),
          title: body.title.trim(),
          subsystem: body.subsystem || 'Genel',
          test_date: body.testDate,
          result: body.result || 'planned',
          summary: (body.summary || '').trim(),
          evidence_url: (body.evidenceUrl || '').trim(),
        };
        db.testLogs.unshift(test);
        sendJson(res, 201, { test });
        return;
      }

      if (pathname.startsWith('/api/tests/') && req.method === 'PATCH') {
        const auth = requireActiveMember(req, res);
        if (!auth) return;
        const id = decodeURIComponent(pathname.slice('/api/tests/'.length));
        const existing = db.testLogs.find((t) => t.id === id);
        if (!existing) {
          sendJson(res, 404, { error: 'Test kaydı bulunamadı.' });
          return;
        }
        const body = await readJsonBody(req);
        if (body.title) existing.title = body.title.trim();
        if (body.subsystem) existing.subsystem = body.subsystem;
        if (body.testDate) existing.test_date = body.testDate;
        if (body.result) existing.result = body.result;
        if (body.summary !== undefined) existing.summary = String(body.summary || '').trim();
        if (body.evidenceUrl !== undefined) existing.evidence_url = String(body.evidenceUrl || '').trim();
        sendJson(res, 200, { test: existing });
        return;
      }

      if (pathname.startsWith('/api/tests/') && req.method === 'DELETE') {
        const auth = requireActiveCaptain(req, res);
        if (!auth) return;
        const id = decodeURIComponent(pathname.slice('/api/tests/'.length));
        const idx = db.testLogs.findIndex((t) => t.id === id);
        if (idx >= 0) db.testLogs.splice(idx, 1);
        sendJson(res, 204, null);
        return;
      }

      if (pathname === '/api/risks' && req.method === 'GET') {
        const auth = requireActiveMember(req, res);
        if (!auth) return;
        sendJson(res, 200, { risks: db.riskItems });
        return;
      }

      if (pathname === '/api/risks' && req.method === 'POST') {
        const auth = requireActiveMember(req, res);
        if (!auth) return;
        const body = await readJsonBody(req);
        if (!body.title?.trim()) {
          sendJson(res, 400, { error: 'Risk başlığı zorunludur.' });
          return;
        }
        const risk = {
          id: crypto.randomUUID(),
          title: body.title.trim(),
          subsystem: body.subsystem || 'Genel',
          likelihood: Math.min(5, Math.max(1, Number(body.likelihood || 2))),
          impact: Math.min(5, Math.max(1, Number(body.impact || 3))),
          mitigation: (body.mitigation || '').trim(),
          status: body.status || 'open',
        };
        db.riskItems.unshift(risk);
        sendJson(res, 201, { risk });
        return;
      }

      if (pathname.startsWith('/api/risks/') && req.method === 'PATCH') {
        const auth = requireActiveMember(req, res);
        if (!auth) return;
        const id = decodeURIComponent(pathname.slice('/api/risks/'.length));
        const existing = db.riskItems.find((r) => r.id === id);
        if (!existing) {
          sendJson(res, 404, { error: 'Risk kaydı bulunamadı.' });
          return;
        }
        const body = await readJsonBody(req);
        if (body.title) existing.title = body.title.trim();
        if (body.subsystem) existing.subsystem = body.subsystem;
        if (body.likelihood !== undefined) existing.likelihood = Math.min(5, Math.max(1, Number(body.likelihood)));
        if (body.impact !== undefined) existing.impact = Math.min(5, Math.max(1, Number(body.impact)));
        if (body.mitigation !== undefined) existing.mitigation = String(body.mitigation || '').trim();
        if (body.status) existing.status = body.status;
        sendJson(res, 200, { risk: existing });
        return;
      }

      if (pathname.startsWith('/api/risks/') && req.method === 'DELETE') {
        const auth = requireActiveCaptain(req, res);
        if (!auth) return;
        const id = decodeURIComponent(pathname.slice('/api/risks/'.length));
        const idx = db.riskItems.findIndex((r) => r.id === id);
        if (idx >= 0) db.riskItems.splice(idx, 1);
        sendJson(res, 204, null);
        return;
      }

      // 8g. Drive Belgeleri Deposu (Aktif üyeler okur, yalnızca kaptan ekler/düzenler/siler)
      if (pathname === '/api/documents' && req.method === 'GET') {
        const auth = requireActiveMember(req, res);
        if (!auth) return;
        const sorted = [...db.driveDocuments].sort(
          (a, b) => Number(b.pinned) - Number(a.pinned)
            || Number(a.sort_order ?? 100) - Number(b.sort_order ?? 100)
            || String(a.title).localeCompare(String(b.title), 'tr'),
        );
        sendJson(res, 200, { documents: sorted });
        return;
      }

      if (pathname === '/api/documents' && req.method === 'POST') {
        const auth = requireActiveCaptain(req, res);
        if (!auth) return;
        const body = await readJsonBody(req);
        if (!body.title?.trim() || !body.driveUrl?.trim()) {
          sendJson(res, 400, { error: 'Belge başlığı ve Drive bağlantısı zorunludur.' });
          return;
        }
        const doc = {
          id: crypto.randomUUID(),
          title: body.title.trim(),
          description: String(body.description || '').trim(),
          folder_path: String(body.folderPath || 'Genel').trim(),
          category: body.category || 'other',
          drive_file_id: body.driveFileId?.trim() || null,
          drive_url: body.driveUrl.trim(),
          mime_type: String(body.mimeType || 'application/pdf').trim(),
          file_size_bytes: Math.max(0, Number(body.fileSizeBytes || 0)),
          gate_tags: Array.isArray(body.gateTags) ? body.gateTags : [],
          subteam_scope: String(body.subteamScope || 'Tüm Takım').trim(),
          pinned: Boolean(body.pinned),
          sort_order: Number(body.sortOrder ?? 100),
        };
        db.driveDocuments.push(doc);
        sendJson(res, 201, { document: doc });
        return;
      }

      if (pathname.startsWith('/api/documents/') && req.method === 'PATCH') {
        const auth = requireActiveCaptain(req, res);
        if (!auth) return;
        const id = decodeURIComponent(pathname.slice('/api/documents/'.length));
        const existing = db.driveDocuments.find((d) => d.id === id);
        if (!existing) {
          sendJson(res, 404, { error: 'Belge bulunamadı.' });
          return;
        }
        const body = await readJsonBody(req);
        if (body.title) existing.title = body.title.trim();
        if (body.description !== undefined) existing.description = String(body.description || '').trim();
        if (body.folderPath !== undefined) existing.folder_path = String(body.folderPath || 'Genel').trim();
        if (body.category) existing.category = body.category;
        if (body.driveFileId !== undefined) existing.drive_file_id = body.driveFileId?.trim() || null;
        if (body.driveUrl) existing.drive_url = body.driveUrl.trim();
        if (body.mimeType) existing.mime_type = body.mimeType.trim();
        if (body.fileSizeBytes !== undefined) existing.file_size_bytes = Math.max(0, Number(body.fileSizeBytes || 0));
        if (Array.isArray(body.gateTags)) existing.gate_tags = body.gateTags;
        if (body.subteamScope !== undefined) existing.subteam_scope = String(body.subteamScope || 'Tüm Takım').trim();
        if (body.pinned !== undefined) existing.pinned = Boolean(body.pinned);
        if (body.sortOrder !== undefined) existing.sort_order = Number(body.sortOrder);
        sendJson(res, 200, { document: existing });
        return;
      }

      if (pathname.startsWith('/api/documents/') && req.method === 'DELETE') {
        const auth = requireActiveCaptain(req, res);
        if (!auth) return;
        const id = decodeURIComponent(pathname.slice('/api/documents/'.length));
        const idx = db.driveDocuments.findIndex((d) => d.id === id);
        if (idx < 0) {
          sendJson(res, 404, { error: 'Belge bulunamadı.' });
          return;
        }
        db.driveDocuments.splice(idx, 1);
        sendJson(res, 204, null);
        return;
      }

      // 8h. Yerel doğrulama belge önizleme uç noktası
      if (pathname.startsWith('/api/local/preview/') && req.method === 'GET') {
        const slug = decodeURIComponent(pathname.slice('/api/local/preview/'.length));
        if (slug.endsWith('.svg')) {
          const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 720 420" width="720" height="420">
  <rect width="720" height="420" rx="18" fill="#f7f7f7"/>
  <rect x="230" y="28" width="260" height="54" rx="14" fill="#58cc02"/>
  <text x="360" y="60" font-family="system-ui, sans-serif" font-size="17" font-weight="800" fill="#ffffff" text-anchor="middle">CORE Roket 2027 · Takım Kaptanı</text>
  <path d="M360 82 V116 M108 116 H612 M108 116 V142 M276 116 V142 M444 116 V142 M612 116 V142" stroke="#cecece" stroke-width="3" fill="none"/>
  <rect x="40" y="142" width="136" height="54" rx="12" fill="#ddf4ff" stroke="#84d8ff" stroke-width="2"/>
  <text x="108" y="174" font-family="system-ui, sans-serif" font-size="14" font-weight="800" fill="#1899d6" text-anchor="middle">PCB</text>
  <rect x="208" y="142" width="136" height="54" rx="12" fill="#eef2ff" stroke="#a5b4fc" stroke-width="2"/>
  <text x="276" y="174" font-family="system-ui, sans-serif" font-size="14" font-weight="800" fill="#4338ca" text-anchor="middle">Arayüz</text>
  <rect x="376" y="142" width="136" height="54" rx="12" fill="#fff5d6" stroke="#ffd966" stroke-width="2"/>
  <text x="444" y="174" font-family="system-ui, sans-serif" font-size="14" font-weight="800" fill="#b26e00" text-anchor="middle">Analiz</text>
  <rect x="544" y="142" width="136" height="54" rx="12" fill="#ffffff" stroke="#cecece" stroke-width="2"/>
  <text x="612" y="174" font-family="system-ui, sans-serif" font-size="14" font-weight="800" fill="#3c3c3c" text-anchor="middle">Çizim</text>
  <rect x="40" y="218" width="136" height="54" rx="12" fill="#e9f9d8" stroke="#a6e26f" stroke-width="2"/>
  <text x="108" y="250" font-family="system-ui, sans-serif" font-size="13" font-weight="800" fill="#46a302" text-anchor="middle">Özgün Ayrılma</text>
  <rect x="208" y="218" width="136" height="54" rx="12" fill="#ddf4ff" stroke="#84d8ff" stroke-width="2"/>
  <text x="276" y="250" font-family="system-ui, sans-serif" font-size="14" font-weight="800" fill="#1899d6" text-anchor="middle">Simülasyon</text>
  <rect x="376" y="218" width="136" height="54" rx="12" fill="#ddf4ff" stroke="#84d8ff" stroke-width="2"/>
  <text x="444" y="250" font-family="system-ui, sans-serif" font-size="14" font-weight="800" fill="#1899d6" text-anchor="middle">Haberleşme</text>
  <rect x="544" y="218" width="136" height="54" rx="12" fill="#fff5d6" stroke="#ffd966" stroke-width="2"/>
  <text x="612" y="250" font-family="system-ui, sans-serif" font-size="13" font-weight="800" fill="#b26e00" text-anchor="middle">Bilimsel Görev</text>
  <text x="360" y="346" font-family="system-ui, sans-serif" font-size="14" font-weight="600" fill="#6f6f6f" text-anchor="middle">Yerel Önizleme · CORE Roket 2027 Takım Organizasyon Şeması</text>
</svg>`;
          res.writeHead(200, { 'Content-Type': 'image/svg+xml; charset=utf-8' });
          res.end(svg);
          return;
        }
        if (slug.endsWith('.zip')) {
          res.writeHead(200, {
            'Content-Type': 'application/zip',
            'Content-Disposition': `attachment; filename="${slug.replace(/[^A-Za-z0-9._-]/g, '_')}"`,
          });
          res.end(Buffer.from('PK\x05\x06' + '\x00'.repeat(18), 'latin1'));
          return;
        }
        const matched = db.driveDocuments.find((d) => String(d.drive_url).endsWith(`/${slug}`));
        const docTitle = matched?.title || `Belge Önizleme: ${slug}`;
        const docDesc = matched?.description || 'CORE Roket 2027 yerel doğrulama belge önizlemesi.';
        const docFolder = matched?.folder_path || 'Drive';
        const html = `<!doctype html>
<html lang="tr">
<head><meta charset="utf-8"><title>${docTitle}</title>
<style>
  body { font-family: system-ui, -apple-system, sans-serif; margin: 0; padding: 28px; background: #f7f7f7; color: #3c3c3c; line-height: 1.6; }
  .sheet { max-width: 720px; margin: 0 auto; background: #fff; border: 2px solid #e5e5e5; border-radius: 16px; padding: 28px; }
  .tag { display: inline-block; padding: 3px 10px; border-radius: 999px; background: #ddf4ff; color: #1899d6; font-size: 12px; font-weight: 800; }
  h1 { margin: 12px 0 8px; font-size: 22px; }
  p { color: #555; }
  .box { margin-top: 18px; padding: 14px 16px; border-radius: 12px; background: #f7f7f7; border-left: 4px solid #58cc02; }
</style>
</head>
<body>
  <div class="sheet">
    <span class="tag">${docFolder}</span>
    <h1>${docTitle}</h1>
    <p>${docDesc}</p>
    <div class="box">
      <strong>Yerel Doğrulama Önizlemesi</strong>
      <p style="margin:6px 0 0;">Üretim ortamında bu alan doğrudan Google Drive önizleme akışını (PDF, DOCX, E-Tablo, Görsel veya Klasör) site içindeki sağ zarf veya tam ekran panelde gösterir.</p>
    </div>
  </div>
</body>
</html>`;
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
        res.end(html);
        return;
      }

      // 9. Kaptan Üye Yönetimi
      if (pathname === '/api/members' && req.method === 'GET') {
        const auth = requireActiveCaptain(req, res);
        if (!auth) return;
        sendJson(res, 200, { members: db.members });
        return;
      }

      if (pathname === '/api/members' && req.method === 'POST') {
        const auth = requireActiveCaptain(req, res);
        if (!auth) return;
        const body = await readJsonBody(req);
        const email = (body.email || '').trim().toLowerCase();
        if (!email || !body.displayName?.trim()) {
          sendJson(res, 400, { error: 'Üye adı ve Google e-posta adresi zorunludur.' });
          return;
        }
        if (db.members.some((m) => m.email === email)) {
          sendJson(res, 409, { error: 'Bu e-posta adresi zaten kayıtlı.' });
          return;
        }
        const folderId = body.driveFolderId?.trim() || `sandbox_folder_${crypto.randomUUID().slice(0, 8)}`;
        const member = {
          id: crypto.randomUUID(),
          email,
          display_name: body.displayName.trim(),
          subteam: (body.subteam || 'Genel').trim(),
          role: body.role === 'captain' ? 'captain' : 'member',
          status: body.status || 'active',
          drive_folder_id: folderId,
          drive_folder_label: body.driveFolderLabel?.trim() || `Özel Test Alanı / ${body.displayName.trim()}`,
          picker_bound_at: null,
          phone: '',
          contact_email: '',
          bio: '',
          discord_handle: '',
          github_url: '',
          linkedin_url: '',
          contact_visible: true,
        };
        db.members.push(member);
        db.simulatedFolders.set(folderId, {
          id: folderId,
          name: member.display_name,
          mimeType: 'application/vnd.google-apps.folder',
          parents: [db.parentFolderId],
          trashed: false,
          ownerMemberId: member.id,
          allowedMemberIds: new Set([member.id, auth.member.id]),
          revokedForOwner: false,
        });
        sendJson(res, 201, { member });
        return;
      }

      if (pathname.startsWith('/api/members/') && req.method === 'PATCH') {
        const auth = requireActiveCaptain(req, res);
        if (!auth) return;
        const memberId = decodeURIComponent(pathname.slice('/api/members/'.length));
        const existing = db.members.find((m) => m.id === memberId);
        if (!existing) {
          sendJson(res, 404, { error: 'Üye bulunamadı.' });
          return;
        }
        const body = await readJsonBody(req);
        if (body.displayName) existing.display_name = body.displayName.trim();
        if (body.email) existing.email = body.email.trim().toLowerCase();
        if (body.subteam) existing.subteam = body.subteam.trim();
        if (body.role === 'captain' || body.role === 'member') existing.role = body.role;
        if (body.status) existing.status = body.status;
        if (body.driveFolderId !== undefined) {
          existing.drive_folder_id = body.driveFolderId?.trim() || null;
          if (existing.drive_folder_id && !db.simulatedFolders.has(existing.drive_folder_id)) {
            db.simulatedFolders.set(existing.drive_folder_id, {
              id: existing.drive_folder_id,
              name: existing.display_name,
              mimeType: 'application/vnd.google-apps.folder',
              parents: [db.parentFolderId],
              trashed: false,
              ownerMemberId: existing.id,
              allowedMemberIds: new Set([existing.id, auth.member.id]),
              revokedForOwner: false,
            });
          }
        }
        if (body.driveFolderLabel !== undefined) {
          existing.drive_folder_label = body.driveFolderLabel?.trim() || null;
        }
        sendJson(res, 200, { member: existing });
        return;
      }

      // 10. Bellek içi Google Drive v3 protokol simülatörü
      if (pathname.startsWith('/local-drive/')) {
        if (pathname.startsWith('/local-drive/view/') && req.method === 'GET') {
          const fileId = decodeURIComponent(pathname.slice('/local-drive/view/'.length));
          const auth = resolvePortalSession(req);
          const simFile = db.simulatedFiles.get(fileId);
          if (!simFile) {
            res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }).end('Dosya bulunamadı.');
            return;
          }
          const parentFolder = db.simulatedFolders.get(simFile.parents?.[0]);
          if (auth && (!parentFolder?.allowedMemberIds.has(auth.member.id) || auth.member.status !== 'active')) {
            res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' }).end('Bu dosyaya erişim iznin yok.');
            return;
          }
          res.writeHead(200, { 'Content-Type': `${simFile.mimeType}; charset=utf-8` });
          res.end(simFile.contentBuffer);
          return;
        }

        const dToken = getBearerToken(req);
        const callerMemberId = db.driveTokens.get(dToken);
        if (!callerMemberId) {
          sendJson(res, 401, { error: 'Invalid Credentials' });
          return;
        }
        const caller = db.members.find((m) => m.id === callerMemberId);
        if (!caller || caller.status !== 'active') {
          sendJson(res, 403, { error: 'Forbidden' });
          return;
        }

        if (pathname === '/local-drive/drive/v3/about' && req.method === 'GET') {
          sendJson(res, 200, { user: { emailAddress: caller.email } });
          return;
        }

        if (pathname === '/local-drive/drive/v3/files/generateIds' && req.method === 'GET') {
          sendJson(res, 200, { ids: [`simfile_${crypto.randomUUID().replace(/-/g, '').slice(0, 18)}`] });
          return;
        }

        if (pathname === '/local-drive/upload/drive/v3/files' && req.method === 'POST') {
          const rawBuf = await readBodyBuffer(req);
          const { metadata, contentBuffer } = parseMultipartUpload(rawBuf, req.headers['content-type']);
          const targetFolderId = metadata.parents?.[0];
          const folder = db.simulatedFolders.get(targetFolderId);

          if (!folder || !folder.allowedMemberIds.has(callerMemberId) || folder.revokedForOwner) {
            sendJson(res, 403, { error: 'Insufficient permissions for target folder' });
            return;
          }

          if (metadata.id && db.simulatedFiles.has(metadata.id)) {
            sendJson(res, 409, { error: 'File ID already exists' });
            return;
          }

          const allocatedId = metadata.id || `simfile_${crypto.randomUUID().slice(0, 12)}`;
          db.simulatedFiles.set(allocatedId, {
            id: allocatedId,
            name: metadata.name,
            mimeType: metadata.mimeType || 'application/octet-stream',
            parents: [targetFolderId],
            size: String(contentBuffer.length),
            trashed: false,
            contentBuffer,
          });

          if (db.faultInjection.dropAfterCreateOnce) {
            db.faultInjection.dropAfterCreateOnce = false;
            req.socket.destroy();
            return;
          }

          sendJson(res, 200, { id: allocatedId });
          return;
        }

        if (pathname.startsWith('/local-drive/upload/drive/v3/files/') && req.method === 'PATCH') {
          const fileId = decodeURIComponent(pathname.slice('/local-drive/upload/drive/v3/files/'.length));
          const existing = db.simulatedFiles.get(fileId);
          if (!existing) {
            sendJson(res, 404, { error: 'File not found' });
            return;
          }
          const folder = db.simulatedFolders.get(existing.parents?.[0]);
          if (!folder || !folder.allowedMemberIds.has(callerMemberId) || folder.revokedForOwner) {
            sendJson(res, 403, { error: 'Insufficient permissions' });
            return;
          }
          const rawBuf = await readBodyBuffer(req);
          existing.contentBuffer = rawBuf;
          existing.size = String(rawBuf.length);
          sendJson(res, 200, { id: existing.id });
          return;
        }

        if (pathname.startsWith('/local-drive/drive/v3/files/') && req.method === 'GET') {
          const targetId = decodeURIComponent(pathname.slice('/local-drive/drive/v3/files/'.length));
          if (db.simulatedFolders.has(targetId)) {
            const folder = db.simulatedFolders.get(targetId);
            if (!folder.allowedMemberIds.has(callerMemberId) || folder.revokedForOwner) {
              sendJson(res, 403, { error: 'Folder access denied' });
              return;
            }
            sendJson(res, 200, {
              id: folder.id,
              name: folder.name,
              mimeType: folder.mimeType,
              parents: folder.parents,
              trashed: folder.trashed,
              isAppAuthorized: true,
              capabilities: { canAddChildren: true },
            });
            return;
          }

          const file = db.simulatedFiles.get(targetId);
          if (!file) {
            sendJson(res, 404, { error: 'File not found' });
            return;
          }
          const parentFolder = db.simulatedFolders.get(file.parents?.[0]);
          if (!parentFolder || !parentFolder.allowedMemberIds.has(callerMemberId) || parentFolder.revokedForOwner) {
            sendJson(res, 403, { error: 'File access denied' });
            return;
          }
          sendJson(res, 200, {
            id: file.id,
            name: file.name,
            mimeType: file.mimeType,
            parents: file.parents,
            size: file.size,
            trashed: file.trashed,
          });
          return;
        }
      }

      // 11. Statik portal dosyaları
      const staticEntry = STATIC_FILES.get(pathname);
      if (staticEntry && req.method === 'GET') {
        const [relFile, mime] = staticEntry;
        const contents = await readFile(path.join(ROOT_DIR, relFile));
        res.writeHead(200, { 'Content-Type': mime });
        res.end(contents);
        return;
      }

      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }).end('Bulunamadı');
    } catch (err) {
      sendJson(res, err.status || 500, { error: err.message || 'Sunucu hatası.' });
    }
  });

  return { server, db };
}

const isDirectRun =
  process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isDirectRun) {
  const port = Number(process.env.PORT || 4173);
  const { server } = await createLocalPortalServer();
  server.on('error', (err) => {
    if (err.code === 'EADDRINUSE') {
      console.error(
        `Port ${port} şu anda kullanımda (eski pilot sunucusu açık olabilir). ` +
        `Eski sunucuyu kapatıp tekrar deneyebilir veya farklı port için PORT=4174 npm start çalıştırabilirsin.`,
      );
      process.exit(1);
    }
    throw err;
  });
  server.listen(port, '127.0.0.1', () => {
    console.log(`CORE Roket 2027 Portal (yerel doğrulama): http://localhost:${port}`);
  });
}
