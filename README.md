# kullanıcıadınınyanında#CTRLolanlarderneği

300 benzersiz, mizahi göreve sahip; X (Twitter) kullanıcı adıyla görev alınan, kalıcı JSON tabanlı (sıfır `localStorage`, sıfır Supabase) topluluk sitesi.

## Öne Çıkan Özellikler

- **300 benzersiz görev** (`data/roles.json`, 12 kategori × 25 görev)
- **`#001 Dernek Başkanı` koltuğu** başlangıçta **`@enesberrke`** adına mühürlü gelir
- **Sıfır `localStorage` / `sessionStorage`** — Cihaz kilidi ve yönetici oturumu tamamen **HMAC imzalı HttpOnly çerez** + **SHA-256 IP hash** ile sunucu tarafında tutulur
- **1 X hesabı = 1 görev** kuralı (kalıcıdır; kullanıcılar görevi bırakıp değiştiremez)
- **Canlı X profil fotoğrafları** (`unavatar.io/x/{kullaniciadi}` + yüklenemezse şık baş harf SVG yedeği)
- **İndirilebilir Görev Mazbatası (PNG)** + tek tıkla **X'te Paylaş** butonu
- **Arama, kategori filtresi, Boşta/Dolu filtresi** ve **Bana Rastgele Görev Seç**
- **Şifreli Admin Paneli** (`Ctrl+Shift+A` veya sayfa altındaki *Yönetici Girişi* linki): görev silip boşa çıkarma, manuel görev atama, bekleme süresi/IP limiti ayarları, alımları durdurma, duyuru güncelleme, **JSON yedek indir / geri yükle**

---

## ⚠️ Vercel'de JSON Dosyası Hakkında Çok Önemli Bilgi

Vercel **serverless** mimariyle çalıştığı için dosya sistemi **salt-okunurdur** (deploy içindeki `data/db.json` dosyasına çalışma anında kalıcı yazılamaz; `/tmp` geçicidir ve soğuk başlangıçta silinir).

Supabase gibi **harici bir veritabanı kullanmadan** Vercel'de gerçek bir **`.json` dosyasını kalıcı tutmak** için proje iki hazır yöntemle gelir:

### Yöntem 1 — GitHub JSON Deposu *(Önerilen · %100 Ücretsiz · Gerçek `.json` dosyası)*
1. GitHub'da ayrı ve **Private (Gizli)** boş bir repo oluşturun (örnek: `enesberrke/ctrl-dernek-data`).
2. GitHub → **Settings → Developer settings → Personal access tokens → Fine-grained tokens** üzerinden sadece o repoya **Contents: Read and write** yetkisi olan bir token oluşturun.
3. Vercel → Projeniz → **Settings → Environment Variables** kısmına şunları ekleyin:
   - `ADMIN_PASSWORD` = *(güçlü bir şifre)*
   - `SESSION_SECRET` = *(rastgele uzun bir metin)*
   - `GITHUB_TOKEN` = *(oluşturduğunuz token)*
   - `GITHUB_REPO` = `enesberrke/ctrl-dernek-data`
   - `GITHUB_BRANCH` = `main`
   - `GITHUB_PATH` = `db.json`
4. Vercel'de **Redeploy** yapın! Artık her görev alımında veriler doğrudan private reponuzdaki `db.json` dosyasına `[skip ci]` ile kaydedilir.

### Yöntem 2 — Vercel Blob *(Vercel'in kendi dahili dosya alanı)*
1. Vercel → Projeniz → **Storage → Create Storage → Blob** seçin ve **Private** olarak oluşturup projeye bağlayın.
2. Environment Variables'a `ADMIN_PASSWORD` ve `SESSION_SECRET` ekleyin (`BLOB_READ_WRITE_TOKEN` otomatik bağlanır).
3. Veriler `ctrl-dernek-db.json` adıyla Vercel Blob içinde saklanır. *(ETag kontrolüyle çakışmasız yazılır.)*

> Not: Yukarıdaki iki yöntemden hiçbiri tanımlı değilken Vercel'e yüklerseniz site çökmez, geçici `/tmp` klasörünü kullanır ve Admin Paneli'nde kırmızı uyarı gösterir.

---

## Bilgisayarda (Yerel) Çalıştırma

Hiçbir paket yüklemeye (`npm install`) bile gerek yok! Node.js 18+ yeterlidir:

```bash
cp .env.example .env
# .env dosyasında ADMIN_PASSWORD değerini düzenleyin
node server.js
```

Tarayıcıda `http://localhost:3000` adresini açın. Yerel modda veriler doğrudan **`data/db.json`** dosyasına atomik olarak yazılır.

## Vercel'e Yayınlama

1. Bu klasörü bir GitHub reposuna yükleyin.
2. [vercel.com](https://vercel.com) → **Add New Project** → repoyu seçin.
3. **Framework Preset**: `Other` (hiçbir build komutu gerekmez).
4. Yukarıdaki Environment Variables değerlerini girin (`ADMIN_PASSWORD`, `SESSION_SECRET` ve `GITHUB_*` veya Vercel Blob).
5. **Deploy**!

## Klavye Kısayolları
- `Ctrl + Shift + K` (veya `/`): Görev arama kutusuna odaklan
- `Ctrl + Shift + A`: Yönetici Panelini aç

---

*Bu proje tamamen mizah ve eğlence amaçlıdır; resmî bir dernek değildir ve X (Twitter) ile bağlantısı yoktur.*
