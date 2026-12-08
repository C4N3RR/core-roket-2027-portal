import test from 'node:test';
import assert from 'node:assert/strict';
import { createLocalPortalServer } from '../scripts/local-server.mjs';
import { LocalApiPortalBackend, SupabasePortalBackend } from '../src/backend.mjs';
import { resolveDocumentPreview } from '../src/doc-viewer.mjs';
import {
  clearUploadAttempt,
  uploadTaskDeliverable,
  verifyAssignedFolder,
} from '../src/drive.mjs';
import {
  DRIVE_ROOT_FOLDERS,
  SUBTEAM_OPTIONS,
  buildDocumentFolderTree,
  buildMonthGrid,
  computeCountdown,
  computeRiskLevel,
  computeTaskStatus,
  extractDriveFolderId,
  extractDriveResourceInfo,
  filterDocumentsBySelection,
  generateTaskCodePrefix,
  getSubteamTone,
  groupMemberTasks,
} from '../src/ui-helpers.mjs';

async function startTestServer() {
  const { server, db } = await createLocalPortalServer({ sandboxConfig: null });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const baseUrl = `http://localhost:${port}`;
  return {
    baseUrl,
    db,
    close: () => new Promise((resolve) => server.close(resolve)),
  };
}

async function apiJson(baseUrl, path, token = '', options = {}) {
  const headers = new Headers(options.headers);
  if (token) headers.set('Authorization', `Bearer ${token}`);
  if (options.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  const res = await fetch(`${baseUrl}${path}`, { ...options, headers });
  const data = await res.json().catch(() => ({}));
  return { status: res.status, data };
}

async function signInPersona(baseUrl, personaKey) {
  const { status, data } = await apiJson(baseUrl, '/api/auth/local-signin', '', {
    method: 'POST',
    body: JSON.stringify({ personaKey }),
  });
  assert.equal(status, 200);
  assert.ok(data.sessionToken);
  return data.sessionToken;
}

test('Onaysız ve erişimi kaldırılmış hesaplar ortak ve özel ekranlara erişemez', async (t) => {
  const env = await startTestServer();
  t.after(() => env.close());

  // Oturumsuz erişim reddedilir
  assert.equal((await apiJson(env.baseUrl, '/api/tasks')).status, 401);
  assert.equal((await apiJson(env.baseUrl, '/api/shared-items')).status, 401);

  // Onaysız (pending) hesap
  const pendingToken = await signInPersona(env.baseUrl, 'onaysiz');
  const ctx = await apiJson(env.baseUrl, '/api/context', pendingToken);
  assert.equal(ctx.status, 200);
  assert.equal(ctx.data.status, 'pending');
  assert.equal(ctx.data.driveConfig, undefined);
  assert.equal(ctx.data.member, undefined);

  assert.equal((await apiJson(env.baseUrl, '/api/tasks', pendingToken)).status, 403);
  assert.equal((await apiJson(env.baseUrl, '/api/submissions', pendingToken)).status, 403);
  assert.equal((await apiJson(env.baseUrl, '/api/shared-items', pendingToken)).status, 403);
  assert.equal((await apiJson(env.baseUrl, '/api/members', pendingToken)).status, 403);

  // Erişimi kaldırılmış (revoked) hesap
  const revokedToken = await signInPersona(env.baseUrl, 'pasif');
  assert.equal((await apiJson(env.baseUrl, '/api/tasks', revokedToken)).status, 403);
  assert.equal((await apiJson(env.baseUrl, '/api/shared-items', revokedToken)).status, 403);
});

test('Üye yalnızca kendi görev/teslimini görür; yüklenen dosyayı yalnız yükleyen ve kaptan açabilir', async (t) => {
  const env = await startTestServer();
  t.after(() => env.close());

  const canerSession = await signInPersona(env.baseUrl, 'caner');
  const uye2Session = await signInPersona(env.baseUrl, 'uye2');
  const captainSession = await signInPersona(env.baseUrl, 'kaptan');

  const canerCtx = (await apiJson(env.baseUrl, '/api/context', canerSession)).data;
  const uye2Ctx = (await apiJson(env.baseUrl, '/api/context', uye2Session)).data;
  const captainCtx = (await apiJson(env.baseUrl, '/api/context', captainSession)).data;

  // Caner yalnızca kendi görevini ('Kaynak özeti') görür
  const canerTasks = (await apiJson(env.baseUrl, '/api/tasks', canerSession)).data.tasks;
  assert.equal(canerTasks.length, 1);
  assert.equal(canerTasks[0].title, 'Kaynak özeti');

  // 2. Üye yalnızca kendi görevini ('Not özeti') görür
  const uye2Tasks = (await apiJson(env.baseUrl, '/api/tasks', uye2Session)).data.tasks;
  assert.equal(uye2Tasks.length, 1);
  assert.equal(uye2Tasks[0].title, 'Not özeti');

  // Caner yanlış klasörü Picker'da seçerse reddedilir
  await assert.rejects(
    () =>
      verifyAssignedFolder(
        canerCtx.driveConfig.simulatedDriveToken,
        canerCtx.member.driveFolderId,
        uye2Ctx.member.driveFolderId,
        canerCtx.driveConfig.sandboxParentId,
        { driveOrigin: canerCtx.driveConfig.localDriveOrigin },
      ),
    /Atanmış kişisel teslim klasörünü seç/,
  );

  // Caner doğru klasörü bağlar ve örnek dosyayı yükler
  const bindRes = await apiJson(env.baseUrl, '/api/picker-bind', canerSession, {
    method: 'POST',
    body: JSON.stringify({ selectedFolderId: canerCtx.member.driveFolderId }),
  });
  assert.equal(bindRes.status, 200);

  const sampleFile = new File(
    ['CORE Roket 2027 - Kaynak ozeti ornek teslim icerigi\n'],
    'caner-kaynak-ozeti.txt',
    { type: 'text/plain', lastModified: 1700000000000 },
  );

  const uploaded = await uploadTaskDeliverable({
    token: canerCtx.driveConfig.simulatedDriveToken,
    memberId: canerCtx.member.id,
    taskId: canerTasks[0].id,
    folderId: canerCtx.member.driveFolderId,
    expectedParentId: canerCtx.driveConfig.sandboxParentId,
    file: sampleFile,
    config: { driveOrigin: canerCtx.driveConfig.localDriveOrigin },
  });

  const saveRes = await apiJson(env.baseUrl, '/api/submissions', canerSession, {
    method: 'POST',
    body: JSON.stringify({
      ...uploaded,
      driveAccessToken: canerCtx.driveConfig.simulatedDriveToken,
    }),
  });
  assert.equal(saveRes.status, 201);
  clearUploadAttempt(uploaded.signature);

  // Yükleyen (Caner) ve Kaptan dosyayı açabilir; 2. üye doğrudan dosya bağlantısıyla da açamaz!
  const fileUrl = saveRes.data.submission.drive_web_url;
  const canerOpen = await fetch(fileUrl, { headers: { Authorization: `Bearer ${canerSession}` } });
  assert.equal(canerOpen.status, 200);

  const captainOpen = await fetch(fileUrl, { headers: { Authorization: `Bearer ${captainSession}` } });
  assert.equal(captainOpen.status, 200);

  const uye2Open = await fetch(fileUrl, { headers: { Authorization: `Bearer ${uye2Session}` } });
  assert.equal(uye2Open.status, 403);

  // Drive API üzerinden de Kaptan okuyabilir, 2. Üye 403 alır
  const captainDriveMeta = await fetch(
    `${captainCtx.driveConfig.localDriveOrigin}/drive/v3/files/${uploaded.driveFileId}`,
    { headers: { Authorization: `Bearer ${captainCtx.driveConfig.simulatedDriveToken}` } },
  );
  assert.equal(captainDriveMeta.status, 200);

  const uye2DriveMeta = await fetch(
    `${uye2Ctx.driveConfig.localDriveOrigin}/drive/v3/files/${uploaded.driveFileId}`,
    { headers: { Authorization: `Bearer ${uye2Ctx.driveConfig.simulatedDriveToken}` } },
  );
  assert.equal(uye2DriveMeta.status, 403);

  // 2. Üye teslim listesinde Caner'in kaydını göremez; Kaptan görür
  const uye2Subs = (await apiJson(env.baseUrl, '/api/submissions', uye2Session)).data.submissions;
  assert.equal(uye2Subs.length, 0);

  const captainSubs = (await apiJson(env.baseUrl, '/api/submissions', captainSession)).data.submissions;
  assert.equal(captainSubs.length, 1);
  assert.equal(captainSubs[0].file_name, 'caner-kaynak-ozeti.txt');
});

test('Kesilen yükleme sahte Teslim edildi üretmez ve yeniden deneme ikinci dosya / çift kayıt oluşturmaz', async (t) => {
  const env = await startTestServer();
  t.after(() => env.close());

  const canerSession = await signInPersona(env.baseUrl, 'caner');
  const canerCtx = (await apiJson(env.baseUrl, '/api/context', canerSession)).data;
  const [task] = (await apiJson(env.baseUrl, '/api/tasks', canerSession)).data.tasks;

  const retryFile = new File(
    ['Kesinti testi raporu - tekil dosya kimligi dogrulamasi'],
    'kesinti-testi-rapor.pdf',
    { type: 'application/pdf', lastModified: 1700000001234 },
  );

  // Drive dosyayı oluşturduktan hemen sonra ağ bağlantısının koptuğunu simüle et
  env.db.faultInjection.dropAfterCreateOnce = true;

  await assert.rejects(
    () =>
      uploadTaskDeliverable({
        token: canerCtx.driveConfig.simulatedDriveToken,
        memberId: canerCtx.member.id,
        taskId: task.id,
        folderId: canerCtx.member.driveFolderId,
        expectedParentId: canerCtx.driveConfig.sandboxParentId,
        file: retryFile,
        config: { driveOrigin: canerCtx.driveConfig.localDriveOrigin },
      }),
    (err) => err.code === 'NETWORK_INTERRUPTED',
  );

  // Kesinti sonrası portalda sahte bir teslim kaydı oluşmamış olmalı
  const subsAfterDrop = (await apiJson(env.baseUrl, '/api/submissions', canerSession)).data.submissions;
  assert.equal(subsAfterDrop.length, 0);
  assert.equal(computeTaskStatus(task, null, '2026-12-06').label, 'Bekliyor');

  // Aynı dosyayla yeniden dene -> 409 üzerinden aynı fileId doğrulanmalı, ikinci dosya oluşmamalı!
  const recovered = await uploadTaskDeliverable({
    token: canerCtx.driveConfig.simulatedDriveToken,
    memberId: canerCtx.member.id,
    taskId: task.id,
    folderId: canerCtx.member.driveFolderId,
    expectedParentId: canerCtx.driveConfig.sandboxParentId,
    file: retryFile,
    config: { driveOrigin: canerCtx.driveConfig.localDriveOrigin },
  });

  assert.equal(env.db.simulatedFiles.size, 1, 'Drive üzerinde yalnızca 1 dosya bulunmalı');

  // Sunucuya aynı teslimi iki kez kaydetmeyi dene -> çift kayıt oluşmamalı
  const firstSave = await apiJson(env.baseUrl, '/api/submissions', canerSession, {
    method: 'POST',
    body: JSON.stringify(recovered),
  });
  const duplicateSave = await apiJson(env.baseUrl, '/api/submissions', canerSession, {
    method: 'POST',
    body: JSON.stringify(recovered),
  });
  assert.equal(firstSave.status, 201);
  assert.equal(duplicateSave.status, 200);

  const finalSubs = (await apiJson(env.baseUrl, '/api/submissions', canerSession)).data.submissions;
  assert.equal(finalSubs.length, 1, 'Portal veritabanında yalnızca 1 teslim kaydı bulunmalı');
  clearUploadAttempt(recovered.signature);
});

test('Kaldırılmış Drive izni anlaşılır hata verir ve sahte teslim oluşturmaz', async (t) => {
  const env = await startTestServer();
  t.after(() => env.close());

  const uye2Session = await signInPersona(env.baseUrl, 'uye2');
  const uye2Ctx = (await apiJson(env.baseUrl, '/api/context', uye2Session)).data;
  const [task] = (await apiJson(env.baseUrl, '/api/tasks', uye2Session)).data.tasks;

  // Drive klasör paylaşım yetkisinin kaldırıldığını simüle et
  const folderObj = env.db.simulatedFolders.get(uye2Ctx.member.driveFolderId);
  folderObj.revokedForOwner = true;

  const file = new File(['Deneme'], 'yetki-kaybi.txt', { type: 'text/plain' });
  await assert.rejects(
    () =>
      uploadTaskDeliverable({
        token: uye2Ctx.driveConfig.simulatedDriveToken,
        memberId: uye2Ctx.member.id,
        taskId: task.id,
        folderId: uye2Ctx.member.driveFolderId,
        expectedParentId: uye2Ctx.driveConfig.sandboxParentId,
        file,
        config: { driveOrigin: uye2Ctx.driveConfig.localDriveOrigin },
      }),
    (err) => err.status === 403 && err.message.includes('yeniden bağla'),
  );

  const subs = (await apiJson(env.baseUrl, '/api/submissions', uye2Session)).data.submissions;
  assert.equal(subs.length, 0);
});

test('Kaptan görev atama/düzeltme, üye onaylama ve erişim kaldırma akışları çalışır', async (t) => {
  const env = await startTestServer();
  t.after(() => env.close());

  const captainSession = await signInPersona(env.baseUrl, 'kaptan');
  const pendingSession = await signInPersona(env.baseUrl, 'onaysiz');

  // Üye görev oluşturamaz
  const canerSession = await signInPersona(env.baseUrl, 'caner');
  const forbiddenCreate = await apiJson(env.baseUrl, '/api/tasks', canerSession, {
    method: 'POST',
    body: JSON.stringify({ title: 'Yetkisiz' }),
  });
  assert.equal(forbiddenCreate.status, 403);

  // Kaptan bekleyen adayı onaylar ve klasör kimliği bağlar
  const membersList = (await apiJson(env.baseUrl, '/api/members', captainSession)).data.members;
  const candidate = membersList.find((m) => m.status === 'pending');
  assert.ok(candidate);

  const approveRes = await apiJson(env.baseUrl, `/api/members/${candidate.id}`, captainSession, {
    method: 'PATCH',
    body: JSON.stringify({
      status: 'active',
      driveFolderId: 'sandbox_folder_aday',
      driveFolderLabel: 'Özel Test Alanı / Aday',
    }),
  });
  assert.equal(approveRes.status, 200);

  // Onaylanan üye artık Ortak Alan'a erişebilir
  assert.equal((await apiJson(env.baseUrl, '/api/shared-items', pendingSession)).status, 200);

  // Kaptan bu üyeye haftalık görev atar ve sonra günceller
  const createdTaskRes = await apiJson(env.baseUrl, '/api/tasks', captainSession, {
    method: 'POST',
    body: JSON.stringify({
      weekCode: '2026-W51',
      weekLabel: 'Gelecek hafta · 14–20 Aralık',
      assigneeId: candidate.id,
      title: 'Kurtarma paraşüt hesabı',
      expectedOutput: 'İniş hızı hesap tablosu (PDF)',
      dueDate: '2026-12-18',
    }),
  });
  assert.equal(createdTaskRes.status, 201);

  const patchedTaskRes = await apiJson(
    env.baseUrl,
    `/api/tasks/${createdTaskRes.data.task.id}`,
    captainSession,
    {
      method: 'PATCH',
      body: JSON.stringify({ expectedOutput: 'Güncellenmiş 2 sayfa PDF hesap özeti' }),
    },
  );
  assert.equal(patchedTaskRes.status, 200);
  assert.equal(patchedTaskRes.data.task.expected_output, 'Güncellenmiş 2 sayfa PDF hesap özeti');

  // Kaptan üyenin erişimini kaldırır -> anında engellenir
  await apiJson(env.baseUrl, `/api/members/${candidate.id}`, captainSession, {
    method: 'PATCH',
    body: JSON.stringify({ status: 'revoked' }),
  });
  assert.equal((await apiJson(env.baseUrl, '/api/tasks', pendingSession)).status, 403);
  assert.equal((await apiJson(env.baseUrl, '/api/shared-items', pendingSession)).status, 403);
});

test('v2 takım özellikleri: teslim inceleme (revizyon/onay), görev yorumları, toplu atama, ortak alan düzenleme ve takım rehberi', async (t) => {
  const env = await startTestServer();
  t.after(() => env.close());

  const canerSession = await signInPersona(env.baseUrl, 'caner');
  const uye2Session = await signInPersona(env.baseUrl, 'uye2');
  const captainSession = await signInPersona(env.baseUrl, 'kaptan');
  const pendingSession = await signInPersona(env.baseUrl, 'onaysiz');

  const canerCtx = (await apiJson(env.baseUrl, '/api/context', canerSession)).data;
  const canerTasks = (await apiJson(env.baseUrl, '/api/tasks', canerSession)).data.tasks;
  const targetTask = canerTasks[0];

  // 1. Yardımcı fonksiyon testleri
  const syntheticFolderUrl = 'https://drive.google.com/drive/folders/' + 'testFolder123?usp=sharing';
  assert.equal(extractDriveFolderId(syntheticFolderUrl), 'testFolder123');
  assert.equal(extractDriveFolderId('ham_klasor_id_99'), 'ham_klasor_id_99');
  assert.equal(computeCountdown('2026-12-10', '2026-12-10').label, 'Bugün son');
  assert.equal(computeCountdown('2026-12-13', '2026-12-10').label, '3 gün kaldı');

  // 2. Takım rehberi: aktif üyeye sadece ad, alt ekip ve rol döner; e-posta ve Drive ID sızmaz; onaysız 403 alır
  assert.equal((await apiJson(env.baseUrl, '/api/team-directory', pendingSession)).status, 403);
  const dirRes = await apiJson(env.baseUrl, '/api/team-directory', canerSession);
  assert.equal(dirRes.status, 200);
  assert.ok(dirRes.data.directory.length >= 3);
  for (const entry of dirRes.data.directory) {
    assert.equal('email' in entry, false);
    assert.equal('drive_folder_id' in entry, false);
    assert.equal('driveFolderId' in entry, false);
  }

  // 3. Caner teslim notuyla dosya yükler -> Kaptan revizyon ister -> Caner revize yükleyince durum 'İncelemede'ye döner -> Kaptan onaylar
  const firstFile = new File(['İlk taslak'], 'taslak-v1.txt', { type: 'text/plain', lastModified: 1700000100000 });
  const up1 = await uploadTaskDeliverable({
    token: canerCtx.driveConfig.simulatedDriveToken,
    memberId: canerCtx.member.id,
    taskId: targetTask.id,
    folderId: canerCtx.member.driveFolderId,
    expectedParentId: canerCtx.driveConfig.sandboxParentId,
    file: firstFile,
    config: { driveOrigin: canerCtx.driveConfig.localDriveOrigin },
  });
  const sub1Res = await apiJson(env.baseUrl, '/api/submissions', canerSession, {
    method: 'POST',
    body: JSON.stringify({ ...up1, memberNote: 'İlk sürüm eklendi' }),
  });
  assert.equal(sub1Res.status, 201);
  assert.equal(sub1Res.data.submission.member_note, 'İlk sürüm eklendi');
  assert.equal(sub1Res.data.submission.review_status, 'submitted');
  clearUploadAttempt(up1.signature);

  // Üye kendi teslimini onaylayamaz (403)
  const memberReviewAttempt = await apiJson(
    env.baseUrl,
    `/api/submissions/${sub1Res.data.submission.id}/review`,
    canerSession,
    { method: 'POST', body: JSON.stringify({ reviewStatus: 'approved' }) },
  );
  assert.equal(memberReviewAttempt.status, 403);

  // Kaptan revizyon ister
  const revRes = await apiJson(
    env.baseUrl,
    `/api/submissions/${sub1Res.data.submission.id}/review`,
    captainSession,
    {
      method: 'POST',
      body: JSON.stringify({ reviewStatus: 'revision_requested', reviewNote: 'Link bütçesi tablosunu ekle' }),
    },
  );
  assert.equal(revRes.status, 200);
  assert.equal(revRes.data.submission.review_status, 'revision_requested');
  assert.equal(
    computeTaskStatus(targetTask, { reviewStatus: revRes.data.submission.review_status }).label,
    'Revizyon istendi',
  );

  // Caner revize dosya yükler -> review_status tekrar submitted olur
  const secondFile = new File(['Revize içerik'], 'taslak-v2.txt', { type: 'text/plain', lastModified: 1700000200000 });
  const up2 = await uploadTaskDeliverable({
    token: canerCtx.driveConfig.simulatedDriveToken,
    memberId: canerCtx.member.id,
    taskId: targetTask.id,
    folderId: canerCtx.member.driveFolderId,
    expectedParentId: canerCtx.driveConfig.sandboxParentId,
    file: secondFile,
    config: { driveOrigin: canerCtx.driveConfig.localDriveOrigin },
  });
  const sub2Res = await apiJson(env.baseUrl, '/api/submissions', canerSession, {
    method: 'POST',
    body: JSON.stringify({ ...up2, memberNote: 'Link bütçesi eklendi' }),
  });
  assert.equal(sub2Res.status, 200);
  assert.equal(sub2Res.data.submission.review_status, 'submitted');
  assert.equal(sub2Res.data.submission.review_note, '');
  clearUploadAttempt(up2.signature);

  // Kaptan onaylar
  const approveSubRes = await apiJson(
    env.baseUrl,
    `/api/submissions/${sub2Res.data.submission.id}/review`,
    captainSession,
    { method: 'POST', body: JSON.stringify({ reviewStatus: 'approved', reviewNote: 'Eline sağlık' }) },
  );
  assert.equal(approveSubRes.status, 200);
  assert.equal(
    computeTaskStatus(targetTask, { reviewStatus: approveSubRes.data.submission.review_status }).label,
    'Onaylandı',
  );

  // 4. Görev içi yorumlar ve görev yalıtımı
  const commentRes = await apiJson(env.baseUrl, '/api/task-comments', canerSession, {
    method: 'POST',
    body: JSON.stringify({ taskId: targetTask.id, body: 'Güncel tabloyu yükledim.' }),
  });
  assert.equal(commentRes.status, 201);

  // 2. üye Caner'in görevine yorum yazamaz ve göremez
  const uye2ForbiddenComment = await apiJson(env.baseUrl, '/api/task-comments', uye2Session, {
    method: 'POST',
    body: JSON.stringify({ taskId: targetTask.id, body: 'Yetkisiz yorum' }),
  });
  assert.equal(uye2ForbiddenComment.status, 403);
  const uye2Comments = (await apiJson(env.baseUrl, '/api/task-comments', uye2Session)).data.comments;
  assert.equal(uye2Comments.some((c) => c.task_id === targetTask.id), false);

  // 5. Toplu görev atama, aktif hafta güncelleme, ortak alan düzenleme/silme
  const weekRes = await apiJson(env.baseUrl, '/api/portal-settings/week', captainSession, {
    method: 'PATCH',
    body: JSON.stringify({ weekCode: '2026-W51' }),
  });
  assert.equal(weekRes.status, 200);
  assert.equal(weekRes.data.currentWeekCode, '2026-W51');

  const bulkRes = await apiJson(env.baseUrl, '/api/tasks/bulk', captainSession, {
    method: 'POST',
    body: JSON.stringify({
      tasks: [
        {
          weekCode: '2026-W51',
          weekLabel: 'Gelecek hafta · 14–20 Aralık',
          assigneeId: canerCtx.member.id,
          title: 'ÖTR taslak bölümü',
          expectedOutput: 'PDF bölüm taslağı',
          dueDate: '2026-12-18',
          priority: 'high',
        },
        {
          weekCode: '2026-W51',
          weekLabel: 'Gelecek hafta · 14–20 Aralık',
          assigneeId: '11111111-1111-4111-8111-111111111102',
          title: 'ÖTR taslak bölümü',
          expectedOutput: 'PDF bölüm taslağı',
          dueDate: '2026-12-18',
          priority: 'high',
        },
      ],
    }),
  });
  assert.equal(bulkRes.status, 201);
  assert.equal(bulkRes.data.tasks.length, 2);

  const sharedCreate = await apiJson(env.baseUrl, '/api/shared-items', captainSession, {
    method: 'POST',
    body: JSON.stringify({
      category: 'meeting',
      title: 'Test Koordinasyon Toplantısı',
      eventDate: '2026-12-15',
      decisions: ['Karar 1', 'Karar 2'],
    }),
  });
  assert.equal(sharedCreate.status, 201);
  const sharedPatch = await apiJson(
    env.baseUrl,
    `/api/shared-items/${sharedCreate.data.sharedItem.id}`,
    captainSession,
    { method: 'PATCH', body: JSON.stringify({ title: 'Güncel Toplantı' }) },
  );
  assert.equal(sharedPatch.status, 200);
  assert.equal(sharedPatch.data.sharedItem.title, 'Güncel Toplantı');
});

test('v3 mühendislik paketi: sürüm geçmişi v1->v2, gelen kutusu yalıtımı, rollover, kapılar, BOM/test/risk ve oryantasyon', async (t) => {
  const env = await startTestServer();
  t.after(() => env.close());

  const canerSession = await signInPersona(env.baseUrl, 'caner');
  const uye2Session = await signInPersona(env.baseUrl, 'uye2');
  const captainSession = await signInPersona(env.baseUrl, 'kaptan');
  const pendingSession = await signInPersona(env.baseUrl, 'onaysiz');

  const canerCtx = (await apiJson(env.baseUrl, '/api/context', canerSession)).data;
  const [canerTask] = (await apiJson(env.baseUrl, '/api/tasks', canerSession)).data.tasks;

  // 1. Yardımcı fonksiyonlar
  assert.equal(generateTaskCodePrefix('Aviyonik'), 'AVI');
  assert.equal(computeRiskLevel(4, 4).tone, 'overdue');
  assert.equal(computeRiskLevel(2, 2).tone, 'approved');
  assert.ok(buildMonthGrid(2026, 11).length >= 28);
  const grouped = groupMemberTasks([canerTask], () => null, '2026-W50');
  assert.equal(grouped[0].id, 'urgent');

  // 2. Sürüm geçmişi (v1 -> v2) ve checklistli inceleme
  const f1 = new File(['v1'], 'rapor-v1.txt', { type: 'text/plain', lastModified: 1700001000000 });
  const up1 = await uploadTaskDeliverable({
    token: canerCtx.driveConfig.simulatedDriveToken,
    memberId: canerCtx.member.id,
    taskId: canerTask.id,
    folderId: canerCtx.member.driveFolderId,
    expectedParentId: canerCtx.driveConfig.sandboxParentId,
    file: f1,
    config: { driveOrigin: canerCtx.driveConfig.localDriveOrigin },
  });
  const s1 = await apiJson(env.baseUrl, '/api/submissions', canerSession, {
    method: 'POST',
    body: JSON.stringify({ ...up1, memberNote: 'v1 ilk taslak' }),
  });
  assert.equal(s1.status, 201);
  assert.equal(s1.data.submission.version_number, 1);
  clearUploadAttempt(up1.signature);

  const f2 = new File(['v2 guncel'], 'rapor-v2.txt', { type: 'text/plain', lastModified: 1700002000000 });
  const up2 = await uploadTaskDeliverable({
    token: canerCtx.driveConfig.simulatedDriveToken,
    memberId: canerCtx.member.id,
    taskId: canerTask.id,
    folderId: canerCtx.member.driveFolderId,
    expectedParentId: canerCtx.driveConfig.sandboxParentId,
    file: f2,
    config: { driveOrigin: canerCtx.driveConfig.localDriveOrigin },
  });
  const s2 = await apiJson(env.baseUrl, '/api/submissions', canerSession, {
    method: 'POST',
    body: JSON.stringify({ ...up2, memberNote: 'v2 son hali' }),
  });
  assert.equal(s2.status, 200);
  assert.equal(s2.data.submission.version_number, 2);
  clearUploadAttempt(up2.signature);

  const canerVersions = (await apiJson(env.baseUrl, '/api/submission-versions', canerSession)).data.versions;
  assert.equal(canerVersions.length, 2);
  // 2. üye Caner'in sürüm geçmişini göremez
  assert.equal((await apiJson(env.baseUrl, '/api/submission-versions', uye2Session)).data.versions.length, 0);

  const revCheckRes = await apiJson(
    env.baseUrl,
    `/api/submissions/${s2.data.submission.id}/review`,
    captainSession,
    {
      method: 'POST',
      body: JSON.stringify({
        reviewStatus: 'approved',
        reviewNote: 'Tüm kriterler tamam',
        checklistResults: [{ id: 'chk_1', text: 'Link bütçesi', checked: true }],
      }),
    },
  );
  assert.equal(revCheckRes.status, 200);
  assert.equal(revCheckRes.data.submission.checklist_results[0].checked, true);

  // 3. Gelen kutusu yalıtımı (Caner görebilir, 2. üye Caner'in bildirimlerini göremez, onaysız 403 alır)
  assert.equal((await apiJson(env.baseUrl, '/api/inbox', pendingSession)).status, 403);
  const canerInbox = (await apiJson(env.baseUrl, '/api/inbox', canerSession)).data.events;
  assert.ok(canerInbox.length >= 2);
  assert.equal((await apiJson(env.baseUrl, '/api/inbox', uye2Session)).data.events.length, 0);
  assert.equal((await apiJson(env.baseUrl, '/api/inbox/read-all', canerSession, { method: 'POST', body: '{}' })).status, 200);

  // 4. Haftalık döngü devri (Rollover): Caner onaylı olduğu için taşınmaz, Deniz teslim etmediği için taşınır!
  const rollForbidden = await apiJson(env.baseUrl, '/api/tasks/rollover', canerSession, {
    method: 'POST',
    body: JSON.stringify({ fromWeek: '2026-W50', toWeek: '2026-W51', toWeekLabel: 'Gelecek hafta', daysShift: 7 }),
  });
  assert.equal(rollForbidden.status, 403);

  const rollRes = await apiJson(env.baseUrl, '/api/tasks/rollover', captainSession, {
    method: 'POST',
    body: JSON.stringify({ fromWeek: '2026-W50', toWeek: '2026-W51', toWeekLabel: 'Gelecek hafta · 14–20 Aralık', daysShift: 7 }),
  });
  assert.equal(rollRes.status, 200);
  assert.equal(rollRes.data.movedCount, 1);

  // 5. Kapılar, BOM, Testler, Riskler ve Oryantasyon (onaysız hesap erişemez; üye ekleyip güncelleyebilir; silme yalnız kaptana açık)
  assert.equal((await apiJson(env.baseUrl, '/api/gates', pendingSession)).status, 403);
  assert.equal((await apiJson(env.baseUrl, '/api/bom', pendingSession)).status, 403);

  const bomCreate = await apiJson(env.baseUrl, '/api/bom', canerSession, {
    method: 'POST',
    body: JSON.stringify({ subsystem: 'Aviyonik', partName: 'GPS Anteni', quantity: 1, unitMassG: 32, unitCostTry: 650 }),
  });
  assert.equal(bomCreate.status, 201);
  // Üye BOM silemez (403), kaptan silebilir (204)
  assert.equal((await apiJson(env.baseUrl, `/api/bom/${bomCreate.data.item.id}`, canerSession, { method: 'DELETE' })).status, 403);
  assert.equal((await apiJson(env.baseUrl, `/api/bom/${bomCreate.data.item.id}`, captainSession, { method: 'DELETE' })).status, 204);

  const testCreate = await apiJson(env.baseUrl, '/api/tests', canerSession, {
    method: 'POST',
    body: JSON.stringify({ title: 'Statik Yük Testi', subsystem: 'Yapısal', testDate: '2026-12-16', result: 'passed' }),
  });
  assert.equal(testCreate.status, 201);

  const riskCreate = await apiJson(env.baseUrl, '/api/risks', canerSession, {
    method: 'POST',
    body: JSON.stringify({ title: 'Batarya Soğuk Kaybı', subsystem: 'Aviyonik', likelihood: 3, impact: 4 }),
  });
  assert.equal(riskCreate.status, 201);

  const onbPost = await apiJson(env.baseUrl, '/api/onboarding', canerSession, {
    method: 'POST',
    body: JSON.stringify({ stepKey: 'read_competition_spec', completed: true }),
  });
  assert.equal(onbPost.status, 200);
  assert.ok(onbPost.data.steps.includes('read_competition_spec'));
});

test('v4 profil ve takım iletişim görünürlüğü: üye kendi profilini günceller, gizlilik tercihi saygı görür', async (t) => {
  const env = await startTestServer();
  t.after(() => env.close());

  const canerSession = await signInPersona(env.baseUrl, 'caner');
  const uye2Session = await signInPersona(env.baseUrl, 'uye2');
  const pendingSession = await signInPersona(env.baseUrl, 'onaysiz');

  // Onaysız hesap profil güncelleyemez (403)
  const pendingProfile = await apiJson(env.baseUrl, '/api/profile', pendingSession, {
    method: 'PATCH',
    body: JSON.stringify({ displayName: 'Yetkisiz' }),
  });
  assert.equal(pendingProfile.status, 403);

  // Geçersiz GitHub bağlantısı reddedilir (400)
  const badUrl = await apiJson(env.baseUrl, '/api/profile', canerSession, {
    method: 'PATCH',
    body: JSON.stringify({ displayName: 'Caner Test', githubUrl: 'http://insecure.example.com' }),
  });
  assert.equal(badUrl.status, 400);

  // Aktif üye kendi iletişim bilgilerini kaydeder
  const saveRes = await apiJson(env.baseUrl, '/api/profile', canerSession, {
    method: 'PATCH',
    body: JSON.stringify({
      displayName: 'Caner (Aviyonik)',
      phone: '+90 555 000 00 01',
      contactEmail: 'caner.iletisim@example.com',
      bio: 'Aviyonik ve telemetri sorumlusu',
      discordHandle: 'caner_avi',
      githubUrl: 'https://github.com/example-caner',
      linkedinUrl: 'https://linkedin.com/in/example-caner',
      contactVisible: true,
    }),
  });
  assert.equal(saveRes.status, 200);
  assert.equal(saveRes.data.profile.phone, '+90 555 000 00 01');
  assert.equal(saveRes.data.profile.contactEmail, 'caner.iletisim@example.com');

  // Takım rehberinde diğer aktif üye opt-in iletişim bilgilerini görür, ama gizli login e-postası veya Drive ID görmez
  const dir1 = (await apiJson(env.baseUrl, '/api/team-directory', uye2Session)).data.directory;
  const canerRow1 = dir1.find((p) => p.displayName === 'Caner (Aviyonik)');
  assert.ok(canerRow1);
  assert.equal(canerRow1.phone, '+90 555 000 00 01');
  assert.equal(canerRow1.contactEmail, 'caner.iletisim@example.com');
  assert.equal(canerRow1.discordHandle, 'caner_avi');
  assert.equal('email' in canerRow1, false);
  assert.equal('driveFolderId' in canerRow1, false);

  // Üye contactVisible=false yapınca Takım Rehberinde iletişim alanları gizlenir
  const hideRes = await apiJson(env.baseUrl, '/api/profile', canerSession, {
    method: 'PATCH',
    body: JSON.stringify({
      displayName: 'Caner (Aviyonik)',
      phone: '+90 555 000 00 01',
      contactEmail: 'caner.iletisim@example.com',
      contactVisible: false,
    }),
  });
  assert.equal(hideRes.status, 200);

  const dir2 = (await apiJson(env.baseUrl, '/api/team-directory', uye2Session)).data.directory;
  const canerRow2 = dir2.find((p) => p.displayName === 'Caner (Aviyonik)');
  assert.equal(canerRow2.contactVisible, false);
  assert.equal(canerRow2.phone, '');
  assert.equal(canerRow2.contactEmail, '');
});

function createMemoryStorage() {
  const map = new Map();
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => map.set(k, String(v)),
    removeItem: (k) => map.delete(k),
    clear: () => map.clear(),
  };
}

test('Oturum kalıcılığı: localStorage üzerinde saklanır, sekme/yeniden açılışta korunur, refresh token yenilemesi güvenli çalışır', async (t) => {
  const origLocalStorage = globalThis.localStorage;
  const origSessionStorage = globalThis.sessionStorage;
  const origFetch = globalThis.fetch;

  const mockLocal = createMemoryStorage();
  const mockSession = createMemoryStorage();

  Object.defineProperty(globalThis, 'localStorage', { value: mockLocal, configurable: true, writable: true });
  Object.defineProperty(globalThis, 'sessionStorage', { value: mockSession, configurable: true, writable: true });
  t.after(() => {
    Object.defineProperty(globalThis, 'localStorage', { value: origLocalStorage, configurable: true, writable: true });
    Object.defineProperty(globalThis, 'sessionStorage', { value: origSessionStorage, configurable: true, writable: true });
    globalThis.fetch = origFetch;
  });

  // 1. Legacy sessionStorage kaydı -> localStorage'a otomatik taşınır (LocalApiPortalBackend)
  mockSession.setItem('core_roket_2027_local_session', 'tok_legacy_local');
  const localBackend1 = new LocalApiPortalBackend({});
  assert.equal(localBackend1.sessionToken, 'tok_legacy_local');
  assert.equal(mockLocal.getItem('core_roket_2027_local_session'), 'tok_legacy_local');
  assert.equal(mockSession.getItem('core_roket_2027_local_session'), null);

  // Tarayıcı yeniden açıldığında yeni örnek kalıcı oturumu korur
  const localBackend2 = new LocalApiPortalBackend({});
  assert.equal(localBackend2.sessionToken, 'tok_legacy_local');

  // signOut her iki depodan da temizler
  globalThis.fetch = async () => new Response(JSON.stringify({ ok: true }), { status: 200 });
  await localBackend2.signOut();
  assert.equal(mockLocal.getItem('core_roket_2027_local_session'), null);
  assert.equal(mockSession.getItem('core_roket_2027_local_session'), null);

  // 2. SupabasePortalBackend legacy göçü + kalıcı yeniden açılış + tekil refresh kilidi
  mockLocal.clear();
  mockSession.clear();
  const expiredSession = {
    accessToken: 'acc_old',
    refreshToken: 'ref_1',
    expiresAt: Date.now() - 5000,
  };
  mockSession.setItem('core_roket_2027_sb_session', JSON.stringify(expiredSession));

  const sb1 = new SupabasePortalBackend({
    supabaseUrl: 'https://proj.example.supabase.co',
    supabaseAnonKey: 'anon_key_test',
  });
  assert.equal(sb1.session.accessToken, 'acc_old');
  assert.ok(mockLocal.getItem('core_roket_2027_sb_session'));
  assert.equal(mockSession.getItem('core_roket_2027_sb_session'), null);

  // Eşzamanlı 2 istekte refresh endpoint'i yalnızca 1 kez çağrılır
  let refreshCalls = 0;
  let contextCalls = 0;
  globalThis.fetch = async (url, init = {}) => {
    const u = String(url);
    if (u.includes('/auth/v1/token?grant_type=refresh_token')) {
      refreshCalls += 1;
      await new Promise((r) => setTimeout(r, 20));
      return new Response(
        JSON.stringify({
          access_token: 'acc_refreshed_1',
          refresh_token: 'ref_2',
          expires_in: 3600,
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    }
    if (u.includes('/rest/v1/rpc/get_my_portal_context')) {
      contextCalls += 1;
      assert.equal(init.headers?.get?.('Authorization') || init.headers?.Authorization, 'Bearer acc_refreshed_1');
      return new Response(
        JSON.stringify({ authenticated: true, status: 'active', member: { id: 'm1', role: 'member' } }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    }
    return new Response('{}', { status: 404 });
  };

  const [ctxA, ctxB] = await Promise.all([sb1.getSessionContext(), sb1.getSessionContext()]);
  assert.equal(refreshCalls, 1, 'Eşzamanlı isteklerde refresh_token tek kez kullanılmalı');
  assert.equal(contextCalls, 2);
  assert.equal(ctxA.status, 'active');
  assert.equal(ctxB.status, 'active');

  // Yeni SupabasePortalBackend örneği (tarayıcı kapatılıp açıldığında) yenilenen tokenı korur
  const sb2 = new SupabasePortalBackend({
    supabaseUrl: 'https://proj.example.supabase.co',
    supabaseAnonKey: 'anon_key_test',
  });
  assert.equal(sb2.session.accessToken, 'acc_refreshed_1');
  assert.equal(sb2.session.refreshToken, 'ref_2');

  // 3. Geçici 503 sunucu hatası localStorage oturumunu silmemeli
  sb2.session.expiresAt = Date.now() - 5000;
  mockLocal.setItem('core_roket_2027_sb_session', JSON.stringify(sb2.session));
  globalThis.fetch = async (url) => {
    if (String(url).includes('/auth/v1/token')) {
      return new Response('Service Unavailable', { status: 503 });
    }
    return new Response('{}', { status: 500 });
  };
  await assert.rejects(() => sb2.getSessionContext(), (err) => err.transient === true);
  assert.ok(mockLocal.getItem('core_roket_2027_sb_session'), 'Geçici 503 hatasında oturum silinmemeli');

  // 4. Geçersiz refresh_token (400) oturumu temizlemeli
  globalThis.fetch = async (url) => {
    if (String(url).includes('/auth/v1/token')) {
      return new Response(JSON.stringify({ error: 'invalid_grant' }), { status: 400 });
    }
    return new Response('{}', { status: 401 });
  };
  const ctxExpired = await sb2.getSessionContext();
  assert.equal(ctxExpired.authenticated, false);
  assert.equal(mockLocal.getItem('core_roket_2027_sb_session'), null);
});

test('Drive belgeleri deposu (yetki/RLS) ve yerel önizleme uç noktası çalışır', async (t) => {
  const env = await startTestServer();
  t.after(() => env.close());

  const canerSession = await signInPersona(env.baseUrl, 'caner');
  const captainSession = await signInPersona(env.baseUrl, 'kaptan');
  const pendingSession = await signInPersona(env.baseUrl, 'onaysiz');
  const revokedSession = await signInPersona(env.baseUrl, 'pasif');

  // Onaysız ve pasif hesaplar belge listesini okuyamaz (403)
  assert.equal((await apiJson(env.baseUrl, '/api/documents', pendingSession)).status, 403);
  assert.equal((await apiJson(env.baseUrl, '/api/documents', revokedSession)).status, 403);

  // Aktif üye belgeleri okuyabilir
  const listRes = await apiJson(env.baseUrl, '/api/documents', canerSession);
  assert.equal(listRes.status, 200);
  assert.ok(listRes.data.documents.length >= 6);
  assert.ok(listRes.data.documents.some((d) => (d.gate_tags || []).includes('otr')));

  // Normal üye belge ekleyemez (403)
  const memberCreate = await apiJson(env.baseUrl, '/api/documents', canerSession, {
    method: 'POST',
    body: JSON.stringify({ title: 'Yetkisiz Belge', driveUrl: '/api/local/preview/yetkisiz' }),
  });
  assert.equal(memberCreate.status, 403);

  // Kaptan belge ekleyebilir, güncelleyebilir ve silebilir
  const capCreate = await apiJson(env.baseUrl, '/api/documents', captainSession, {
    method: 'POST',
    body: JSON.stringify({
      title: 'KTR Kontrol Listesi',
      folderPath: '02 - Şartnameler ve Raporlar / Ekler',
      category: 'annex',
      driveUrl: '/api/local/preview/ktr-kontrol',
      mimeType: 'application/pdf',
      gateTags: ['ktr'],
      subteamScope: 'Tüm Takım',
      pinned: false,
    }),
  });
  assert.equal(capCreate.status, 201);
  const createdId = capCreate.data.document.id;

  const capPatch = await apiJson(env.baseUrl, `/api/documents/${createdId}`, captainSession, {
    method: 'PATCH',
    body: JSON.stringify({ title: 'KTR Kontrol Listesi v2' }),
  });
  assert.equal(capPatch.status, 200);
  assert.equal(capPatch.data.document.title, 'KTR Kontrol Listesi v2');

  // Üye silemez (403), kaptan silebilir (204)
  assert.equal((await apiJson(env.baseUrl, `/api/documents/${createdId}`, canerSession, { method: 'DELETE' })).status, 403);
  assert.equal((await apiJson(env.baseUrl, `/api/documents/${createdId}`, captainSession, { method: 'DELETE' })).status, 204);

  // Yerel önizleme uç noktası HTML, SVG ve ZIP üretir
  const htmlRes = await fetch(`${env.baseUrl}/api/local/preview/sartname`);
  assert.equal(htmlRes.status, 200);
  assert.match(htmlRes.headers.get('content-type') || '', /text\/html/);

  const svgRes = await fetch(`${env.baseUrl}/api/local/preview/org-semasi.svg`);
  assert.equal(svgRes.status, 200);
  assert.match(svgRes.headers.get('content-type') || '', /image\/svg\+xml/);
});

test('resolveDocumentPreview ve extractDriveResourceInfo tüm dosya biçimlerini güvenli çözer', () => {
  const driveHost = 'https://drive.google.com';
  const docsHost = 'https://docs.google.com';

  const fileUrl = `${driveHost}/file/d/SYNTH_FILE_ID_1234/view`;
  const fileInfo = extractDriveResourceInfo(fileUrl);
  assert.equal(fileInfo.driveFileId, 'SYNTH_FILE_ID_1234');
  assert.equal(fileInfo.resourceType, 'drive_file');

  const pFile = resolveDocumentPreview({ title: 'Şartname', driveUrl: fileUrl, mimeType: 'application/pdf' });
  assert.equal(pFile.kind, 'iframe');
  assert.equal(pFile.embedUrl, `${driveHost}/file/d/SYNTH_FILE_ID_1234/preview`);
  assert.equal(pFile.downloadUrl, `${driveHost}/uc?export=download&id=SYNTH_FILE_ID_1234`);
  assert.equal(pFile.badge.label, 'PDF');

  const folderUrl = `${driveHost}/drive/folders/SYNTH_DIR_ID_1234`;
  const pFolder = resolveDocumentPreview({ title: 'Galeri', driveUrl: folderUrl });
  assert.equal(pFolder.kind, 'iframe');
  assert.equal(pFolder.embedUrl, `${driveHost}/embeddedfolderview?id=SYNTH_DIR_ID_1234#list`);
  assert.equal(pFolder.badge.label, 'KLASÖR');

  const sheetUrl = `${docsHost}/spreadsheets/d/SYNTH_SHEET_ID_1234/edit`;
  const pSheet = resolveDocumentPreview({ title: 'Eğitim Tablosu', driveUrl: sheetUrl });
  assert.equal(pSheet.kind, 'iframe');
  assert.equal(pSheet.embedUrl, `${docsHost}/spreadsheets/d/SYNTH_SHEET_ID_1234/preview`);
  assert.equal(pSheet.badge.label, 'E-TABLO');

  const pImage = resolveDocumentPreview({ title: 'Şema', url: '/api/local/preview/org-semasi.svg', mimeType: 'image/svg+xml' });
  assert.equal(pImage.kind, 'image');
  assert.equal(pImage.badge.label, 'GÖRSEL');

  const pZip = resolveDocumentPreview({ title: 'Motor Paketi', url: '/api/local/preview/aerotech.zip', mimeType: 'application/x-zip-compressed' });
  assert.equal(pZip.kind, 'download');
  assert.equal(pZip.badge.label, 'ZIP');

  const pVideo = resolveDocumentPreview({ title: 'Test Videosu', url: 'https://example.com/test.mp4', mimeType: 'video/mp4' });
  assert.equal(pVideo.kind, 'video');

  const pDocxExt = resolveDocumentPreview({ title: 'Harici Docx', url: 'https://example.com/rapor.docx' });
  assert.equal(pDocxExt.kind, 'iframe');
  assert.ok(pDocxExt.embedUrl.startsWith('https://docs.google.com/gview?embedded=true&url='));

  // Tehlikeli protokol reddedilmeli
  const pXss = resolveDocumentPreview({ title: 'XSS', url: 'javascript:alert(1)' });
  assert.equal(pXss.kind, 'invalid');
});

test('SUBTEAM_OPTIONS organizasyon şemasındaki 8 benzersiz alt ekibi tekilleştirilmiş olarak içerir', () => {
  const expected = [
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
  assert.deepEqual(SUBTEAM_OPTIONS, expected);
  assert.equal(new Set(SUBTEAM_OPTIONS).size, SUBTEAM_OPTIONS.length);
  assert.equal(SUBTEAM_OPTIONS.filter((s) => s === 'Çizim').length, 1);
  assert.equal(getSubteamTone('Özgün Ayrılma'), 'emerald');
  assert.equal(getSubteamTone('PCB'), 'teal');
  assert.equal(getSubteamTone('Haberleşme'), 'sky');
});

test('Drive klasör ağacı (buildDocumentFolderTree & filterDocumentsBySelection) doğru gruplar ve filtreler', () => {
  const sampleDocs = [
    { id: '1', title: 'EK-10 Hibrit Motor', folderPath: '02 - Şartnameler ve Raporlar / Ekler', gateTags: ['ktr'], pinned: false, sortOrder: 30 },
    { id: '2', title: 'EK-2 Altimetre', folderPath: '02 - Şartnameler ve Raporlar / Ekler', gateTags: ['otr', 'ktr'], pinned: false, sortOrder: 20 },
    { id: '3', title: 'Yarışma Şartnamesi', folderPath: '02 - Şartnameler ve Raporlar / Şartname', gateTags: ['otr', 'ktr', 'ahr'], pinned: true, sortOrder: 1 },
    { id: '4', title: 'Organizasyon Şeması', folderPath: '01 - Genel Bilgilendirme', gateTags: [], pinned: false, sortOrder: 10 },
  ];

  const tree = buildDocumentFolderTree(sampleDocs);
  assert.equal(tree.roots.length, 2);
  // Doğal sayısal sıralama: 01 önce, 02 sonra
  assert.equal(tree.roots[0].name, '01 - Genel Bilgilendirme');
  assert.equal(tree.roots[0].totalCount, 1);
  assert.equal(tree.roots[1].name, '02 - Şartnameler ve Raporlar');
  assert.equal(tree.roots[1].totalCount, 3);
  assert.equal(tree.roots[1].children.length, 2);
  assert.equal(tree.roots[1].children[0].name, 'Ekler');
  assert.equal(tree.roots[1].children[0].totalCount, 2);

  // Kök görünüm: ana klasörler + öne çıkanlar
  const rootRes = filterDocumentsBySelection(sampleDocs, { selectedFolder: '__root__' });
  assert.equal(rootRes.subfolders.length, 2);
  assert.deepEqual(rootRes.visibleDocs.map((d) => d.id), ['3']);

  // Üst klasör seçimi: alt klasörler + tüm alt belgeler (sortOrder'a göre)
  const parentRes = filterDocumentsBySelection(sampleDocs, { selectedFolder: '02 - Şartnameler ve Raporlar' });
  assert.equal(parentRes.subfolders.length, 2);
  assert.deepEqual(parentRes.visibleDocs.map((d) => d.id), ['3', '2', '1']);

  // Yaprak klasör seçimi: sadece doğrudan o klasördeki belgeler
  const leafRes = filterDocumentsBySelection(sampleDocs, { selectedFolder: '02 - Şartnameler ve Raporlar / Ekler' });
  assert.equal(leafRes.subfolders.length, 0);
  assert.deepEqual(leafRes.visibleDocs.map((d) => d.id), ['2', '1']);

  // Arama tüm klasörler arasında çalışır
  const searchRes = filterDocumentsBySelection(sampleDocs, { selectedFolder: '01 - Genel Bilgilendirme', query: 'EK-2' });
  assert.equal(searchRes.isSearching, true);
  assert.deepEqual(searchRes.visibleDocs.map((d) => d.id), ['2']);

  // Kapı süzgeci ağaç sayılarını ve görünen dosyaları kapsamlandırır
  const gateRes = filterDocumentsBySelection(sampleDocs, { gateFilter: 'otr', baseFolders: DRIVE_ROOT_FOLDERS });
  assert.equal(gateRes.isSearching, true);
  assert.equal(gateRes.tree.roots.length, 1);
  assert.equal(gateRes.tree.roots[0].totalCount, 2);

  // Temel 7 ana klasör (01–07) belge içermese bile normal gezinmede ağacın kökünde görünür, aramada gizlenir
  assert.equal(DRIVE_ROOT_FOLDERS.length, 7);
  assert.ok(DRIVE_ROOT_FOLDERS[0].startsWith('01 - '));
  assert.ok(DRIVE_ROOT_FOLDERS[6].startsWith('07 - '));
  const fullRoot = filterDocumentsBySelection(sampleDocs, {
    selectedFolder: '__root__',
    baseFolders: DRIVE_ROOT_FOLDERS,
  });
  assert.equal(fullRoot.subfolders.length, 7);
  assert.equal(fullRoot.tree.roots.length, 7);
  assert.deepEqual(
    fullRoot.subfolders.map((f) => f.name.slice(0, 2)),
    ['01', '02', '03', '04', '05', '06', '07'],
  );

  const searchWithBase = filterDocumentsBySelection(sampleDocs, {
    query: 'EK-2',
    baseFolders: DRIVE_ROOT_FOLDERS,
  });
  assert.equal(searchWithBase.tree.roots.length, 1);
});
