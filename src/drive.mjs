// CORE Roket 2027 · Google Drive (drive.file) ve Google Picker Modülü
// Çalışan yerel pilottan evrilmiştir:
// - Yalnızca drive.file kapsamı ve Google Picker klasör yetkisi kullanır.
// - Yükleme öncesi generateIds ile tekil dosya kimliği ayırır; yarım kalan yükleme yeniden denendiğinde
//   aynı dosya kimliği ve tekilleştirme anahtarı (clientUploadKey) kullanılarak çift dosya oluşması önlenir.
// - Başarı bildirmeden önce dosyanın üst klasörü, silinmemiş olması ve bayt boyutu Drive API'den doğrulanır.

const DEFAULT_DRIVE_ORIGIN = 'https://www.googleapis.com';
const FOLDER_MIME = 'application/vnd.google-apps.folder';
const VERIFY_FILE_FIELDS = 'id,name,mimeType,parents,size,trashed';
export const DRIVE_SCOPE = 'https://www.googleapis.com/auth/drive.file';

// Yarım kalan yüklemeleri aynı Drive dosya kimliğiyle sürdürmek için bellek içi deneme kaydı
const pendingAttempts = new Map();

let pickerLoaderPromise = null;

function createDriveError(message, status = 0, code = 'DRIVE_ERROR') {
  const error = new Error(message);
  error.status = status;
  error.code = code;
  return error;
}

export function buildAttemptSignature(memberId, taskId, file) {
  const lastModified = Number(file?.lastModified ?? 0);
  return `${memberId}::${taskId}::${file?.name ?? ''}::${Number(file?.size ?? 0)}::${lastModified}`;
}

export function clearUploadAttempt(signature) {
  pendingAttempts.delete(signature);
}

export function getPendingAttempt(signature) {
  return pendingAttempts.get(signature) ?? null;
}

export async function driveRequest(token, path, options = {}, config = {}) {
  const origin = config.driveOrigin || DEFAULT_DRIVE_ORIGIN;
  const fetchImpl = config.fetchImpl || globalThis.fetch;

  if (!token) {
    throw createDriveError('Google Drive oturumu bulunamadı. Klasörü bağla.', 401, 'NO_TOKEN');
  }

  const headers = new Headers(options.headers);
  headers.set('Authorization', `Bearer ${token}`);

  const base = String(origin).replace(/\/+$/, '');
  const rel = String(path).startsWith('/') ? path : `/${path}`;
  const requestUrl = `${base}${rel}`;

  let response;
  try {
    response = await fetchImpl(requestUrl, {
      ...options,
      headers,
      signal: options.signal ?? AbortSignal.timeout(25000),
    });
  } catch (networkErr) {
    throw createDriveError(
      'Bağlantı kesildi. Yeniden denediğinde ikinci dosya oluşturulmaz.',
      0,
      networkErr?.name === 'TimeoutError' ? 'TIMEOUT' : 'NETWORK_INTERRUPTED',
    );
  }

  if (!response.ok) {
    if (response.status === 401) {
      throw createDriveError('Google Drive oturumu sona erdi. Klasörü yeniden bağla.', 401, 'AUTH_EXPIRED');
    }
    if (response.status === 403) {
      throw createDriveError(
        'Drive klasörüne erişim izni kaldırılmış veya yetersiz. Klasörü yeniden bağla.',
        403,
        'PERMISSION_REVOKED',
      );
    }
    if (response.status === 404) {
      throw createDriveError(
        'Atanmış Drive klasörü veya dosya bulunamadı. Klasörü yeniden bağla.',
        404,
        'NOT_FOUND',
      );
    }
    throw createDriveError(`Google Drive yanıt hatası (${response.status}).`, response.status, 'HTTP_ERROR');
  }

  return response.json();
}

export async function verifyDriveAccount(token, expectedEmail, config = {}) {
  const { user } = await driveRequest(token, '/drive/v3/about?fields=user(emailAddress)', {}, config);
  if (!expectedEmail) {
    return user?.emailAddress ?? '';
  }
  if (user?.emailAddress?.toLowerCase() !== expectedEmail.toLowerCase()) {
    throw createDriveError('Portal hesabınla eşleşen Google hesabını seç.', 403, 'ACCOUNT_MISMATCH');
  }
  return user.emailAddress;
}

export async function verifyAssignedFolder(
  token,
  expectedFolderId,
  selectedFolderId,
  expectedParentId = null,
  config = {},
) {
  if (!expectedFolderId) {
    throw createDriveError('Hesabına henüz teslim klasörü atanmamış.', 400, 'NO_ASSIGNED_FOLDER');
  }
  if (selectedFolderId !== expectedFolderId) {
    throw createDriveError('Atanmış kişisel teslim klasörünü seç.', 403, 'WRONG_FOLDER_SELECTED');
  }

  const fields = 'id,name,mimeType,parents,trashed,isAppAuthorized,capabilities(canAddChildren)';
  const folder = await driveRequest(
    token,
    `/drive/v3/files/${encodeURIComponent(expectedFolderId)}?fields=${fields}`,
    {},
    config,
  );

  const parentMatches = !expectedParentId || Boolean(folder.parents?.includes(expectedParentId));

  if (
    folder.id !== expectedFolderId ||
    folder.mimeType !== FOLDER_MIME ||
    folder.trashed ||
    !folder.isAppAuthorized ||
    !folder.capabilities?.canAddChildren ||
    !parentMatches
  ) {
    throw createDriveError(
      'Atanmış klasör veya Drive yazma yetkisi doğrulanamadı. Klasörü yeniden bağla.',
      403,
      'FOLDER_CAPABILITY_INVALID',
    );
  }

  return folder;
}

export async function allocateFileId(token, config = {}) {
  const { ids } = await driveRequest(token, '/drive/v3/files/generateIds?count=1&space=drive', {}, config);
  if (!ids?.[0]) {
    throw createDriveError('Drive dosya kimliği ayrılamadı.', 502, 'ID_ALLOCATION_FAILED');
  }
  return ids[0];
}

export async function uploadTaskDeliverable({
  token,
  memberId,
  taskId,
  folderId,
  expectedParentId = null,
  file,
  config = {},
}) {
  const byteSize = Number(file?.size ?? 0);
  if (!file || !file.name || byteSize <= 0) {
    throw createDriveError('Yüklemek için boş olmayan bir dosya seç.', 400, 'EMPTY_FILE');
  }

  // 1. Önce hedef klasör ve yazma iznini doğrula (izin kaldırıldıysa sahte yükleme başlatma)
  await verifyAssignedFolder(token, folderId, folderId, expectedParentId, config);

  // 2. Aynı görev + dosya için yarım kalmış deneme varsa aynı fileId ve clientUploadKey'i koru
  const signature = buildAttemptSignature(memberId, taskId, file);
  let attempt = pendingAttempts.get(signature);
  if (!attempt) {
    const fileId = await allocateFileId(token, config);
    attempt = {
      fileId,
      clientUploadKey: crypto.randomUUID(),
      signature,
    };
    pendingAttempts.set(signature, attempt);
  }

  const mimeType = file.type || 'application/octet-stream';
  const metadata = {
    id: attempt.fileId,
    name: file.name,
    mimeType,
    parents: [folderId],
  };
  const boundary = `core_roket_${crypto.randomUUID()}`;
  const multipartBody = new Blob([
    `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(metadata)}\r\n`,
    `--${boundary}\r\nContent-Type: ${mimeType}\r\n\r\n`,
    file,
    `\r\n--${boundary}--\r\n`,
  ]);

  // 3. Multipart yükleme; 409 dönerse önceki kesilen istek dosyayı zaten oluşturmuştur
  let encounteredConflict = false;
  try {
    await driveRequest(
      token,
      '/upload/drive/v3/files?uploadType=multipart&fields=id',
      {
        method: 'POST',
        headers: { 'Content-Type': `multipart/related; boundary=${boundary}` },
        body: multipartBody,
      },
      config,
    );
  } catch (error) {
    if (error.status === 409) {
      encounteredConflict = true;
    } else {
      if (error.status === 401 || error.status === 403) {
        pendingAttempts.delete(signature);
      }
      throw error;
    }
  }

  // 4. 409 durumunda mevcut dosyanın boyutunu kontrol et; eksik kalmışsa aynı fileId üzerine yaz
  let verified = await driveRequest(
    token,
    `/drive/v3/files/${encodeURIComponent(attempt.fileId)}?fields=${VERIFY_FILE_FIELDS}`,
    {},
    config,
  );

  if (
    encounteredConflict &&
    !verified.trashed &&
    verified.parents?.[0] === folderId &&
    Number(verified.size) !== byteSize
  ) {
    await driveRequest(
      token,
      `/upload/drive/v3/files/${encodeURIComponent(attempt.fileId)}?uploadType=media&fields=id`,
      {
        method: 'PATCH',
        headers: { 'Content-Type': mimeType },
        body: file,
      },
      config,
    );
    verified = await driveRequest(
      token,
      `/drive/v3/files/${encodeURIComponent(attempt.fileId)}?fields=${VERIFY_FILE_FIELDS}`,
      {},
      config,
    );
  }

  // 5. Kesin doğrulama: doğru kimlik, doğru klasör, silinmemiş ve tam bayt boyutu
  if (
    verified.id !== attempt.fileId ||
    verified.name !== file.name ||
    verified.trashed ||
    verified.parents?.length !== 1 ||
    verified.parents[0] !== folderId ||
    Number(verified.size) !== byteSize
  ) {
    throw createDriveError(
      'Drive dosyayı beklenen teslim klasöründe ve boyutta doğrulamadı.',
      422,
      'VERIFICATION_MISMATCH',
    );
  }

  return {
    taskId,
    signature,
    clientUploadKey: attempt.clientUploadKey,
    driveFileId: verified.id,
    driveFolderId: folderId,
    fileName: verified.name,
    mimeType: verified.mimeType || mimeType,
    fileSizeBytes: Number(verified.size),
    driveWebUrl: `https://drive.google.com/file/d/${encodeURIComponent(verified.id)}/view`,
  };
}

export function loadGooglePickerApi() {
  pickerLoaderPromise ??= new Promise((resolve, reject) => {
    if (!globalThis.window?.gapi) {
      pickerLoaderPromise = null;
      reject(createDriveError('Google Picker betiği yüklenemedi. Sayfayı yenile.', 0, 'PICKER_SCRIPT_MISSING'));
      return;
    }
    globalThis.window.gapi.load('picker', {
      callback: resolve,
      onerror: () => {
        pickerLoaderPromise = null;
        reject(createDriveError('Google Picker yüklenemedi.', 0, 'PICKER_LOAD_ERROR'));
      },
      timeout: 12000,
      ontimeout: () => {
        pickerLoaderPromise = null;
        reject(createDriveError('Google Picker zamanında yanıt vermedi.', 0, 'PICKER_TIMEOUT'));
      },
    });
  });
  return pickerLoaderPromise;
}

export function requestGoogleDriveToken({ clientId, loginHint = '' }) {
  return new Promise((resolve, reject) => {
    const oauth = globalThis.window?.google?.accounts?.oauth2;
    if (!oauth) {
      reject(createDriveError('Google oturum bileşeni yüklenemedi. Sayfayı yenile.', 0, 'GIS_MISSING'));
      return;
    }
    if (!clientId) {
      reject(createDriveError('Google OAuth istemci kimliği yapılandırılmamış.', 0, 'CLIENT_ID_MISSING'));
      return;
    }

    try {
      const tokenClient = oauth.initTokenClient({
        client_id: clientId,
        scope: DRIVE_SCOPE,
        include_granted_scopes: false,
        login_hint: loginHint || undefined,
        callback: (response) => {
          if (
            response?.error ||
            !response?.access_token ||
            !oauth.hasGrantedAllScopes(response, DRIVE_SCOPE)
          ) {
            reject(createDriveError('Google Drive (drive.file) izni verilmedi.', 403, 'SCOPE_DENIED'));
            return;
          }
          resolve({
            accessToken: response.access_token,
            expiresAt: Date.now() + Number(response.expires_in || 3500) * 1000,
          });
        },
        error_callback: () => {
          reject(createDriveError('Google oturum penceresi kapandı veya açılamadı.', 0, 'POPUP_CLOSED'));
        },
      });
      tokenClient.requestAccessToken({ prompt: '' });
    } catch {
      reject(createDriveError('Google Drive yetkilendirmesi başlatılamadı.', 0, 'GIS_INIT_FAILED'));
    }
  });
}

export async function pickAssignedGoogleFolder({
  accessToken,
  projectNumber,
  pickerKey,
  folderQueryHint = '',
}) {
  await loadGooglePickerApi();
  return new Promise((resolve, reject) => {
    const picker = globalThis.window?.google?.picker;
    if (!picker) {
      reject(createDriveError('Google klasör seçici kullanılamıyor.', 0, 'PICKER_UNAVAILABLE'));
      return;
    }

    const view = new picker.DocsView(picker.ViewId.FOLDERS)
      .setIncludeFolders(true)
      .setSelectFolderEnabled(true)
      .setMode(picker.DocsViewMode.LIST);

    if (folderQueryHint) {
      view.setQuery(folderQueryHint);
    }

    const dialog = new picker.PickerBuilder()
      .addView(view)
      .setTitle('Atanmış kişisel teslim klasörünü seç')
      .setAppId(projectNumber)
      .setDeveloperKey(pickerKey)
      .setOAuthToken(accessToken)
      .setOrigin(globalThis.location.origin)
      .setCallback((data) => {
        const action = data[picker.Response.ACTION];
        if (action === picker.Action.CANCEL) {
          clearTimeout(loadTimeout);
          reject(createDriveError('Klasör seçimi iptal edildi.', 0, 'PICKER_CANCELLED'));
        } else if (action === picker.Action.PICKED) {
          clearTimeout(loadTimeout);
          const [doc] = data[picker.Response.DOCUMENTS] ?? [];
          resolve(doc?.[picker.Document.ID] ?? '');
        } else if (action === picker.Action.LOADED) {
          clearTimeout(loadTimeout);
        }
      })
      .build();

    const loadTimeout = setTimeout(() => {
      dialog.setVisible(false);
      reject(createDriveError('Google klasör seçici zaman aşımına uğradı. Yeniden dene.', 0, 'PICKER_OPEN_TIMEOUT'));
    }, 16000);

    dialog.setVisible(true);
  });
}
