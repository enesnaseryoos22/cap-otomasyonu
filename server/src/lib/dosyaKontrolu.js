// Yüklenen dosyanın güvenlik kontrolü. Tarayıcının bildirdiği tür ve dosya uzantısına güvenilmez;
// tür, dosyanın ilk baytlarından (magic number) belirlenir. Sırasıyla: boyut, zararlı içerik imzası,
// tür, uzantı, dosyanın bütünlüğü (bozuk/yarım dosya) ve PDF içinde betik.

// Boyut sınırı ve izinli türler kural ayarlarındadır (dosya.max_mb, dosya.izinli_turler).
// Bu sabit yalnız teknik üst sınırdır: ayar bundan büyük girilemez, bellek korunur.
export const TEKNIK_UST_SINIR_MB = 20;

export const IMZALAR = [
  { mime: 'application/pdf', uzantilar: ['pdf'], imza: [0x25, 0x50, 0x44, 0x46, 0x2d] }, // %PDF-
  { mime: 'image/png', uzantilar: ['png'], imza: [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a] },
  { mime: 'image/jpeg', uzantilar: ['jpg', 'jpeg'], imza: [0xff, 0xd8, 0xff] },
];

// PDF içinde çalıştırılabilir içerik işaretleri (betik, dosya açma, gömülü dosya).
// İmzalı başvuru formlarında bulunmaz; bulunursa dosya reddedilir.
const TEHLIKELI_PDF = [/\/JavaScript\b/, /\/JS\b/, /\/Launch\b/, /\/EmbeddedFile\b/, /\/RichMedia\b/, /\/XFA\b/];

// Zararlı içerik imzaları. Bilinen tehditler için dosya içeriği taranır:
// - EICAR: antivirüs programlarının ortak test dosyası (zararsızdır, tarama çalışıyor mu diye kullanılır)
// - Windows çalıştırılabilir dosyasının (.exe) içine gömülü hali
const ZARARLI_IMZALAR = [
  { ad: 'EICAR test virüsü', desen: 'EICAR-STANDARD-ANTIVIRUS-TEST-FILE' },
  { ad: 'çalıştırılabilir program', desen: 'This program cannot be run in DOS mode' },
];

// Dosyanın sonu: yarım kalmış (bozuk) dosyalarda bu işaret bulunmaz
const SON_ISARETI = {
  'application/pdf': (b) => b.subarray(-1024).includes('%%EOF'),
  'image/png': (b) => b.subarray(-32).includes('IEND'),
  'image/jpeg': (b) => b.subarray(-1024).includes(Buffer.from([0xff, 0xd9])),
};

export class DosyaHatasi extends Error {}

export const turAdlari = (mimeler) => IMZALAR.filter((t) => mimeler.includes(t.mime)).map((t) => t.uzantilar[0].toUpperCase()).join(', ');

// Geçerliyse { mime, guvenliAd } döner, değilse DosyaHatasi fırlatır.
// kurallar: { maxMb, izinliTurler } (kural ayarlarından)
export function dosyaKontrolEt(dosya, { maxMb, izinliTurler }) {
  if (!dosya?.buffer?.length) throw new DosyaHatasi('Dosya seçin.');
  if (dosya.size > maxMb * 1024 * 1024) throw new DosyaHatasi(`Dosya en çok ${maxMb} MB olabilir.`);

  const zararli = ZARARLI_IMZALAR.find((z) => dosya.buffer.includes(z.desen));
  if (zararli) throw new DosyaHatasi(`Dosyada zararlı içerik bulundu (${zararli.ad}); dosya kabul edilmedi.`);

  const tur = IMZALAR.find((t) => t.imza.every((bayt, i) => dosya.buffer[i] === bayt));
  if (!tur || !izinliTurler.includes(tur.mime)) {
    throw new DosyaHatasi(`Yalnız şu türde dosya yüklenebilir: ${turAdlari(izinliTurler)}.`);
  }

  const uzanti = dosya.originalname.split('.').pop().toLowerCase();
  if (!tur.uzantilar.includes(uzanti)) {
    throw new DosyaHatasi('Dosya uzantısı içeriğiyle uyuşmuyor.');
  }

  if (!SON_ISARETI[tur.mime](dosya.buffer)) {
    throw new DosyaHatasi('Dosya bozuk veya eksik yüklenmiş; dosyayı yeniden kaydedip tekrar yükleyin.');
  }

  if (tur.mime === 'application/pdf') {
    const metin = dosya.buffer.toString('latin1');
    if (TEHLIKELI_PDF.some((d) => d.test(metin))) {
      throw new DosyaHatasi('PDF dosyasında betik veya gömülü içerik var; güvenlik nedeniyle kabul edilmedi.');
    }
  }

  return { mime: tur.mime, guvenliAd: guvenliAd(dosya.originalname) };
}

// Görünen ad: klasör yolu ve denetim karakterleri atılır, uzunluk sınırlanır.
function guvenliAd(ad) {
  const temiz = ad.split(/[\\/]/).pop().replace(/[\x00-\x1f"<>|:*?]/g, '_').trim();
  return (temiz || 'belge').slice(-120);
}
