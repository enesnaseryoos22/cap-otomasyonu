# Tasarım Açıklaması

**Proje:** ÇAP ve Yandal Takip Otomasyonu
**Bölüm:** Selçuk Üniversitesi Teknoloji Fakültesi, Bilgisayar Mühendisliği
**Hazırlayanlar:** Anas Naser (233311085), Joud Alrahman Aljabban (233311104)
**Tarih:** Aralık 2026

Bu belge sistemin mimarisini, veri modelini, iş kurallarını, güvenlik önlemlerini ve testlerini özetler. Kurulum adımları [README](../README.md) dosyasındadır.

## 1. Amaç ve kapsam

Sistem, ÇAP ve yandal programına **kabul edilmiş** öğrencileri takip eder. Başvuru değerlendirme ve öğrenci seçimi sistem dışındadır.

Kaynak belgeler:
- koordinatörün sistem çerçevesi e-postası;
- Çift Ana Dal Yönergesi (2026) ve Yan Dal Yönergesi (2023);
- BM Çift Anadal Rehberi;
- EEM → BM protokolü;
- ÇAP ve yandal formları.

Yönergeyle e-posta çelişirse yönerge esas alınmıştır. Belgeler arasındaki belirsizlikler ve kullanılan varsayımlar [PROJE-NOTLARI.md §7](PROJE-NOTLARI.md) dosyasında listelenmiştir.

**Roller:**

| Rol | Yetki |
| --- | --- |
| Koordinatör | Öğrenci ekler, hesap açar, onaylar/reddeder, ayarları ve kataloğu düzenler, karar verir |
| Öğrenci | Yalnız kendi bilgilerini görür ve yönetir; girdiği her kayıt koordinatör onayına düşer |
| Bölüm Başkanı | Her şeyi ve işlem kaydını görür, hiçbir veriyi değiştiremez |

Hesapları koordinatör açar. Öğrenciler kendi kendine kayıt olmaz.

## 2. Mimari

```
 Tarayıcı (React + MUI)
      │  HTTPS, oturum çerezi (HttpOnly) + CSRF jetonu
      ▼
 Express sunucusu (Node.js)
   ├─ kimlik ara katmanı: oturum, rol, CSRF, zorunlu şifre değişimi
   ├─ rotalar: kimlik, öğrenci, plan, dönem, belge, iletişim, katalog, kural, aktarım, panel
   ├─ servisler: kural motoru, öğrenci kartı, CSV aktarımı
   └─ Prisma (parametreli sorgular)
      ▼
 PostgreSQL 17 (ICU tr-TR)
   └─ CHECK kısıtları ve tetikleyiciler: silme yasağı, onay geçişleri, rol denetimi
```

- **Tek sunucu, tek adres:** Express hem API'yi (`/api/...`) hem derlenmiş arayüzü sunar. Arayüz ve API aynı adresten çalıştığı için çerez `SameSite=Strict` ile gönderilebilir.
- **Kuralların iki katmanda denetlenmesi:** Her yetki ve iş kuralı önce sunucuda denetlenir. En kritik olanlar ayrıca veritabanında da denetlenir: silme yasağı, onaylı kaydın kilitlenmesi, kimin hangi kaydı onaylayabileceği. Böylece sunucu kodunda bir hata olsa bile veri bozulmaz.
- **Arayüz yalnız gösterir:** Düğmelerin gizlenmesi kolaylık içindir, güvenlik değildir. Gizli bir işlem adresi doğrudan çağrılırsa sunucu 403 döner.
- **Canlı ortam:**
  - Uygulama Render'da, veritabanı Neon'dadır (PostgreSQL).
  - Her kurulumda tablolar güncellenir (`prisma migrate deploy`) ve eksik ayarlar eklenir (seed).

## 3. Veri modeli

Veritabanında 27 tablo vardır. Kod ve tablo adları Türkçedir. Tablolarda snake_case (`ogrenci.ogrenci_no`), kodda camelCase (`ogrenci.ogrenciNo`) kullanılır.

| Grup | Tablolar | Açıklama |
| --- | --- | --- |
| Kimlik | `kullanici` | Rol, argon2 şifre özeti, hatalı giriş sayacı, kilit, zorunlu şifre değişimi |
| Akademik yapı | `bolum`, `donem`, `ders` | Bölümler, dönemler (Güz/Bahar/Yaz), ders kataloğu (Bologna'dan 118 BM dersi) |
| Protokol | `protokol`, `protokol_satiri`, `ozel_sart` | Anadal → BM protokolü; her satır bir ders ya da seçmeli yuvası; dipnot özel şartları |
| Öğrenci | `ogrenci`, `izinli_donem`, `anadal_gano_kaydi` | Öğrenci kartı, kayıt dondurma/mazeret dönemleri, anadal GANO geçmişi (kaynağıyla) |
| Ders takibi | `plan_dersi`, `ders_denemesi`, `not_girisi`, `katalog_disi_ders_talebi` | Öğrencinin ders planı; her dersin ayrı ayrı denemeleri; transkriptle girilen notlar |
| Belgeler | `belge`, `belge_icerigi`, `belge_talebi` | Belge sürümleri, dosya içeriği (SHA-256 ile), koordinatörün ek belge istekleri |
| İletişim | `yazisma`, `mesaj`, `bildirim`, `koordinator_notu` | Kalıcı mesajlaşma ve ekleri, uygulama içi bildirimler, öğrencinin görmediği özel notlar |
| Kurallar | `kural_ayari`, `uyari`, `uyari_ayari`, `karar` | Sürümlü yönerge değerleri, kural motorunun uyarıları, mezuniyet/sertifika/kayıt silme kararları |
| Denetim | `islem_kaydi` | Kim, ne zaman, neyi, eski ve yeni değeri, IP adresi |

**Veritabanı kuralları** (73 CHECK kısıtı, 83 tetikleyici):
- **Hiçbir kayıt silinmez.** Her tabloda DELETE reddedilir. Yanlış kayıt gerekçeyle iptal edilir veya düzeltilir. İşlem kaydı ve mesajlar değiştirilemez.
- **Onay mantığı:**
  - Öğrencinin girdiği kayıt `ONAY_BEKLIYOR` ile başlar ve yalnız kendi kartına yazılabilir.
  - Onaylanan kayıt kilitlenir. Geçiş yalnız Onay bekliyor → Onaylandı / Reddedildi yönündedir; reddetmek gerekçe ister.
  - Onayı yalnız koordinatör verir. Tetikleyici, onaylayan kullanıcının rolünü de denetler.
- **Tutarlılık:**
  - Muaf sayılan ders ya muafiyet belgesine ya da geçmiş/CSV aktarımına dayanmalıdır.
  - Geçilmiş ders plandan çıkarılamaz.
  - Kısmi benzersizlik indeksleri, aynı dersin iki kez etkin olmasını engeller.

## 4. Temel akışlar

### 4.1 Onay ve kayıtlar
- Öğrencinin işlemleri koordinatörün **Onay Bekleyenler** listesine düşer: ders seçimi, dönem ders kaydı, dönem sonu notu, belge, katalog dışı ders talebi.
- Koordinatör kaydı onaylar ya da gerekçeyle reddeder. Onaylı kayıt sonradan değiştirilmez; gerekçeli **düzeltme** veya **iptal** yeni bir kayıt olarak yazılır.
- Koordinatörün kendi girdiği kayıtlar doğrudan onaylıdır.
- Mevcut öğrencilerin geçmiş dönem dersleri iki yolla girilir: kartta tek tek ("Geçmiş Ders Aktar") veya CSV ile toplu. Bu kayıtlar ilk kurulumda onay kilidine takılmaz, kaynakları (`GECMIS_AKTARIM`, `CSV_AKTARIM`) ayrıca saklanır.

### 4.2 Ders takibi ve protokol
- Öğrencinin ders planı protokol satırlarından oluşur. Seçmeli yuvalar (ör. "5. Yarıyıl Teknik Seçmeli") öğrencinin seçtiği katalog dersiyle doldurulur.
- Dipnottaki özel şartlar sağlanırsa ders muafiyet belgesiyle muaf sayılır.
- Bir ders birden fazla kez alınabilir. **Her deneme ayrı satırdır:** dönem, harf notu, sonuç. Ortalamaya son deneme girer (Sınav Yönetmeliği Md. 14/2).
- **Harf notları** Sınav Yönetmeliği'ne (Md. 13) göredir. DC şartlı geçerdir: dönem ortalaması 2,50 ve üzerindeyse geçer. Sistem dönem ortalamasını hesaplamadığı için DC'nin sonucunu koordinatör transkripte bakarak seçer (not onayında, düzeltmede ve aktarımda).
- **Dönem sonu notu:** öğrenci notu transkriptle birlikte girer. Transkript veritabanı düzeyinde zorunludur. Not, koordinatör onaylayınca denemeye yazılır.
- **Koordinatörün yetkileri:**
  - plana gerekçeyle ders ekleyip çıkarabilir;
  - ders kataloğunu düzenleyebilir;
  - katalog dışı ders taleplerini yanıtlayabilir.
- Kartta gerekli, tamamlanan, kalan, bu dönem alınan ve planlanan AKTS ile ilerleme oranı gösterilir.

### 4.3 Yönerge kuralları (sürümlü ayarlar)
- Sayısal kurallar koda gömülmez, `kural_ayari` tablosundadır. Bu tabloda 20 ayar vardır, örneğin:
  - anadal GANO eşiği 2,72;
  - azami süre;
  - yandal en az 30 AKTS / 6 ders;
  - harf notu katsayıları;
  - dosya boyutu.
- Koordinatör **Yönerge Kuralları** sayfasından yeni değer girer. Değer güncellenmez, **yeni sürüm** eklenir. Her sürüm yönerge maddesini (dayanak), geçerlilik başlangıcını ve gireni saklar.
- Her uyarı, hesaplandığı ayar sürümüyle birlikte saklanır. Değer değişince eski uyarılar yeniden yazılmaz; yeni kontroller yeni değerle yapılır.

### 4.4 Kural motoru, uyarılar ve kararlar
- Kural motoru (`server/src/services/kuralMotoru.js`) şu durumlarda çalışır:
  - koordinatörün her onayından ve düzeltmesinden sonra;
  - "Kuralları Şimdi Kontrol Et" düğmesiyle.
- Denetlenen kurallar:

| Kod | Kural |
| --- | --- |
| Ç1 | Ders planı protokolle karşılaştırılır, eksik satırlar gösterilir |
| Ç2 | Anadal GANO eşiğin (2,72) altına ilk düşüşte uyarı, ikinci düşüşte kayıt silme uyarısı (Yönerge Md. 9/1-e). İsteğe bağlı alt sınır ayarı (şu an 0: yok) |
| Ç3 / Y4 | Mazeretsiz üst üste dönemlerde ders almama |
| Ç4 | Kaydı dondurulan öğrencide ders alma ve süre kontrolleri durur |
| Ç5 | Azami süre (dondurulan dönemler sayılmaz) |
| Ç6 | Mezuniyete uygunluk |
| Ç7 | Ayrılan ÇAP öğrencisinin dersleri yandal şartını karşılıyorsa sertifika uyarısı |
| Y1 | Yandal planı en az belirli AKTS ve ders sayısında |
| Y2 | Anadal GANO yandal eşiğinin altında |
| Y3 | Yandal ortalaması üst üste dönemlerde eşiğin altında |
| Y5 | Sertifikaya uygunluk |
| Y6 | Anadal mezuniyetinden sonra ek süre sınırı |

- **Sistem uyarır, kararı koordinatör verir.** Mezuniyet, sertifika veya kayıt silme kararı uyarıdan açılır, gerekçe ister ve öğrencinin durumunu değiştirir.
- **Form çıktıları:** FORM01 Ders Kayıt Formu ve yandal formları sistem verisiyle doldurulur ve yazdırılır.

### 4.5 Belgeler ve mesajlaşma
- **Belge sürümleri:**
  - Aynı türde yeni belge yüklenince eski sürüm arşivde kalır, silinmez.
  - Her belge onaydan geçer.
- **Ek belge isteği:**
  - Koordinatör öğrenciden ek belge veya bilgi ister.
  - Öğrenci dosyayla ya da yazılı yanıtla karşılık verir.
  - Talep, belge onaylanınca kapanır.
- **Dosya kontrolü** (yükleme sırasında):
  - izinli tür ve boyut (ayardan);
  - dosyanın gerçek türü (uzantıya değil içeriğe bakılır);
  - çalıştırılabilir program, PDF içinde betik, EICAR test virüsü;
  - bozuk ya da yarım dosya.
  - Reddedilen dosya işlem kaydına yazılır.
- **Erişim:**
  - Belgeye yalnız sahibi olan öğrenci, koordinatör ve bölüm başkanı erişir.
  - Dosya her zaman indirme olarak gönderilir, tarayıcıda çalıştırılmaz.
- **Mesajlaşma:**
  - Öğrenci ve koordinatör arasında kalıcı yazışmalar vardır.
  - Mesajlar silinemez ve değiştirilemez. Mesaja dosya eklenebilir.
- **Bildirimler:**
  - Yeni mesaj ve belge isteği uygulama içi bildirim (zil) olarak gelir.
  - Zil dakikada bir yenilenir.
- **Özel notlar:** koordinatörün özel notlarını öğrenci görmez.

### 4.6 İşlem kaydı
- **Kaydedilen bilgiler:** her değişiklik `islem_kaydi` tablosuna yazılır: kim, ne zaman, hangi işlem, hangi kayıt, eski ve yeni değer, IP adresi.
- **Güvenlik olayları da kaydedilir:**
  - başarılı ve başarısız giriş;
  - hesap kilitlenmesi;
  - şifre değişikliği ve sıfırlama;
  - reddedilen dosya.
- **Değiştirilemez:** kayıt veritabanı tetikleyicisiyle korunur.
- **Görünürlük:**
  - Bölüm başkanı ve koordinatör kaydı panelde görür.
  - Koordinatörün özel not metni kayda yazılmaz, çünkü bölüm başkanı kaydı görebilir.

## 5. Güvenlik önlemleri

| Konu | Önlem |
| --- | --- |
| Yetki | Her istekte sunucuda oturum ve rol denetimi. Öğrenci yalnız kendi kartına erişir (başka öğrencinin kimliğiyle istek 403/404). Yetkisiz sayfada "Erişim yok", olmayan sayfada "Sayfa bulunamadı" ekranı. |
| Oturum | JWT yalnız HS256 ile imzalanır, HttpOnly + Secure + SameSite=Strict çerezde tutulur, 2 saat geçerlidir. Hesap her istekte veritabanından okunur: pasif yapılan hesabın ve şifre değişiminden önceki oturumların erişimi hemen kesilir. |
| CSRF | Durum değiştiren her istekte çift gönderimli jeton (çerez + `X-CSRF-Token` başlığı). |
| Şifre | Argon2 özeti. En az 10 karakter, harf ve rakam. Yaygın şifreler ve e-posta adı / öğrenci no reddedilir. Geçici şifreyle ilk girişte şifre değiştirmek zorunludur. |
| Kaba kuvvet | 5 hatalı denemede hesap 15 dakika kilitlenir. Aynı IP'den 15 dakikada en çok 20 giriş denemesi yapılabilir. Olmayan e-posta ile yanlış şifre aynı yanıtı alır. |
| Girdi | Tüm girdiler Zod ile doğrulanır. Fazladan gönderilen alanlar (ör. `durum`, `kullaniciId`) yok sayılır. SQL sorguları Prisma ile parametrelidir. İstek gövdesi 100 KB ile sınırlıdır. |
| Dosya | Bölüm 4.5'teki kontroller. |
| Hata iletileri | Kullanıcıya ayrıntısız Türkçe ileti gösterilir. Teknik ayrıntı yalnız sunucu günlüğüne yazılır. |
| Başlıklar | helmet: CSP, X-Frame-Options, nosniff, HSTS. `X-Powered-By` gizli. HTTP isteği HTTPS'e yönlendirilir. |
| Gizli bilgiler | Bağlantı adresleri ve anahtarlar ortam değişkenlerindedir. `.env` git'e eklenmez. Tüm veriler sentetiktir. |

### Sızma testleri (özet)
- **Kapsam:** testler yalnız kendi yerel ortamımızda, sentetik veriyle yapıldı. Canlı sitede yalnız okuma yapıldı (güvenlik başlıkları ve HTTPS yönlendirmesi).
- **Yöntem:** OWASP Top 10 (2021) başlıklarına göre 22 saldırı senaryosu yazıldı. Her senaryo otomatik bir testtir ve her `npm test` çalıştırmasında yeniden denenir. Örnek senaryolar:
  - başka öğrencinin kartına ve belgesine erişim (IDOR);
  - CSRF ve fazladan alan gönderme (mass assignment);
  - SQL enjeksiyonu ve kayıtlı XSS;
  - uzantısı değiştirilmiş `.exe`, betikli PDF, EICAR;
  - dizin aşma (`../.env`);
  - `alg: none` ve sahte anahtarla imzalı token;
  - kaba kuvvet ve kullanıcı tahmini;
  - şifre değişiminden sonra eski oturum.
- **Bulunan ve kapatılan açıklar:** testler sırasında 7 açık bulundu ve kapatıldı. Örnekler:
  - pasif hesabın açık oturumu token süresi dolana kadar çalışıyordu;
  - geçici şifre süresiz kullanılabiliyordu;
  - şifre kuralı yoktu;
  - bozuk JSON 500 hatası veriyordu;
  - bağımlılıklarda bilinen açıklar vardı (`npm audit fix`).
- **Kabul edilen riskler:**
  - gerçek antivirüs motoru (ClamAV) bağlı değil;
  - e-posta gönderimi ve iki aşamalı doğrulama yok;
  - kaba kuvvet sayacı bellekte tutuluyor (hesap kilidi ise veritabanında, kalıcı).

Tüm senaryolar, sonuçlar ve bulgular: [GUVENLIK-TESTLERI.md](GUVENLIK-TESTLERI.md).

## 6. Testler

`npm test` ayrı bir test veritabanında 11 dosyada 139 testi çalıştırır. Hepsi geçer.

| Dosya | Sınanan |
| --- | --- |
| `veritabani.test.js` | Silme yasağı, onay geçişleri, rol denetimi, CHECK kısıtları (doğrudan SQL ile) |
| `kimlik.test.js` | Giriş, çıkış, kilit, oturum, CSRF |
| `ogrenci.test.js` | Öğrenci ekleme, hesap açma, yetki |
| `plan.test.js` | Ders seçimi, onay/ret, ekleme/çıkarma, muafiyet |
| `ders-takibi.test.js` | Dönem kaydı, not girişi ve transkript, düzeltme ve iptal, AKTS özeti |
| `kurallar.test.js` | Sürümlü ayarlar, geçmiş uyarıların korunması |
| `uyarilar.test.js` | Kural motoru (Ç1–Ç7, Y1–Y6), kararlar |
| `belge.test.js` | Belge sürümü, dosya kontrolü, erişim |
| `iletisim.test.js` | Mesajlaşma, ekler, bildirimler, ek belge isteği, özel notlar |
| `aktarim.test.js` | Geçmiş ders aktarımı, CSV önizleme ve satır hataları |
| `guvenlik.test.js` | Sızma testi senaryoları |

Arayüz, masaüstü (1400 px) ve telefon (390 px) genişliğinde tarayıcıda ekran görüntüsü alınarak elle denetlendi.

## 7. Arayüz

- **Kurumsal renkler:** Selçuk Üniversitesi'nin lacivert-sarı renkleri kullanılır. Tüm metinler Türkçedir.
- **Menü:** role göre değişir (Panel, Ders Kataloğu, Yönerge Kuralları, Veri Aktarımı). Telefonda menü soldan açılan çekmecededir.
- **Telefon görünümü:** tablolar yatay kayar. Özet kutuları iki sütuna dizilir.
- **Boş listeler:** "kayıt yok" yerine ne yapılacağını söyleyen bir açıklama gösterilir.
- **Hatalar:** kullanıcıya anlaşılır Türkçe ileti gösterilir.

## 8. Sınırlar ve sonraki adımlar
- **E-posta bildirimi yok.**
  - Bildirimler uygulama içindedir.
  - Geçici şifreyi koordinatör öğrenciye iletir.
  - Şifresini unutan öğrenciye koordinatör "Şifre Sıfırla" ile yeni geçici şifre verir.
- **Antivirüs:** dosya kontrolü imzaya dayanır. Gerçek ortamda ClamAV gibi bir motor bağlanması önerilir.
- **Protokol verisi:**
  - Örnek veride EEM → BM protokolü yüklüdür.
  - Diğer protokoller aynı tablolara eklenir (`server/prisma/veri/`).
- **Belirsiz noktalar:**
  - Belgeler arasındaki belirsizlikler, kullanılan varsayımlarla birlikte [PROJE-NOTLARI.md §7](PROJE-NOTLARI.md) dosyasında listelenmiştir. Örnek: ÇAP Yönergesi Md. 9/1-e ile YÖK Yönetmeliği arasındaki GANO farkı.
  - Değerler ayarlardan değiştirilebildiği için bir varsayım değişirse kod değişikliği gerekmez.
