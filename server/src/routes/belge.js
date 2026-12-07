import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../lib/prisma.js';
import { islemKaydet } from '../lib/islemKaydi.js';
import { girisGerekli, rolGerekli } from '../middleware/kimlik.js';
import { IMZALAR, turAdlari } from '../lib/dosyaKontrolu.js';
import { dosyaKurallari } from '../lib/kuralAyarlari.js';
import { belgeKaydet, dosyaDogrula, tekDosya } from '../lib/belgeKaydi.js';
import { talepSonucu } from '../lib/belgeTalebi.js';

const router = Router();
router.use(girisGerekli);

// Öğrencinin yükleyebileceği belge türleri
export const OGRENCI_BELGE_TURLERI = [
  'KABUL_VE_DERS_PROTOKOLU', 'DERS_KAYIT_FORMU', 'CAP_YDP_TRANSKRIPTI', 'ANADAL_TRANSKRIPTI', 'MUAFIYET_FORMU', 'EK_BELGE',
];
// Döneme bağlı belgeler: hangi dönemin transkripti olduğu zorunludur
const DONEMLI_TURLER = ['CAP_YDP_TRANSKRIPTI', 'ANADAL_TRANSKRIPTI'];
// Koordinatörün öğrenci kartına yüklediği belgeler (onaylı başlar)
const KOORDINATOR_BELGE_TURLERI = ['YONETIM_KURULU_YAZISI', 'RESMI_YAZI', 'EK_BELGE'];

// Arayüzde gösterilen dosya kuralları (yükleme penceresindeki açıklama)
router.get('/dosya-kurallari', async (req, res) => {
  const { maxMb, izinliTurler } = await dosyaKurallari();
  res.json({ maxMb, turler: turAdlari(izinliTurler), uzantilar: IMZALAR.filter((t) => izinliTurler.includes(t.mime)).flatMap((t) => t.uzantilar) });
});

// Öğrenci belge yükler; belge koordinatör onaylayana kadar "onay bekliyor" kalır.
// Aynı türde yeni yükleme yeni sürümdür; eski sürüm silinmez.
router.post('/belgeler', rolGerekli('OGRENCI'), tekDosya, async (req, res, next) => {
  const tur = z.enum(OGRENCI_BELGE_TURLERI).safeParse(req.body?.tur);
  if (!tur.success) return res.status(400).json({ hata: 'Belge türü seçin.' });
  let donemId = null;
  if (DONEMLI_TURLER.includes(tur.data)) {
    const donem = z.string().uuid().safeParse(req.body?.donemId);
    if (!donem.success || !(await prisma.donem.findUnique({ where: { id: donem.data } }))) {
      return res.status(400).json({ hata: 'Transkriptin ait olduğu dönemi seçin.' });
    }
    donemId = donem.data;
  }

  try {
    const kontrol = await dosyaDogrula(req, res);
    if (!kontrol) return;
    const ogrenci = await prisma.ogrenci.findUnique({ where: { kullaniciId: req.kullanici.id } });
    const sonuc = await prisma.$transaction(async (tx) => {
      // Sürüm zinciri tür başına (transkriptte tür ve dönem başına) tutulur
      const onceki = await tx.belge.findFirst({
        where: { ogrenciId: ogrenci.id, tur: tur.data, donemId },
        orderBy: { surumNo: 'desc' },
      });
      if (onceki?.onayDurumu === 'ONAY_BEKLIYOR') return { hata: 'Bu türde onay bekleyen bir belgeniz var.' };
      return { belge: await belgeKaydet(tx, req, { ogrenciId: ogrenci.id, tur: tur.data, donemId, kontrol, onceki }) };
    });
    if (sonuc.hata) return res.status(409).json({ hata: sonuc.hata });
    res.status(201).json({ belge: sonuc.belge });
  } catch (e) {
    next(e);
  }
});

// Koordinatör öğrenci kartına belge yükler (ör. yönetim kurulu yazısı). Belge onaylı başlar.
router.post('/ogrenciler/:id/belgeler', rolGerekli('KOORDINATOR'), tekDosya, async (req, res, next) => {
  const tur = z.enum(KOORDINATOR_BELGE_TURLERI).safeParse(req.body?.tur);
  if (!tur.success) return res.status(400).json({ hata: 'Belge türü seçin.' });
  try {
    const ogrenci = z.string().uuid().safeParse(req.params.id).success && await prisma.ogrenci.findUnique({ where: { id: req.params.id } });
    if (!ogrenci) return res.status(404).json({ hata: 'Öğrenci bulunamadı.' });
    const kontrol = await dosyaDogrula(req, res);
    if (!kontrol) return;
    const belge = await prisma.$transaction((tx) => belgeKaydet(tx, req, { ogrenciId: ogrenci.id, tur: tur.data, kontrol }));
    res.status(201).json({ belge });
  } catch (e) {
    next(e);
  }
});

// Dosyayı indirme: öğrenci yalnız kendi belgesini, koordinatör ve bölüm başkanı tüm belgeleri.
// Dosya her zaman indirme olarak gönderilir (tarayıcıda sayfa olarak çalıştırılmaz).
router.get('/belgeler/:id/dosya', async (req, res) => {
  if (!z.string().uuid().safeParse(req.params.id).success) return res.status(404).json({ hata: 'Belge bulunamadı.' });
  const belge = await prisma.belge.findUnique({
    where: { id: req.params.id },
    include: { ogrenci: { select: { kullaniciId: true } }, icerik: true },
  });
  if (!belge?.icerik) return res.status(404).json({ hata: 'Belge bulunamadı.' });
  if (req.kullanici.rol === 'OGRENCI' && belge.ogrenci.kullaniciId !== req.kullanici.id) {
    return res.status(403).json({ hata: 'Bu işlem için yetkiniz yok.' });
  }
  res.set('Content-Type', belge.mimeTuru);
  res.set('Content-Security-Policy', "default-src 'none'; sandbox");
  res.attachment(belge.orijinalAd);
  res.send(Buffer.from(belge.icerik.icerik));
});

// Koordinatörün onay kuyruğundaki belgeler (bölüm başkanı da görür)
router.get('/onay-bekleyen-belgeler', rolGerekli('KOORDINATOR', 'BOLUM_BASKANI'), async (req, res) => {
  const belgeler = await prisma.belge.findMany({
    where: { onayDurumu: 'ONAY_BEKLIYOR', tur: { not: 'MESAJ_EKI' } }, // mesaj ekleri onaya düşmez
    orderBy: { olusturma: 'asc' },
    select: {
      id: true, tur: true, orijinalAd: true, boyut: true, surumNo: true, olusturma: true,
      ogrenci: { select: { id: true, ogrenciNo: true, adSoyad: true } },
    },
  });
  res.json({ belgeler });
});

const kararSemasi = z.discriminatedUnion('karar', [
  z.object({ karar: z.literal('ONAYLA') }),
  z.object({ karar: z.literal('REDDET'), gerekce: z.string().trim().min(3, 'Ret gerekçesi yazın.').max(500) }),
]);

// Koordinatör belgeyi onaylar veya gerekçeyle reddeder. Reddedilen belgenin yerine öğrenci yeni sürüm yükler.
router.post('/belgeler/:id/karar', rolGerekli('KOORDINATOR'), async (req, res, next) => {
  const sonuc = kararSemasi.safeParse(req.body);
  if (!sonuc.success) return res.status(400).json({ hata: sonuc.error.issues[0].message });
  const onay = sonuc.data.karar === 'ONAYLA';

  try {
    const s = await prisma.$transaction(async (tx) => {
      const eski = await tx.belge.findUnique({ where: { id: req.params.id } });
      if (!eski) return { durum: 404, hata: 'Belge bulunamadı.' };
      if (eski.onayDurumu !== 'ONAY_BEKLIYOR') return { durum: 409, hata: 'Bu belge zaten sonuçlandırılmış.' };
      // Ek belge talebine yanıt olarak yüklenen belge: talep de birlikte sonuçlanır
      const talep = eski.belgeTalebiId && await tx.belgeTalebi.findUnique({ where: { id: eski.belgeTalebiId } });
      if (talep?.durum === 'YUKLENDI') {
        await talepSonucu(tx, req, talep, onay, sonuc.data.gerekce);
        return { durum: 200, belge: await tx.belge.findUnique({ where: { id: eski.id }, select: { id: true, onayDurumu: true, redGerekcesi: true } }) };
      }
      const yeni = await tx.belge.update({
        where: { id: eski.id },
        data: onay
          ? { onayDurumu: 'ONAYLANDI', onaylayanId: req.kullanici.id, onayTarihi: new Date() }
          : { onayDurumu: 'REDDEDILDI', onaylayanId: req.kullanici.id, redGerekcesi: sonuc.data.gerekce },
        select: { id: true, onayDurumu: true, redGerekcesi: true },
      });
      await islemKaydet({
        kullaniciId: req.kullanici.id, eylem: onay ? 'BELGE_ONAYLANDI' : 'BELGE_REDDEDILDI',
        varlik: 'Belge', varlikId: eski.id,
        eskiDeger: { dosya: eski.orijinalAd, onayDurumu: eski.onayDurumu },
        yeniDeger: { dosya: eski.orijinalAd, onayDurumu: yeni.onayDurumu, redGerekcesi: yeni.redGerekcesi },
        ipAdresi: req.ip,
      }, tx);
      return { durum: 200, belge: yeni };
    });
    if (s.hata) return res.status(s.durum).json({ hata: s.hata });
    res.json({ belge: s.belge });
  } catch (e) {
    next(e);
  }
});

export default router;
