import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../lib/prisma.js';
import { islemKaydet } from '../lib/islemKaydi.js';
import { girisGerekli, rolGerekli } from '../middleware/kimlik.js';
import { dogrula, gerekce, gerekceSemasi, hataVarsaGonder, kararSemasi } from '../lib/istek.js';
import { belgeKaydet, dosyaDogrula, tekDosya } from '../lib/belgeKaydi.js';
import { bildir, koordinatorIdleri } from '../lib/bildirim.js';
import { OGRENCI_BELGE_TURLERI } from './belge.js';
import { talepSonucu } from '../lib/belgeTalebi.js';

// Öğrenci–koordinatör iletişimi: kalıcı mesajlaşma (ekli), bildirimler, ek belge/bilgi talepleri
// ve koordinatörün öğrenciye görünmeyen özel notları.
const router = Router();
router.use(girisGerekli);

const uuid = (v) => z.string().uuid().safeParse(v).success;
const metin = (ad, enCok) => z.string({ required_error: `${ad} yazın.` }).trim().min(1, `${ad} yazın.`).max(enCok, `${ad} en çok ${enCok} karakter olabilir.`);

// =====================================================================
// Mesajlaşma. Mesajlar değiştirilemez ve silinmez (veritabanı da engeller).
// =====================================================================

// Kullanıcının görebileceği yazışma: öğrenci yalnız kendisininkini, koordinatör ve bölüm başkanı hepsini
async function yazismaBul(req, id) {
  if (!uuid(id)) return null;
  const yazisma = await prisma.yazisma.findUnique({ where: { id }, include: { ogrenci: { select: { id: true, adSoyad: true, ogrenciNo: true, kullaniciId: true } } } });
  if (!yazisma) return null;
  if (req.kullanici.rol === 'OGRENCI' && yazisma.ogrenci.kullaniciId !== req.kullanici.id) return null;
  return yazisma;
}

// Okunmamış sayılan mesajlar: öğrenci için koordinatörün, koordinatör için öğrencinin gönderdikleri.
// Bölüm başkanı yalnız görür; okuması mesajı "okundu" yapmaz.
const okunmamisKosulu = (req) => (req.kullanici.rol === 'OGRENCI'
  ? { okunmaZamani: null, gonderen: { rol: 'KOORDINATOR' } }
  : req.kullanici.rol === 'KOORDINATOR' ? { okunmaZamani: null, gonderen: { rol: 'OGRENCI' } } : null);

// Yazışma listesi: öğrenci kendi yazışmaları; koordinatör ve bölüm başkanı ?ogrenciId ile bir öğrencinin, yoksa tümü
router.get('/yazismalar', async (req, res) => {
  let where = {};
  if (req.kullanici.rol === 'OGRENCI') where = { ogrenci: { kullaniciId: req.kullanici.id } };
  else if (req.query.ogrenciId) {
    if (!uuid(req.query.ogrenciId)) return res.json({ yazismalar: [] });
    where = { ogrenciId: req.query.ogrenciId };
  }
  const okunmamis = okunmamisKosulu(req);
  const yazismalar = await prisma.yazisma.findMany({
    where,
    select: {
      id: true, konu: true, olusturma: true,
      ogrenci: { select: { id: true, adSoyad: true, ogrenciNo: true } },
      mesajlar: { orderBy: { olusturma: 'desc' }, take: 1, select: { metin: true, olusturma: true, gonderen: { select: { rol: true } } } },
      _count: { select: { mesajlar: okunmamis ? { where: okunmamis } : true } },
    },
  });
  const liste = yazismalar
    .map(({ mesajlar, _count, ...y }) => ({ ...y, sonMesaj: mesajlar[0] ?? null, okunmamis: okunmamis ? _count.mesajlar : 0 }))
    .sort((a, b) => new Date(b.sonMesaj?.olusturma ?? b.olusturma) - new Date(a.sonMesaj?.olusturma ?? a.olusturma));
  res.json({ yazismalar: liste });
});

// Yazışmanın mesajları; açan taraf için karşı tarafın mesajları okundu olarak işaretlenir
router.get('/yazismalar/:id', async (req, res) => {
  const yazisma = await yazismaBul(req, req.params.id);
  if (!yazisma) return res.status(404).json({ hata: 'Yazışma bulunamadı.' });
  const okunmamis = okunmamisKosulu(req);
  if (okunmamis) {
    await prisma.mesaj.updateMany({ where: { yazismaId: yazisma.id, ...okunmamis }, data: { okunmaZamani: new Date() } });
    await prisma.bildirim.updateMany({ where: { aliciId: req.kullanici.id, varlik: 'Yazisma', varlikId: yazisma.id, okunma: null }, data: { okunma: new Date() } });
  }
  const mesajlar = await prisma.mesaj.findMany({
    where: { yazismaId: yazisma.id },
    orderBy: { olusturma: 'asc' },
    select: {
      id: true, metin: true, olusturma: true, okunmaZamani: true,
      gonderen: { select: { id: true, eposta: true, rol: true } },
      ekBelge: { select: { id: true, orijinalAd: true, boyut: true } },
    },
  });
  const { kullaniciId, ...ogrenci } = yazisma.ogrenci;
  res.json({ yazisma: { id: yazisma.id, konu: yazisma.konu, ogrenci }, mesajlar });
});

// Mesajı (ve varsa ekini) kaydeder, karşı tarafa bildirim gönderir
async function mesajYaz(tx, req, yazisma, ogrenci, metinDegeri, kontrol) {
  const ek = kontrol ? await belgeKaydet(tx, req, { ogrenciId: ogrenci.id, tur: 'MESAJ_EKI', kontrol }) : null;
  const mesaj = await tx.mesaj.create({
    data: { yazismaId: yazisma.id, gonderenId: req.kullanici.id, metin: metinDegeri, ekBelgeId: ek?.id ?? null },
  });
  await islemKaydet({
    kullaniciId: req.kullanici.id, eylem: 'MESAJ_GONDERILDI', varlik: 'Mesaj', varlikId: mesaj.id,
    yeniDeger: { yazisma: yazisma.konu, ogrenci: ogrenci.ogrenciNo, ek: ek?.orijinalAd }, ipAdresi: req.ip,
  }, tx);
  const ogrenciden = req.kullanici.rol === 'OGRENCI';
  await bildir(tx, {
    alicilar: ogrenciden ? await koordinatorIdleri(tx) : [ogrenci.kullaniciId],
    tur: 'YENI_MESAJ',
    baslik: ogrenciden ? `${ogrenci.adSoyad}: ${yazisma.konu}` : `Koordinatörden mesaj: ${yazisma.konu}`,
    metin: metinDegeri, varlik: 'Yazisma', varlikId: yazisma.id,
  });
  return mesaj;
}

// Yeni yazışma başlatır (konu + ilk mesaj). Koordinatör öğrenciyi seçer; öğrenci kendisi adına yazar.
router.post('/yazismalar', rolGerekli('OGRENCI', 'KOORDINATOR'), tekDosya, async (req, res, next) => {
  const veri = dogrula(z.object({ konu: metin('Konu', 150), metin: metin('Mesaj', 5000), ogrenciId: z.string().optional() }), req, res);
  if (!veri) return;
  try {
    const ogrenci = req.kullanici.rol === 'OGRENCI'
      ? await prisma.ogrenci.findUnique({ where: { kullaniciId: req.kullanici.id } })
      : uuid(veri.ogrenciId) && await prisma.ogrenci.findUnique({ where: { id: veri.ogrenciId } });
    if (!ogrenci) return res.status(404).json({ hata: 'Öğrenci bulunamadı.' });
    const kontrol = req.file ? await dosyaDogrula(req, res) : null;
    if (req.file && !kontrol) return;
    const yazisma = await prisma.$transaction(async (tx) => {
      const yeni = await tx.yazisma.create({ data: { ogrenciId: ogrenci.id, konu: veri.konu } });
      await mesajYaz(tx, req, yeni, ogrenci, veri.metin, kontrol);
      return yeni;
    });
    res.status(201).json({ yazisma });
  } catch (e) {
    next(e);
  }
});

// Yazışmaya yanıt (isteğe bağlı dosya eki)
router.post('/yazismalar/:id/mesajlar', rolGerekli('OGRENCI', 'KOORDINATOR'), tekDosya, async (req, res, next) => {
  const veri = dogrula(z.object({ metin: metin('Mesaj', 5000) }), req, res);
  if (!veri) return;
  try {
    const yazisma = await yazismaBul(req, req.params.id);
    if (!yazisma) return res.status(404).json({ hata: 'Yazışma bulunamadı.' });
    const kontrol = req.file ? await dosyaDogrula(req, res) : null;
    if (req.file && !kontrol) return;
    const mesaj = await prisma.$transaction((tx) => mesajYaz(tx, req, yazisma, yazisma.ogrenci, veri.metin, kontrol));
    res.status(201).json({ mesaj });
  } catch (e) {
    next(e);
  }
});

// =====================================================================
// Bildirimler (zil simgesi)
// =====================================================================
router.get('/bildirimler', async (req, res) => {
  const [bildirimler, okunmamis] = await Promise.all([
    prisma.bildirim.findMany({
      where: { aliciId: req.kullanici.id }, orderBy: { olusturma: 'desc' }, take: 20,
      select: { id: true, tur: true, baslik: true, metin: true, varlik: true, varlikId: true, okunma: true, olusturma: true },
    }),
    prisma.bildirim.count({ where: { aliciId: req.kullanici.id, okunma: null } }),
  ]);
  res.json({ bildirimler, okunmamis });
});

// Bildirimleri okundu yapar (id verilirse yalnız o bildirimi)
router.post('/bildirimler/okundu', async (req, res) => {
  const id = req.body?.id;
  if (id !== undefined && !uuid(id)) return res.status(400).json({ hata: 'Bildirim bulunamadı.' });
  await prisma.bildirim.updateMany({ where: { aliciId: req.kullanici.id, okunma: null, ...(id ? { id } : {}) }, data: { okunma: new Date() } });
  res.json({ tamam: true });
});

// =====================================================================
// Ek belge veya bilgi talebi: koordinatör ister, öğrenci dosya ve/veya açıklamayla yanıtlar,
// koordinatör kabul eder ya da gerekçeyle geri çevirir (öğrenci yeniden yanıtlar).
// =====================================================================
const TALEP_BELGE_TURLERI = OGRENCI_BELGE_TURLERI.filter((t) => !['CAP_YDP_TRANSKRIPTI', 'ANADAL_TRANSKRIPTI'].includes(t));

router.post('/ogrenciler/:id/belge-talepleri', rolGerekli('KOORDINATOR'), async (req, res, next) => {
  const veri = dogrula(z.object({
    aciklama: metin('İstenen belge veya bilgi', 1000),
    belgeTuru: z.enum(TALEP_BELGE_TURLERI).nullable().optional(),
    sonTarih: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Son tarihi seçin.').nullable().optional(),
  }), req, res);
  if (!veri) return;
  try {
    const ogrenci = uuid(req.params.id) && await prisma.ogrenci.findUnique({ where: { id: req.params.id } });
    if (!ogrenci) return res.status(404).json({ hata: 'Öğrenci bulunamadı.' });
    const talep = await prisma.$transaction(async (tx) => {
      const yeni = await tx.belgeTalebi.create({
        data: {
          ogrenciId: ogrenci.id, isteyenId: req.kullanici.id, aciklama: veri.aciklama, belgeTuru: veri.belgeTuru ?? null,
          sonTarih: veri.sonTarih ? new Date(`${veri.sonTarih}T00:00:00Z`) : null,
        },
      });
      await islemKaydet({
        kullaniciId: req.kullanici.id, eylem: 'BELGE_TALEBI_OLUSTURULDU', varlik: 'BelgeTalebi', varlikId: yeni.id,
        yeniDeger: { ogrenci: ogrenci.ogrenciNo, aciklama: veri.aciklama, belgeTuru: veri.belgeTuru, sonTarih: veri.sonTarih }, ipAdresi: req.ip,
      }, tx);
      await bildir(tx, {
        alicilar: [ogrenci.kullaniciId], tur: 'BELGE_TALEBI', baslik: 'Koordinatör sizden belge/bilgi istiyor',
        metin: veri.aciklama, varlik: 'BelgeTalebi', varlikId: yeni.id,
      });
      return yeni;
    });
    res.status(201).json({ talep });
  } catch (e) {
    next(e);
  }
});

// Öğrencinin yanıtı: açıklama ve/veya dosya. Dosya, talep edilen türde yeni belge (onay bekler) olur.
router.post('/belge-talepleri/:id/yanit', rolGerekli('OGRENCI'), tekDosya, async (req, res, next) => {
  const veri = dogrula(z.object({ yanit: z.string().trim().max(2000).optional() }), req, res);
  if (!veri) return;
  if (!veri.yanit && !req.file) return res.status(400).json({ hata: 'Dosya yükleyin veya açıklama yazın.' });
  try {
    const talep = uuid(req.params.id) && await prisma.belgeTalebi.findUnique({ where: { id: req.params.id }, include: { ogrenci: true } });
    if (!talep || talep.ogrenci.kullaniciId !== req.kullanici.id) return res.status(404).json({ hata: 'Talep bulunamadı.' });
    if (talep.durum !== 'BEKLIYOR') return res.status(409).json({ hata: 'Bu talep yanıt beklemiyor.' });
    const kontrol = req.file ? await dosyaDogrula(req, res) : null;
    if (req.file && !kontrol) return;
    await prisma.$transaction(async (tx) => {
      let belge = null;
      if (kontrol) {
        const onceki = await tx.belge.findFirst({ where: { belgeTalebiId: talep.id }, orderBy: { surumNo: 'desc' } });
        belge = await belgeKaydet(tx, req, { ogrenciId: talep.ogrenciId, tur: talep.belgeTuru ?? 'EK_BELGE', kontrol, belgeTalebiId: talep.id, onceki });
      }
      await tx.belgeTalebi.update({ where: { id: talep.id }, data: { durum: 'YUKLENDI', yanit: veri.yanit || talep.yanit } });
      await islemKaydet({
        kullaniciId: req.kullanici.id, eylem: 'BELGE_TALEBI_YANITLANDI', varlik: 'BelgeTalebi', varlikId: talep.id,
        eskiDeger: { durum: 'BEKLIYOR' }, yeniDeger: { durum: 'YUKLENDI', yanit: veri.yanit, belge: belge?.orijinalAd }, ipAdresi: req.ip,
      }, tx);
      await bildir(tx, {
        alicilar: await koordinatorIdleri(tx), tur: 'BELGE_TALEBI', baslik: `${talep.ogrenci.adSoyad} belge talebini yanıtladı`,
        metin: veri.yanit || belge.orijinalAd, varlik: 'Ogrenci', varlikId: talep.ogrenciId,
      });
    });
    res.json({ tamam: true });
  } catch (e) {
    next(e);
  }
});

router.post('/belge-talepleri/:id/karar', rolGerekli('KOORDINATOR'), async (req, res, next) => {
  const veri = dogrula(kararSemasi, req, res);
  if (!veri) return;
  try {
    const sonuc = await prisma.$transaction(async (tx) => {
      const talep = uuid(req.params.id) && await tx.belgeTalebi.findUnique({ where: { id: req.params.id } });
      if (!talep) return { durum: 404, hata: 'Talep bulunamadı.' };
      if (talep.durum !== 'YUKLENDI') return { durum: 409, hata: 'Talep henüz yanıtlanmadı veya kapandı.' };
      await talepSonucu(tx, req, talep, veri.karar === 'ONAYLA', veri.gerekce);
      return {};
    });
    if (hataVarsaGonder(res, sonuc)) return;
    res.json({ tamam: true });
  } catch (e) {
    next(e);
  }
});

router.post('/belge-talepleri/:id/iptal', rolGerekli('KOORDINATOR'), async (req, res, next) => {
  const veri = dogrula(gerekceSemasi, req, res);
  if (!veri) return;
  try {
    const talep = uuid(req.params.id) && await prisma.belgeTalebi.findUnique({ where: { id: req.params.id } });
    if (!talep) return res.status(404).json({ hata: 'Talep bulunamadı.' });
    if (!['BEKLIYOR', 'YUKLENDI'].includes(talep.durum)) return res.status(409).json({ hata: 'Bu talep zaten kapanmış.' });
    await prisma.$transaction(async (tx) => {
      await tx.belgeTalebi.update({ where: { id: talep.id }, data: { durum: 'IPTAL', kapanis: new Date() } });
      await islemKaydet({
        kullaniciId: req.kullanici.id, eylem: 'BELGE_TALEBI_IPTAL_EDILDI', varlik: 'BelgeTalebi', varlikId: talep.id,
        eskiDeger: { durum: talep.durum }, yeniDeger: { durum: 'IPTAL', gerekce: veri.gerekce }, ipAdresi: req.ip,
      }, tx);
    });
    res.json({ tamam: true });
  } catch (e) {
    next(e);
  }
});

// =====================================================================
// Koordinatörün özel notları: yalnız koordinatör görür (öğrenci ve bölüm başkanı göremez)
// =====================================================================
router.get('/ogrenciler/:id/notlar', rolGerekli('KOORDINATOR'), async (req, res) => {
  if (!uuid(req.params.id)) return res.json({ notlar: [] });
  const notlar = await prisma.koordinatorNotu.findMany({
    where: { ogrenciId: req.params.id }, orderBy: { olusturma: 'desc' },
    select: { id: true, metin: true, iptal: true, iptalGerekcesi: true, olusturma: true, yazan: { select: { eposta: true } } },
  });
  res.json({ notlar });
});

router.post('/ogrenciler/:id/notlar', rolGerekli('KOORDINATOR'), async (req, res, next) => {
  const veri = dogrula(z.object({ metin: metin('Not', 5000) }), req, res);
  if (!veri) return;
  try {
    const ogrenci = uuid(req.params.id) && await prisma.ogrenci.findUnique({ where: { id: req.params.id } });
    if (!ogrenci) return res.status(404).json({ hata: 'Öğrenci bulunamadı.' });
    const not = await prisma.$transaction(async (tx) => {
      const yeni = await tx.koordinatorNotu.create({ data: { ogrenciId: ogrenci.id, yazanId: req.kullanici.id, metin: veri.metin } });
      // Notun metni işlem kaydına yazılmaz (bölüm başkanı işlem kaydını görür)
      await islemKaydet({ kullaniciId: req.kullanici.id, eylem: 'KOORDINATOR_NOTU_EKLENDI', varlik: 'KoordinatorNotu', varlikId: yeni.id, yeniDeger: { ogrenci: ogrenci.ogrenciNo }, ipAdresi: req.ip }, tx);
      return yeni;
    });
    res.status(201).json({ not });
  } catch (e) {
    next(e);
  }
});

router.post('/koordinator-notlari/:id/iptal', rolGerekli('KOORDINATOR'), async (req, res, next) => {
  const veri = dogrula(z.object({ gerekce }), req, res);
  if (!veri) return;
  try {
    const not = uuid(req.params.id) && await prisma.koordinatorNotu.findUnique({ where: { id: req.params.id } });
    if (!not) return res.status(404).json({ hata: 'Not bulunamadı.' });
    if (not.iptal) return res.status(409).json({ hata: 'Bu not zaten iptal edilmiş.' });
    await prisma.$transaction(async (tx) => {
      await tx.koordinatorNotu.update({ where: { id: not.id }, data: { iptal: true, iptalGerekcesi: veri.gerekce, iptalTarihi: new Date() } });
      await islemKaydet({ kullaniciId: req.kullanici.id, eylem: 'KOORDINATOR_NOTU_IPTAL_EDILDI', varlik: 'KoordinatorNotu', varlikId: not.id, yeniDeger: { iptal: true }, ipAdresi: req.ip }, tx);
    });
    res.json({ tamam: true });
  } catch (e) {
    next(e);
  }
});

export default router;
