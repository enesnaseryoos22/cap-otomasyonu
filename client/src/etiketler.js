// Veritabanındaki sabit değerlerin arayüzdeki Türkçe karşılıkları
export const ROL = { KOORDINATOR: 'Koordinatör', OGRENCI: 'Öğrenci', BOLUM_BASKANI: 'Bölüm Başkanı' };
export const PROGRAM = { CAP: 'Çift Anadal', YDP: 'Yandal' };
export const DONEM = { GUZ: 'Güz', BAHAR: 'Bahar', YAZ: 'Yaz' };
export const OGRENCI_DURUMU = {
  AKTIF: 'Aktif', DONDURULMUS: 'Dondurulmuş', MEZUN: 'Mezun',
  SERTIFIKA_ALDI: 'Sertifika aldı', AYRILDI: 'Ayrıldı', KAYDI_SILINDI: 'Kaydı silindi',
};

export const DERS_TURU = { ZORUNLU: 'Zorunlu', TEKNIK_SECMELI: 'Teknik seçmeli', SOSYAL_SECMELI: 'Sosyal seçmeli' };
export const DERS_DURUMU = {
  PLANLANDI: 'Planlandı', ALINDI: 'Alındı', GECTI: 'Geçti', KALDI: 'Kaldı', MUAF: 'Muaf', CIKARILDI: 'Çıkarıldı',
};
// Onay durumu: etiket ve MUI renk adı
export const ONAY_DURUMU = {
  ONAY_BEKLIYOR: { etiket: 'Onay bekliyor', renk: 'warning' },
  ONAYLANDI: { etiket: 'Onaylandı', renk: 'success' },
  REDDEDILDI: { etiket: 'Reddedildi', renk: 'error' },
  IPTAL: { etiket: 'İptal', renk: 'default' },
};

export const BELGE_TURU = {
  KABUL_VE_DERS_PROTOKOLU: 'Kabul ve ders protokolü (imzalı)',
  DERS_KAYIT_FORMU: 'Ders kayıt formu',
  CAP_YDP_TRANSKRIPTI: 'ÇAP/YDP transkripti',
  ANADAL_TRANSKRIPTI: 'Anadal transkripti',
  MUAFIYET_FORMU: 'Muafiyet formu',
  YONETIM_KURULU_YAZISI: 'Yönetim kurulu yazısı',
  RESMI_YAZI: 'Resmi yazı',
  EK_BELGE: 'Ek belge',
  MESAJ_EKI: 'Mesaj eki',
};
// Öğrencinin yükleyebileceği türler (sunucudaki liste ile aynı)
export const OGRENCI_BELGE_TURLERI = [
  'KABUL_VE_DERS_PROTOKOLU', 'DERS_KAYIT_FORMU', 'CAP_YDP_TRANSKRIPTI', 'ANADAL_TRANSKRIPTI', 'MUAFIYET_FORMU', 'EK_BELGE',
];
// Koordinatörün öğrenci kartına yüklediği türler (onaylı başlar)
export const KOORDINATOR_BELGE_TURLERI = ['YONETIM_KURULU_YAZISI', 'RESMI_YAZI', 'EK_BELGE'];
// Ek belge talebinde istenebilecek türler (döneme bağlı olmayan öğrenci belgeleri)
export const TALEP_BELGE_TURLERI = ['KABUL_VE_DERS_PROTOKOLU', 'DERS_KAYIT_FORMU', 'MUAFIYET_FORMU', 'EK_BELGE'];
// Döneme bağlı belgeler (dönem seçilir)
export const DONEMLI_BELGELER = ['CAP_YDP_TRANSKRIPTI', 'ANADAL_TRANSKRIPTI'];

// Kaydın nereden geldiği
export const KAYNAK = {
  OGRENCI: 'Öğrenci', KOORDINATOR: 'Koordinatör', GECMIS_AKTARIM: 'Geçmiş aktarım', CSV_AKTARIM: 'CSV aktarımı',
};

export const BELGE_TALEBI_DURUMU = {
  BEKLIYOR: { etiket: 'Öğrenci yanıtı bekleniyor', renk: 'warning' },
  YUKLENDI: { etiket: 'Yanıtlandı, inceleniyor', renk: 'info' },
  ONAYLANDI: { etiket: 'Tamamlandı', renk: 'success' },
  REDDEDILDI: { etiket: 'Reddedildi', renk: 'error' },
  IPTAL: { etiket: 'İptal', renk: 'default' },
};

export const TALEP_DURUMU = {
  BEKLIYOR: { etiket: 'Bekliyor', renk: 'warning' },
  KABUL_EDILDI: { etiket: 'Kabul edildi', renk: 'success' },
  REDDEDILDI: { etiket: 'Reddedildi', renk: 'error' },
  IPTAL: { etiket: 'İptal', renk: 'default' },
};

export const DERS_TURU_SECENEKLERI = Object.entries(DERS_TURU).map(([deger, etiket]) => ({ deger, etiket }));

export const boyutYaz = (bayt) => (bayt < 1024 * 1024 ? `${Math.ceil(bayt / 1024)} KB` : `${(bayt / 1024 / 1024).toFixed(1)} MB`);

export const donemAdi = (d) => (d ? `${d.akademikYil} ${DONEM[d.tur]}` : '');
export const donemSecenekleri = (donemler) => donemler.map((d) => ({ deger: d.id, etiket: donemAdi(d) }));
export const tarihYaz = (t) => (t ? new Date(t).toLocaleDateString('tr-TR') : '');

// Kural ayarı değerini okunur metne çevirir (yeni sürüm penceresinde de aynı biçimde girilir)
export function ayarDegeriYaz(deger) {
  const sayi = (n) => n.toLocaleString('tr-TR');
  if (typeof deger === 'number') return sayi(deger);
  if (Array.isArray(deger)) return deger.join(', ');
  // Harf katsayıları: veritabanı anahtar sırasını korumaz, büyükten küçüğe sıralanır
  if (deger && typeof deger === 'object') {
    return Object.entries(deger).sort((a, b) => b[1] - a[1] || b[0].length - a[0].length || a[0].localeCompare(b[0])).map(([k, v]) => `${k}=${sayi(v)}`).join('; ');
  }
  return String(deger ?? '');
}

export const GANO_KAYNAGI = { TRANSKRIPT: 'Transkript', OGRENCI_ISLERI: 'Öğrenci İşleri', DIGER: 'Diğer' };
export const IZIN_TURU = { KAYIT_DONDURMA: 'Kayıt dondurma', MAZERET: 'Mazeret' };
export const KARAR_TURU = { MEZUNIYET: 'Mezuniyet', SERTIFIKA: 'Yandal sertifikası', KAYIT_SILME: 'Kayıt silme' };
export const secenekler = (sozluk) => Object.entries(sozluk).map(([deger, etiket]) => ({ deger, etiket }));

// Uyarının önemi: etiket, renk ve önerilen karar (sistem uyarır, kararı koordinatör verir)
export const UYARI_SEVIYESI = {
  BILGI: { etiket: 'Bilgi', renk: 'info' },
  UYARI: { etiket: 'Uyarı', renk: 'warning' },
  KAYIT_SILME: { etiket: 'Kayıt silme', renk: 'error', karar: 'KAYIT_SILME' },
  MEZUNIYET: { etiket: 'Mezuniyete uygun', renk: 'success', karar: 'MEZUNIYET' },
  SERTIFIKA: { etiket: 'Sertifikaya uygun', renk: 'success', karar: 'SERTIFIKA' },
};

// Kural kodlarının kısa adı (TASLAK §6)
export const KURAL_ADI = {
  Ç1: 'Protokol karşılaştırması', Ç2: 'Anadal GANO', Ç3: 'Ders almama', Ç5: 'Azami süre', Ç6: 'Mezuniyet', Ç7: 'Ayrılan öğrenci',
  Y1: 'Yandal ders planı', Y2: 'Anadal GANO', Y3: 'Yandal ortalaması', Y4: 'Ders almama', Y5: 'Sertifika', Y6: 'Ek süre',
};

// Şartlı harf notunda (ör. DC) transkriptteki sonuç. Alan yalnız böyle bir harf seçilince görünür (IslemDialog: goster).
export const sartliSonucAlani = (sartliHarfler = []) => ({
  ad: 'sartliSonuc', etiket: 'Transkriptteki sonuç', tur: 'secim',
  yardim: 'Bu harf şartlı geçer notudur; sonucu transkriptten seçin.',
  secenekler: [{ deger: 'GECTI', etiket: 'Geçti' }, { deger: 'KALDI', etiket: 'Kaldı' }],
  goster: (d) => sartliHarfler.includes(d.harfNotu),
});
