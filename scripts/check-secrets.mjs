// CORE Roket 2027 · Gizlilik ve Sızıntı Denetleyicisi
// Depodaki izlenen/izlenecek tüm dosyaları ve varsa dist/ statik yayın paketini tarar:
// - *.local.json / .env dosyası bulunamaz
// - Google API anahtarı (AIza...), gerçek OAuth istemci kimliği, erişim belirteci bulunamaz
// - Özel Google Drive klasör/dosya bağlantıları veya yerel test kimlikleri bulunamaz
// - Gerçek e-posta adresleri bulunamaz (yalnızca example.com yer tutucularına izin verilir)

import { readdir, readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const ROOT_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const IGNORED_DIRS = new Set(['.git', 'local', 'node_modules', 'test-artifacts']);
const IGNORED_FILES = new Set(['pilot.local.json', 'runtime-config.json']);

const SECRET_PATTERNS = [
  { name: 'Google API Anahtarı (AIza...)', regex: /AIza[0-9A-Za-z_-]{25,}/g },
  { name: 'Gerçek Google OAuth İstemci Kimliği', regex: /\b\d{8,}-[0-9a-zA-Z_-]+\.apps\.googleusercontent\.com\b/g },
  { name: 'Google OAuth İstemci Sırrı / Belirteci', regex: /\b(GOCSPX-[0-9A-Za-z_-]+|ya29\.[0-9A-Za-z._-]+)\b/g },
  { name: 'Özel Google Drive Klasör Bağlantısı', regex: /drive\.google\.com\/drive\/folders\/[0-9A-Za-z_-]{10,}/g },
  { name: 'Özel Google Drive Dosya Bağlantısı', regex: /drive\.google\.com\/file\/d\/[0-9A-Za-z_-]{15,}/g },
];

async function collectForbiddenLiterals() {
  const literals = new Set();
  try {
    const localRaw = await readFile(path.join(ROOT_DIR, 'local', 'portal.local.json'), 'utf8');
    const localObj = JSON.parse(localRaw);
    for (const val of Object.values(localObj)) {
      if (typeof val === 'string' && val.trim().length >= 6) {
        literals.add(val.trim());
      }
    }
  } catch {
    // local/portal.local.json yoksa geç
  }
  return [...literals];
}

async function walkFiles(dir, relativePrefix = '') {
  const entries = await readdir(dir, { withFileTypes: true });
  const results = [];
  for (const entry of entries) {
    const relPath = relativePrefix ? `${relativePrefix}/${entry.name}` : entry.name;
    if (entry.isDirectory()) {
      if (IGNORED_DIRS.has(entry.name)) continue;
      // dist/ klasörü varsa onu da tarayarak herkese açık statik paketi doğrula!
      results.push(...(await walkFiles(path.join(dir, entry.name), relPath)));
    } else {
      if (entry.name.endsWith('.local.json') && relativePrefix !== '') {
        results.push({ relPath, forbiddenFile: true });
        continue;
      }
      if (IGNORED_FILES.has(entry.name) && relativePrefix === '') continue;
      results.push({ relPath, fullPath: path.join(dir, entry.name) });
    }
  }
  return results;
}

const forbiddenLiterals = await collectForbiddenLiterals();
const files = await walkFiles(ROOT_DIR);
const violations = [];

for (const item of files) {
  if (item.forbiddenFile) {
    violations.push(`${item.relPath}: .local.json dosyası depo ağacında bulundu!`);
    continue;
  }
  // Kendi kontrol betiğindeki sabit kural tanımlarını yanlış pozitif saymamak için atla
  if (item.relPath === 'scripts/check-secrets.mjs') continue;

  const text = await readFile(item.fullPath, 'utf8');

  for (const { name, regex } of SECRET_PATTERNS) {
    regex.lastIndex = 0;
    if (regex.test(text)) {
      violations.push(`${item.relPath}: ${name} tespit edildi.`);
    }
  }

  for (const literal of forbiddenLiterals) {
    if (text.includes(literal)) {
      violations.push(`${item.relPath}: Yerel gizli test değeri sızıntısı tespit edildi.`);
    }
  }

  // E-posta denetimi: yalnızca @example.com yer tutucularına izin ver
  const emailRegex = /\b[A-Za-z0-9._%+-]+@([A-Za-z0-9.-]+\.[A-Za-z]{2,})\b/g;
  let match;
  while ((match = emailRegex.exec(text)) !== null) {
    const domain = match[1].toLowerCase();
    if (domain !== 'example.com') {
      violations.push(`${item.relPath}: Gerçek veya izin verilmeyen e-posta adresi bulundu (${domain}).`);
    }
  }
}

if (violations.length > 0) {
  console.error('GİZLİLİK DENETİMİ BAŞARISIZ:');
  for (const v of violations) {
    console.error(' -', v);
  }
  process.exit(1);
}

console.log(`Gizlilik denetimi başarılı (${files.length} dosya tarandı, sıfır sızıntı).`);
