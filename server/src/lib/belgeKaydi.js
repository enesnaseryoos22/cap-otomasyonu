import crypto from 'node:crypto';
import multer from 'multer';
import { islemKaydet } from './islemKaydi.js';
import { dosyaKontrolEt, DosyaHatasi, TEKNIK_UST_SINIR_MB } from './dosyaKontrolu.js';
import { dosyaKurallari } from './kuralAyarlari.js';

// Dosya yüklemenin ortak adımları: belge yükleme, mesaj eki ve belge talebi yanıtı aynı yoldan geçer.
// Dosya belleğe alınır (diske yazılmaz), kontrol edilir, sonra veritabanına yazılır.
// Asıl boyut sınırı ayardadır (dosya.max_mb); buradaki yalnız teknik üst sınırdır.
const yukleyici = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: TEKNIK_UST_SINIR_MB * 1024 * 1024, files: 1, fields: 10, fieldSize: 20_000 },
  defParamCharset: 'utf8', // Türkçe dosya adları
});

// Ara katman: "dosya" alanındaki tek dosyayı okur (dosya isteğe bağlıdır) ve boyut sınırını uygular
export function tekDosya(req, res, next) {
  yukleyici.single('dosya')(req, res, async (err) => {
    try {
      req.dosyaKurallari = await dosyaKurallari();
    } catch (e) {
      return next(e);
    }
    const sinir = `Dosya en çok ${req.dosyaKurallari.maxMb} MB olabilir.`;
    if (err?.code === 'LIMIT_FILE_SIZE') return res.status(413).json({ hata: sinir });
    if (err) return res.status(400).json({ hata: 'Dosya okunamadı.' });
    if (req.file && req.file.size > req.dosyaKurallari.maxMb * 1024 * 1024) return res.status(413).json({ hata: sinir });
    next();
  });
}

// Dosyanın güvenlik kontrolü. Geçersizse 400 gönderir, denemeyi işlem kaydına yazar ve null döner.
export async function dosyaDogrula(req, res) {
  try {
    return dosyaKontrolEt(req.file, req.dosyaKurallari);
  } catch (e) {
    if (!(e instanceof DosyaHatasi)) throw e;
    await islemKaydet({
      kullaniciId: req.kullanici.id, eylem: 'BELGE_REDDEDILDI_GUVENLIK', varlik: 'Belge',
      yeniDeger: { dosya: req.file?.originalname, neden: e.message }, ipAdresi: req.ip,
    });
    res.status(400).json({ hata: e.message });
    return null;
  }
}

// Kontrol edilmiş dosyayı belge olarak kaydeder.
// Öğrencinin yüklediği belge onay bekler; koordinatörün yüklediği belge onaylı başlar.
// onceki: aynı belgenin önceki sürümü (yeni sürüm zinciri), yoksa null.
export async function belgeKaydet(tx, req, { ogrenciId, tur, kontrol, donemId = null, belgeTalebiId = null, onceki = null }) {
  const koordinator = req.kullanici.rol === 'KOORDINATOR';
  const belge = await tx.belge.create({
    data: {
      ogrenciId, tur, donemId, belgeTalebiId, orijinalAd: kontrol.guvenliAd,
      depoAdi: crypto.randomUUID(), mimeTuru: kontrol.mime, boyut: req.file.size,
      sha256: crypto.createHash('sha256').update(req.file.buffer).digest('hex'),
      surumNo: onceki ? onceki.surumNo + 1 : 1, oncekiSurumId: onceki?.id ?? null,
      kaynak: koordinator ? 'KOORDINATOR' : 'OGRENCI', yukleyenId: req.kullanici.id,
      ...(koordinator ? { onayDurumu: 'ONAYLANDI', onaylayanId: req.kullanici.id, onayTarihi: new Date() } : {}),
      icerik: { create: { icerik: req.file.buffer } },
    },
    select: { id: true, tur: true, orijinalAd: true, surumNo: true, onayDurumu: true, sha256: true, boyut: true },
  });
  await islemKaydet({
    kullaniciId: req.kullanici.id, eylem: 'BELGE_YUKLENDI', varlik: 'Belge', varlikId: belge.id,
    yeniDeger: { tur, dosya: belge.orijinalAd, surum: belge.surumNo, donemId, belgeTalebiId, sha256: belge.sha256 },
    ipAdresi: req.ip,
  }, tx);
  return belge;
}
