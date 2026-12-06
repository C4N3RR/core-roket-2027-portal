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
  ['/src/main.mjs', ['src/main.mjs', 'text/javascript; charset=utf-8']],
  ['/src/backend.mjs', ['src/backend.mjs', 'text/javascript; charset=utf-8']],
  ['/src/drive.mjs', ['src/drive.mjs', 'text/javascript; charset=utf-8']],
  ['/src/ui-helpers.mjs', ['src/ui-helpers.mjs', 'text/javascript; charset=utf-8']],
  ['/src/icons.mjs', ['src/icons.mjs', 'text/javascript; charset=utf-8']],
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
      subteam: 'Aviyonik',
      role: 'member',
      status: 'active',
      drive_folder_id: member1FolderId,
      drive_folder_label: 'Özel Test Alanı / Caner',
      picker_bound_at: null,
    },
    {
      id: '11111111-1111-4111-8111-111111111102',
      email: 'uye2.test@example.com',
      display_name: 'Deniz (2. Test Üyesi)',
      subteam: 'İtki',
      role: 'member',
      status: 'active',
      drive_folder_id: member2FolderId,
      drive_folder_label: 'Özel Test Alanı / Deniz',
      picker_bound_at: null,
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
      subteam: 'Yapısal',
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
      week_code: '2026-W50',
      week_label: 'Bu hafta · 7–13 Aralık',
      assignee_id: members[0].id,
      title: 'Kaynak özeti',
      description: 'Uçuş bilgisayarı ve LoRa telemetri modülü için güncel literatür karşılaştırmasını tamamla.',
      expected_output: 'Aviyonik telemetri literatür taraması — tek sayfa PDF veya metin özeti',
      due_date: '2026-12-11',
      priority: 'high',
      subteam_tag: 'Aviyonik',
      resource_links: [
        { title: 'Özet Şablonu (Test)', url: 'https://example.com/core-2027-ozet-sablonu.pdf' },
      ],
      published: true,
      updated_at: '2026-12-06T00:00:00Z',
    },
    {
      id: '22222222-2222-4222-8222-222222222202',
      week_code: '2026-W50',
      week_label: 'Bu hafta · 7–13 Aralık',
      assignee_id: members[1].id,
      title: 'Not özeti',
      description: 'Yanma odası basınç ölçüm sensörü seçimi ve test standı kararlarını özetle.',
      expected_output: 'İtki alt ekip toplantı karar özeti (PDF / TXT)',
      due_date: '2026-12-12',
      priority: 'normal',
      subteam_tag: 'İtki',
      resource_links: [],
      published: true,
      updated_at: '2026-12-06T00:00:00Z',
    },
  ];

  if (sandboxConfig?.accountEmail && sandboxConfig?.folderId) {
    tasks.push({
      id: '22222222-2222-4222-8222-222222222299',
      week_code: '2026-W50',
      week_label: 'Bu hafta · 7–13 Aralık',
      assignee_id: '11111111-1111-4111-8111-111111111199',
      title: 'Kaynak özeti (Kişisel Drive Testi)',
      description: 'Özel test klasörüne tekilleştirilmiş yükleme doğrulaması.',
      expected_output: 'Özel kişisel test klasörüne yüklenecek deneme teslim belgesi',
      due_date: '2026-12-11',
      priority: 'normal',
      subteam_tag: 'Test Ortamı',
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

  return {
    parentFolderId,
    currentWeekCode: '2026-W50',
    members,
    tasks,
    submissions: [],
    sharedItems,
    taskComments,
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
    { key: 'caner', memberId: db.members[0].id, simToken: 'sim_drive_token_caner', label: 'Caner (Üye)', note: 'Aviyonik · Görevlerim ve teslim yükleme' },
    { key: 'uye2', memberId: db.members[1].id, simToken: 'sim_drive_token_uye2', label: 'Deniz (2. Üye)', note: 'İtki · Kişisel görev/teslim yalıtımı' },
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
          week_code: (body.weekCode || db.currentWeekCode).trim(),
          week_label: (body.weekLabel || 'Bu hafta · 7–13 Aralık').trim(),
          assignee_id: assignee.id,
          title: body.title.trim(),
          description: (body.description || '').trim(),
          expected_output: body.expectedOutput.trim(),
          due_date: body.dueDate,
          priority: ['low', 'normal', 'high'].includes(body.priority) ? body.priority : 'normal',
          subteam_tag: body.subteamTag?.trim() || assignee.subteam || null,
          resource_links: Array.isArray(body.resourceLinks) ? body.resourceLinks : [],
          published: body.published !== false,
          updated_at: new Date().toISOString(),
        };
        db.tasks.unshift(newTask);
        sendJson(res, 201, { task: newTask });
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
            week_code: (item.weekCode || db.currentWeekCode).trim(),
            week_label: (item.weekLabel || 'Bu hafta · 7–13 Aralık').trim(),
            assignee_id: assignee.id,
            title: item.title.trim(),
            description: (item.description || '').trim(),
            expected_output: item.expectedOutput.trim(),
            due_date: item.dueDate,
            priority: ['low', 'normal', 'high'].includes(item.priority) ? item.priority : 'normal',
            subteam_tag: item.subteamTag?.trim() || assignee.subteam || null,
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
        if (body.weekCode) existing.week_code = body.weekCode.trim();
        if (body.weekLabel) existing.week_label = body.weekLabel.trim();
        if (body.assigneeId) existing.assignee_id = body.assigneeId;
        if (body.title) existing.title = body.title.trim();
        if (body.description !== undefined) existing.description = String(body.description).trim();
        if (body.expectedOutput) existing.expected_output = body.expectedOutput.trim();
        if (body.dueDate) existing.due_date = body.dueDate;
        if (['low', 'normal', 'high'].includes(body.priority)) existing.priority = body.priority;
        if (body.subteamTag !== undefined) existing.subteam_tag = body.subteamTag?.trim() || null;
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

      // 7. Teslimler ve Kaptan İncelemesi
      if (pathname === '/api/submissions' && req.method === 'GET') {
        const auth = requireActiveMember(req, res);
        if (!auth) return;
        const visible = auth.member.role === 'captain'
          ? db.submissions
          : db.submissions.filter((s) => s.member_id === auth.member.id);
        sendJson(res, 200, { submissions: visible });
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
            reviewed_at: isSameRetry ? prev.reviewed_at : null,
            reviewed_by: isSameRetry ? prev.reviewed_by : null,
            submitted_at: isSameRetry ? prev.submitted_at : nowIso,
            updated_at: nowIso,
          };
          db.submissions[existingIdx] = updated;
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
          reviewed_at: null,
          reviewed_by: null,
          submitted_at: nowIso,
          updated_at: nowIso,
        };
        db.submissions.unshift(created);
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
        const { reviewStatus, reviewNote } = await readJsonBody(req);
        if (!['submitted', 'approved', 'revision_requested'].includes(reviewStatus)) {
          sendJson(res, 400, { error: 'Geçersiz inceleme durumu.' });
          return;
        }
        existing.review_status = reviewStatus;
        existing.review_note = String(reviewNote || '').trim().slice(0, 500);
        existing.reviewed_at = reviewStatus === 'submitted' ? null : new Date().toISOString();
        existing.reviewed_by = reviewStatus === 'submitted' ? null : auth.member.id;
        existing.updated_at = new Date().toISOString();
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
          .map((m) => ({
            id: m.id,
            displayName: m.display_name,
            subteam: m.subteam,
            role: m.role,
          }))
          .sort((a, b) => {
            if (a.role !== b.role) return a.role === 'captain' ? -1 : 1;
            return a.subteam.localeCompare(b.subteam, 'tr') || a.displayName.localeCompare(b.displayName, 'tr');
          });
        sendJson(res, 200, { directory });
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
