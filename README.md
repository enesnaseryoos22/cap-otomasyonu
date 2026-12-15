# ÇAP ve Yandal Takip Otomasyonu

Selçuk Üniversitesi Teknoloji Fakültesi Bilgisayar Mühendisliği Bölümü için Çift Anadal (ÇAP) ve Yandal (YDP) öğrenci takip sistemi. Başvuru ve öğrenci seçimi sistemde yapılmaz. Sistem, programa kabul edilmiş öğrencileri mezuniyete ya da ayrılışa kadar takip eder.

- **Canlı uygulama:** https://cap-otomasyonu-1.onrender.com (ücretsiz sunucu: uzun süre kullanılmazsa ilk açılış 1 dakika kadar sürebilir)
- **Tasarım açıklaması:** [docs/TASARIM-ACIKLAMASI.md](docs/TASARIM-ACIKLAMASI.md)
- **Güvenlik ve sızma testleri:** [docs/GUVENLIK-TESTLERI.md](docs/GUVENLIK-TESTLERI.md)
- **Kural değerleri, varsayımlar ve kaynak belgeler:** [docs/PROJE-NOTLARI.md](docs/PROJE-NOTLARI.md)

## Test hesapları

Tüm veriler sentetiktir. Depo herkese açık olduğu için şifre burada yazılmaz; canlı uygulamanın şifresi teslim e-postasındadır. Yerel kurulumda şifre, `.env` dosyasındaki `DEMO_SIFRE` değeridir.

| E-posta | Rol | Örnek durum |
| --- | --- | --- |
| koordinator@ornek.edu.tr | Koordinatör | Tüm işlemler |
| baskan@ornek.edu.tr | Bölüm Başkanı | Yalnız görüntüler, hiçbir veriyi değiştiremez |
| ogrenci1@ornek.edu.tr | Öğrenci | Ayşe Yılmaz, yeni ÇAP öğrencisi (EEM → BM) |
| ogrenci2@ornek.edu.tr | Öğrenci | Mehmet Demir, geçmiş dönem notları olan ÇAP öğrencisi |
| ogrenci3@ornek.edu.tr | Öğrenci | Zeynep Kaya, YDP öğrencisi (Makine → BM) |
| ogrenci5@ornek.edu.tr | Öğrenci | Elif Şahin, yan dalı tamamlamış ve anadaldan mezun YDP öğrencisi (sertifika uyarısı) |
| — | — | Can Öztürk: hesabı henüz açılmamış öğrenci (koordinatör "Hesap Aç" ile açar) |

Koordinatörün açtığı yeni hesaplarda öğrenci, geçici şifreyle ilk girişte kendi şifresini belirlemek zorundadır.

## Ne yapar?

| Rol | Yapabildikleri |
| --- | --- |
| Koordinatör | Öğrenci ekler ve hesap açar. Ders kataloğunu ve yönerge kurallarını (sürümlü) düzenler. Ders seçimlerini, notları ve belgeleri onaylar veya gerekçeyle reddeder. Geçmiş dersleri tek tek ya da CSV ile toplu aktarır. Ek belge ister, mesajlaşır, özel not tutar. Uyarılara bakıp mezuniyet, sertifika ve kayıt silme kararı verir. Formları (FORM01 vb.) yazdırır. |
| Öğrenci | Yalnız kendi kartını görür. Ders seçer, dönem sonu notunu transkriptle girer, belge yükler, koordinatörle mesajlaşır. Tamamlanan ve kalan AKTS'yi, uyarılarını görür. |
| Bölüm Başkanı | Koordinatörün gördüğü her şeyi ve işlem kaydını görür; değiştiremez (sunucu ve veritabanı da reddeder). |

Ayrıntılar: [Tasarım açıklaması](docs/TASARIM-ACIKLAMASI.md).

## Teknolojiler

- **Sunucu:** Node.js 24, Express 5, Prisma 6, PostgreSQL 17, Zod (girdi doğrulama), Argon2 (şifre özeti)
- **Arayüz:** React 19, MUI 9, React Router 7, Vite
- **Testler:** Vitest ve Supertest (ayrı test veritabanında)
- **Canlı ortam:** Render (uygulama) ve Neon (PostgreSQL)

## Docker ile çalıştırma

Node.js ve PostgreSQL kurmadan, uygulamayı ve veritabanını birlikte çalıştırır. Gereken tek şey [Docker Desktop](https://www.docker.com/products/docker-desktop/) (Windows'ta WSL 2 ile) ya da Docker Engine ve Docker Compose'tur.

### 1. Ayarlar
Kök klasördeki `.env.example` dosyasını `.env` olarak kopyalayın ve doldurun:
- `POSTGRES_PASSWORD`: veritabanı şifresi (yalnız harf ve rakam)
- `JWT_SECRET`: en az 32 karakterlik rastgele bir değer
- `DEMO_SIFRE`: test hesaplarının şifresi (şifre kurallarına uymalı: en az 10 karakter, harf ve rakam, yaygın olmayan)

### 2. İmajı oluşturma ve çalıştırma
```
docker compose up --build
```

- İlk çalıştırmada uygulama imajı (`cap-otomasyonu:latest`) oluşturulur, PostgreSQL 17 imajı indirilir.
- Veritabanı ICU `tr-TR` ile oluşturulur. Uygulama açılırken tabloları kurar ve örnek veriyi yükler.
- `Sunucu çalışıyor` yazısı görününce tarayıcıda http://localhost:3000 adresini açın. Test hesapları yukarıdadır; şifre `.env` dosyasındaki `DEMO_SIFRE` değeridir.

### 3. Durdurma ve sıfırlama
```
docker compose down       # durdurur; veri korunur
docker compose down -v    # durdurur ve veritabanını siler (sonraki açılışta örnek veri yeniden yüklenir)
```

### Temiz ortam testi (15 Aralık 2026)
Depo boş bir klasöre klonlandı, yalnız `.env` oluşturuldu ve boş bir veritabanıyla `docker compose up --build` çalıştırıldı (Windows 11, Docker Desktop 29.10, WSL 2):
- İmaj oluştu. Açılışta tablolar kuruldu ve örnek veri yüklendi (118 ders, yönerge ayarları, test hesapları).
- Arayüz http://localhost:3000 adresinde açıldı. Altı test hesabıyla giriş yapıldı (tarayıcıda ve API ile).
- Öğrenci hesabı koordinatör sayfasına erişemedi (403).
- Veritabanında Türkçe sıralama (Cam, Çay, Ilık, İnce …) ve büyük harf (`istanbul ılık` → `İSTANBUL ILIK`) doğru çalıştı.
- Uygulama yeniden başlatıldı. Veri korundu, örnek veri ikinci kez yüklenmedi.

### İmajın içeriği
- `Dockerfile` iki aşamalıdır. Önce arayüz derlenir, sonra sunucu kurulur. Derlenmiş arayüz sunucu tarafından aynı adresten verilir.
- `.dockerignore`, `node_modules`, `.env` dosyaları, testler ve belgeler gibi gereksiz ve gizli dosyaları imajın dışında tutar.
- `docker-compose.yml` iki servis tanımlar: `veritabani` (PostgreSQL 17, veri `veri` biriminde kalıcıdır) ve `uygulama` (3000 numaralı port).

## Kurulum (yerel bilgisayar, Docker'sız)

### 1. Gerekenler
- Node.js 24 LTS
- PostgreSQL 17

### 2. Veritabanı
Veritabanı Türkçe sıralama ve büyük/küçük harf için ICU `tr-TR` ile oluşturulur. `postgres` kullanıcısıyla (`psql -U postgres`):

```sql
CREATE ROLE cap_app LOGIN CREATEDB PASSWORD 'bir-sifre-secin';
CREATE DATABASE cap_otomasyonu OWNER cap_app ENCODING 'UTF8'
  LOCALE_PROVIDER icu ICU_LOCALE 'tr-TR' LOCALE 'C' TEMPLATE template0;
CREATE DATABASE cap_otomasyonu_test OWNER cap_app ENCODING 'UTF8'
  LOCALE_PROVIDER icu ICU_LOCALE 'tr-TR' LOCALE 'C' TEMPLATE template0;
```

Türkçe karakter içeren SQL'i Windows'ta `-c` ile değil, UTF-8 bir dosyadan (`psql -f dosya.sql`) çalıştırın.

### 3. Ayarlar
`server/.env.example` dosyasını `server/.env` olarak kopyalayın ve doldurun:
- `DATABASE_URL` ve `DIRECT_URL`: 2. adımdaki veritabanının adresi (yerelde ikisi aynı)
- `JWT_SECRET`: en az 32 karakterlik rastgele bir değer
- `DEMO_SIFRE`: test hesaplarının şifresi (zorunlu; şifre kurallarına uymalı: en az 10 karakter, harf ve rakam, yaygın olmayan)

`.env` dosyası git'e eklenmez.

### 4. Bağımlılıklar, tablolar ve örnek veri
```
cd server
npm install
npm run db:deploy
npm run db:seed

cd ../client
npm install
```

`db:deploy` tabloları ve veritabanı kurallarını oluşturur. `db:seed` ders kataloğunu, EEM → BM protokolünü, yönerge ayarlarını ve test hesaplarını yükler. Seed ikinci kez çalıştırılırsa var olan veriye dokunmaz, yalnız eksik ayarları ekler.

### 5. Çalıştırma
İki terminalde:

```
cd server
npm start          # API: http://localhost:3000
```

```
cd client
npm run dev        # Arayüz: http://localhost:5173
```

Tarayıcıda http://localhost:5173 adresini açın. Arayüz, `/api` isteklerini 3000 numaralı porttaki sunucuya yönlendirir.

Tek sunucuyla çalıştırmak için önce arayüzü derleyin (`cd client && npm run build`). Sonra `cd server && npm start` ile hem API'yi hem arayüzü http://localhost:3000 adresinden açın.

## Testler

```
cd server
npm test
```

Testler ayrı bir veritabanında (`cap_otomasyonu_test`) çalışır ve geliştirme verisine dokunmaz. Yavaş bir bilgisayarda zaman aşımı olursa dosyaları sırayla çalıştırın: `npx vitest run --no-file-parallelism`. Kapsam: veritabanı kuralları, yetki, onay akışı, ders takibi, kural motoru ve uyarılar, belge ve dosya kontrolü, mesajlaşma, CSV aktarımı ve sızma testleri. Sonuçlar ve saldırı senaryoları: [docs/GUVENLIK-TESTLERI.md](docs/GUVENLIK-TESTLERI.md).

## Canlı ortama kurulum (Render + Neon)

- **Render:** "Web Service" oluşturulur.
  - Build komutu: `npm run build`. Bu komut bağımlılıkları kurar, arayüzü derler, tabloları günceller ve seed'i çalıştırır.
  - Start komutu: `npm start`.
- **Ortam değişkenleri:** `.env.example` ile aynıdır. Ayrıca `NODE_ENV=production` yazılır. Neon'da `DATABASE_URL` havuzlu adres, `DIRECT_URL` havuzsuz adrestir.

## Klasörler

```
server/
  prisma/schema.prisma      veri modeli (27 tablo)
  prisma/migrations/        tablolar ve veritabanı kuralları (CHECK, tetikleyiciler)
  prisma/seed.js            örnek veri ve yönerge ayarlarının ilk sürümü
  prisma/veri/              ders kataloğu ve protokol (CSV)
  src/routes/               API uçları (kimlik, öğrenci, plan, belge, iletişim, kural, aktarım …)
  src/services/             kural motoru, öğrenci kartı, CSV aktarımı
  src/lib/                  işlem kaydı, dosya kontrolü, şifre kuralı, ayar okuma
  src/middleware/kimlik.js  oturum, rol ve CSRF denetimi
  tests/                    otomatik testler
client/
  src/pages/                sayfalar (giriş, paneller, öğrenci kartı, katalog, kurallar, aktarım, formlar)
  src/components/           ortak bileşenler (tablolar, pencereler, mesajlar, bildirimler)
docs/                       tasarım açıklaması, güvenlik raporu, proje notları, kaynak belgeler
Dockerfile                  uygulama imajı (arayüz + sunucu)
docker-compose.yml          uygulama ve PostgreSQL birlikte
.env.example                Docker Compose ayarları (.env olarak kopyalanır)
```
