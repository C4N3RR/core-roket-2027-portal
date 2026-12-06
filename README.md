# CORE Roket 2027 · Takım Portalı

Takım üyelerinin haftalık kişisel görevlerini gördüğü, görev çıktılarını doğrudan atanmış kişisel Google Drive klasörlerine yüklediği, kaptanın tüm teslimleri süzdüğü ve onaylı üyelerin ortak alana eriştiği sade web portalı.

## Kapsam ve Güvenlik İlkeleri

- **Google ile Giriş ve Yetki:** Supabase Google OAuth ve Satır Düzeyi Güvenlik (`RLS`) ile çalışır. Her istekte aktif üyelik (`status = 'active'`), rol (`member` / `captain`) ve hedef Drive klasör kimliği sunucu tarafında doğrulanır.
- **Yalıtım:** Üye yalnızca kendisine atanan görevleri ve kendi teslimlerini görür. Kaptan tüm takım teslimlerini hafta, üye ve durum süzgeçleriyle izler. Onaysız (`pending`) veya erişimi kaldırılmış (`revoked`) hesaplar ne özel görevlere ne de Ortak Alan’a erişebilir.
- **Kişisel Klasöre Doğrudan Teslim (`drive.file` + Google Picker):** Üye ilk teslimde atanmış klasörünü Google Picker ile bağlar. Yükleme öncesi Drive üzerinde tekil dosya kimliği (`generateIds`) ayrılır; kesilen bir yükleme yeniden denendiğinde aynı kimlik kullanılır ve ikinci dosya veya çift teslim kaydı oluşmaz.
- **Sıfır Gizli Bilgi Sızıntısı:** Google anahtarları, OAuth belirteçleri, özel Drive klasör bağlantıları ve üye bilgileri depoda veya herkese açık statik dosyalarda tutulmaz; tamamı giriş sonrası yalnızca aktif üyelere sunulur.
- **Arayüz:** Masaüstü ve mobilde tek sütun uyumlu, açık ve karanlık mod destekli, yazılı durum etiketli sade tasarım.

## Yerel Geliştirme ve Doğrulama

1. Yerel doğrulama sunucusunu başlat:
   ```bash
   npm start
   ```
   Uygulama varsayılan olarak `http://localhost:4173` adresinde açılır.
2. Kişisel Google Cloud test istemcisiyle gerçek Drive yüklemesini yerelde denemek için `local.pilot.example.json` şablonunu git tarafından yoksayılan `local/portal.local.json` konumuna kopyalayıp kendi özel test alanı değerlerini gir.
3. Otomatik yetki, Drive kesinti/yeniden deneme ve gizlilik testlerini çalıştır:
   ```bash
   npm test
   npm run check:secrets
   npm run build:pages
   ```

## Üretim Kurulumu (Supabase + GitHub Pages)

1. **Supabase Projesi:**
   - Yeni bir Supabase projesi oluştur ve SQL Editor üzerinden `supabase/migrations/202612060001_core_roket_portal.sql` dosyasını çalıştır.
   - Authentication → Providers → Google bölümünden takımın Google OAuth istemcisini etkinleştir ve GitHub Pages yayın adresini izinli yönlendirme adreslerine (`Redirect URLs`) ekle.
   - İsteğe bağlı sunucu tarafı doğrudan Drive API doğrulaması için `supabase/functions/verify-drive-submission` Edge işlevini dağıt.
   - `public.portal_runtime_settings` tablosuna kısıtlanmış Google Picker anahtarını, proje numarasını ve OAuth istemci kimliğini gir; ilk kaptan kaydını `public.members` tablosuna `role = 'captain'`, `status = 'active'` olarak ekle.
2. **GitHub Pages Deposu:**
   - Depo `Settings → Secrets and variables → Actions → Variables` altına `SUPABASE_URL`, `SUPABASE_ANON_KEY` ve `EDGE_VERIFY_SUBMISSION_URL` değişkenlerini tanımla.
   - `main` dalına yapılan her aktarımda `.github/workflows/deploy-pages.yml` önce gizlilik denetimini (`npm run check:secrets`) çalıştırır, ardından `dist/` paketini GitHub Pages’e yayımlar.

## Kaptan İşletim Adımları

- **Üye Ekleme ve Klasör Eşleme:** Kaptan panelinde **Üyeler** sekmesinden **Üye ekle** (veya bekleyen hesap için **Onayla / Eşle**) düğmesine bas. Üyenin Google e-postasını, `Onaylı (Aktif)` durumunu ve Drive’daki kişisel klasör kimliğini (`driveFolderId`) kaydedip eşle.
- **Haftalık Görev Dağıtımı:** **Görevler** (veya **Teslimler → Görev ata**) ekranından hafta kodunu, üyeyi, görev adını, beklenen çıktıyı, son tarihi ve varsa ilgili kaynak bağlantılarını girip **Görevi yayımla** düğmesine bas. Mevcut görevleri **Düzenle** ile güncelleyebilirsin.
- **Teslim İzleme:** **Teslimler** sekmesinden hafta, üye ve durum (`Teslim edildi`, `Bekliyor`, `Gecikti · Bekliyor`) filtreleriyle tüm takımın yüklemelerini süz; teslim bağlantısından dosyayı doğrudan Drive’da aç.
- **Erişim Kaldırma:** Takımdan ayrılan üye için **Üyeler** sekmesinde **Erişimi kaldır** düğmesine bas (`status = 'revoked'`). Portal erişimi anında kapanır; ayrıca Google Drive’daki ilgili klasör paylaşım yetkisini de kaldır.
