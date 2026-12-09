# Güvenlik ve Sızma Testleri Raporu

**Proje:** ÇAP ve Yandal Takip Otomasyonu · **Tarih:** 7 Aralık 2026

## 1. Kapsam ve yöntem

- **Hedef:** uygulamanın API'si ve arayüzü. Testler yerel kopyada, yalnız sentetik veriyle yapıldı. Canlı sitede (Render) yalnız okuma yapıldı: güvenlik başlıkları ve HTTPS yönlendirmesi kontrol edildi, veri yazılmadı.
- **Yöntem:** OWASP Top 10 (2021) başlıklarına göre saldırı senaryoları yazıldı. Her senaryo otomatik bir testtir ve her `npm test` çalıştırmasında yeniden denenir:
  - sızma testleri: `server/tests/guvenlik.test.js`;
  - dosya ve yetki testleri: `belge.test.js`, `iletisim.test.js`, `kimlik.test.js`;
  - veritabanı kuralları: `veritabani.test.js`.
- **Ek kontroller:**
  - bağımlılık taraması (`npm audit`);
  - tarayıcıda elle deneme (Playwright ile ekran görüntüsü alınarak).
- **Sonuç:** 139 testin tamamı geçiyor. Testler sırasında bulunan 7 açık kapatıldı (bölüm 3).

## 2. Denenen saldırılar ve sonuçları

| # | OWASP | Saldırı | Beklenen | Sonuç |
|---|---|---|---|---|
| 1 | A01 Yetki | Öğrenci başka öğrencinin kartını, belgesini, yazışmasını, özel notlarını açar (IDOR) | 403 / 404 | Engellendi |
| 2 | A01 Yetki | Öğrenci koordinatör işlemi yapar (GANO girme, kural değiştirme, öğrenci listesi, işlem kaydı) | 403 | Engellendi |
| 3 | A01 Yetki | Bölüm başkanı (salt okunur) kayıt değiştirir | 403 | Engellendi |
| 4 | A01 Yetki | İstek gövdesine `durum`, `kaynak`, `kullaniciId`, `id` eklenir (mass assignment) | Alanlar yok sayılır | Engellendi |
| 5 | A01 Yetki | CSRF: başka siteden, jetonsuz veya yanlış jetonla değiştirici istek | 403 | Engellendi |
| 6 | A02 Kriptografi | Şifreler düz metin saklanır mı? | argon2 özeti | Doğru |
| 7 | A02 Kriptografi | HTTP ile bağlantı | HTTPS'e 301, HSTS | Doğru (canlı) |
| 8 | A03 Enjeksiyon | SQL enjeksiyonu: giriş formu, adres parametreleri, sorgu parametreleri (`' OR 1=1 --`, `;DROP TABLE`) | Sonuç vermez, 4xx | Engellendi (Prisma parametreli sorgu + Zod doğrulama) |
| 9 | A03 Enjeksiyon | Kayıtlı XSS: mesaja `<script>` ve `onerror` yazılır | Düz metin saklanır, arayüz kaçışlar | Engellendi |
| 10 | A03 Enjeksiyon | Uzantısı .pdf olan .exe, .html, betikli PDF, EICAR test virüsü, yarım yüklenmiş dosya | 400 ve işlem kaydı | Engellendi |
| 11 | A04 Tasarım | Mesaj, işlem kaydı, onaylı kayıt silinir veya değiştirilir | Veritabanı reddeder | Engellendi (trigger) |
| 12 | A05 Yapılandırma | Güvenlik başlıkları (CSP, X-Frame-Options, nosniff, HSTS), `X-Powered-By` gizli | Var | Doğru (yerel ve canlı) |
| 13 | A05 Yapılandırma | Bozuk JSON, 100 KB üstü gövde, geçersiz kimlik; hata ayrıntısı sızar mı | 400 / 413 / 404, ayrıntısız | Doğru (bulgu 4 düzeltildi) |
| 14 | A05 Yapılandırma | Dizin aşma: `/../server/.env`, `%2e%2e`, `..%2f` | Sunucu dosyası okunamaz | Engellendi |
| 15 | A06 Bileşenler | `npm audit` | Bilinen açık kalmaz | Düzeltildi, 3'ü kabul edildi (bölüm 4) |
| 16 | A07 Kimlik | Kaba kuvvet: aynı hesaba 5 hatalı şifre / aynı IP'den çok deneme | Hesap 15 dk kilitlenir / 429 | Engellendi |
| 17 | A07 Kimlik | Kullanıcı tahmini: olmayan e-posta ile yanlış şifre ayırt edilir mi | Aynı mesaj ve süre | Ayırt edilemiyor |
| 18 | A07 Kimlik | Token sahteciliği: `alg: none`, tahmin edilen anahtarla imzalı koordinatör tokenı | 401 | Engellendi |
| 19 | A07 Kimlik | Geçici şifreyle kalıcı kullanım, zayıf/yaygın/kişisel bilgi içeren şifre | Şifre değiştirmeden işlem yok, kurallar | Engellendi (bulgu 2–3) |
| 20 | A07 Kimlik | Şifre değişince / hesap pasif olunca eski oturum çalışır mı | 401 | Engellendi (bulgu 1) |
| 21 | A07 Kimlik | Oturum çerezi JavaScript'ten okunur mu, başka siteye gider mi | HttpOnly, SameSite=Strict, Secure | Doğru |
| 22 | A09 Kayıt | Girişler, başarısız denemeler, kilitlenme, reddedilen dosyalar, şifre değişikliği kaydedilir mi | İşlem kaydında | Doğru (kayıt değiştirilemez) |

## 3. Testlerde bulunan ve düzeltilen açıklar

| # | Bulgu | Risk | Düzeltme |
|---|---|---|---|
| 1 | Pasif yapılan hesabın ya da şifresi değişen hesabın açık oturumu, token süresi dolana kadar (2 saat) çalışıyordu | Orta | Hesap her istekte veritabanından okunur. Pasif hesap ve şifre değişiminden önceki oturumlar hemen kapanır. |
| 2 | Koordinatörün verdiği geçici şifre süresiz kullanılabiliyordu | Orta | İlk girişte şifre değiştirmek zorunlu. Değiştirilmeden yalnız şifre sayfası açılır (sunucu da reddeder). |
| 3 | Şifre kuralı yoktu | Orta | En az 10 karakter, harf ve rakam. Yaygın şifre listesi ve e-posta adı / öğrenci no reddedilir. Yeni şifre eskisiyle aynı olamaz. |
| 4 | Adreste geçersiz kimlik ve bozuk JSON 500 hatası veriyordu | Düşük | 404 / 400 döner. Hata ayrıntısı yalnız sunucu günlüğüne yazılır. |
| 5 | Token doğrulamasında algoritma sabit değildi | Düşük | Yalnız HS256 kabul edilir. |
| 6 | Bağımlılıklarda bilinen açıklar (body-parser DoS, cross-spawn, react-router) | Orta | `npm audit fix` ile güncellendi. |
| 7 | Şifresini unutan öğrenci için yol yoktu (e-posta gönderimi yok) | Düşük | Koordinatör "Şifre Sıfırla" ile yeni geçici şifre verir. Eski oturumlar kapanır, kilit kalkar, işlem kaydına yazılır. |

## 4. Kabul edilen riskler ve sınırlar

- **`npm audit` kalanları:**
  - `deepmerge-ts` ve `effect` yalnız Prisma'nın komut satırı aracında kullanılıyor. Bu araç kurulum ve tablo güncellemede çalışır, kullanıcı girdisi almaz. Düzeltme Prisma 7'ye geçmeyi gerektirir; teslimden önce bu sürüm değişikliği yapılmadı.
  - `zod` açığı çok büyük dizilerin doğrulanmasıyla ilgili. İstek gövdesi 100 KB, CSV dosyası 1 MB ve 2000 satırla sınırlı olduğu için etkisi yok. Düzeltme Zod 4 gerektirir.
- **Antivirüs:** dosya kontrolü imzaya dayanır: dosya türü (magic number), EICAR, çalıştırılabilir program, PDF içinde betik ve dosya bütünlüğü. Gerçek bir antivirüs motoru (ör. ClamAV) bağlı değil. Ücretsiz sunucuda çalıştırılamadığı için öneri olarak bırakıldı. Yüklenen dosya hiçbir zaman sunucuda çalıştırılmaz ve her zaman indirme olarak gönderilir.
- **E-posta:** e-posta sunucusu tanımlı değil. Bildirimler uygulama içindedir, geçici şifreyi koordinatör iletir.
- **İki aşamalı doğrulama yok.**
- **Kaba kuvvet sınırı bellekte tutulur:** sunucu yeniden başlarsa sayaç sıfırlanır. Hesap kilidi ise veritabanındadır ve kalıcıdır.
- Testler sentetik veriyle yapıldı. Canlı sitede saldırı denemesi yapılmadı.

## 5. Testleri yeniden çalıştırma

```
cd server
npm test                                # tüm testler (139)
npx vitest run tests/guvenlik.test.js   # yalnız sızma testleri
npm audit --omit=dev                    # bağımlılık taraması
```
