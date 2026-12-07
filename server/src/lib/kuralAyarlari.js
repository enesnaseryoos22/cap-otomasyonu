import { prisma } from './prisma.js';

// Yönerge sayıları koda gömülmez; kural_ayari tablosundan okunur.
// Bir anahtarın verilen tarihte geçerli olan sürümü: geçerlilik başlangıcı o tarihten önceki en yeni satır.
// Dönüş: { id, anahtar, deger, dayanak, gecerlilikBaslangic, ... } (uyarılar hangi sürümle hesaplandığını saklar).
export async function ayarSurumu(anahtar, tarih = new Date(), db = prisma) {
  const ayar = await db.kuralAyari.findFirst({
    where: { anahtar, gecerlilikBaslangic: { lte: tarih } },
    orderBy: { gecerlilikBaslangic: 'desc' },
  });
  if (!ayar) throw new Error(`Kural ayarı tanımlı değil: ${anahtar}`);
  return ayar;
}

export async function ayar(anahtar, tarih = new Date(), db = prisma) {
  return (await ayarSurumu(anahtar, tarih, db)).deger;
}

// Harf notunun geçerli olup olmadığı ve sonucu (GECTI / KALDI) ayarlardan belirlenir.
export async function notSonucu(harfNotu, db = prisma) {
  const [katsayilar, basarisiz] = await Promise.all([
    ayar('not.harf_katsayilari', new Date(), db),
    ayar('not.basarisiz_harfler', new Date(), db),
  ]);
  if (!(harfNotu in katsayilar)) return null;
  return basarisiz.includes(harfNotu) ? 'KALDI' : 'GECTI';
}

// Dosya yükleme kuralları (boyut ve tür), ayarlardan
export async function dosyaKurallari(db = prisma) {
  const [maxMb, izinliTurler] = await Promise.all([ayar('dosya.max_mb', new Date(), db), ayar('dosya.izinli_turler', new Date(), db)]);
  return { maxMb, izinliTurler };
}
