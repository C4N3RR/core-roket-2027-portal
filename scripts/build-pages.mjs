// CORE Roket 2027 · GitHub Pages Statik Yayın Paketleyici
// Yalnızca herkese açık statik arayüz dosyalarını dist/ klasörüne kopyalar ve
// yalnızca Supabase genel uç noktasını içeren temiz runtime-config.json üretir.
// Hiçbir yerel test dosyası, Google anahtarı, Drive bağlantısı veya üye kaydı pakete dahil edilmez.

import { cp, mkdir, rm, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const ROOT_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DIST_DIR = path.join(ROOT_DIR, 'dist');

await rm(DIST_DIR, { recursive: true, force: true });
await mkdir(DIST_DIR, { recursive: true });

for (const item of ['index.html', '404.html', '.nojekyll', 'assets', 'src']) {
  await cp(path.join(ROOT_DIR, item), path.join(DIST_DIR, item), { recursive: true });
}

const runtimeConfig = {
  mode: 'supabase',
  supabaseUrl: process.env.SUPABASE_URL || 'https://YOUR_PROJECT_REF.supabase.co',
  supabaseAnonKey: process.env.SUPABASE_ANON_KEY || 'YOUR_SUPABASE_PUBLISHABLE_ANON_KEY',
  edgeVerifySubmissionUrl:
    process.env.EDGE_VERIFY_SUBMISSION_URL ||
    'https://YOUR_PROJECT_REF.supabase.co/functions/v1/verify-drive-submission',
};

await writeFile(path.join(DIST_DIR, 'runtime-config.json'), JSON.stringify(runtimeConfig, null, 2) + '\n');
console.log('GitHub Pages statik paketi hazırlandı: dist/');
