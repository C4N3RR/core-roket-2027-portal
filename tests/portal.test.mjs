import test from 'node:test';
import assert from 'node:assert/strict';
import { createLocalPortalServer } from '../scripts/local-server.mjs';
import {
  clearUploadAttempt,
  uploadTaskDeliverable,
  verifyAssignedFolder,
} from '../src/drive.mjs';
import { computeTaskStatus } from '../src/ui-helpers.mjs';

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
