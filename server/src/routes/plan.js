import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../lib/prisma.js';
import { islemKaydet } from '../lib/islemKaydi.js';
import { dogrula, gerekce, gerekceSemasi, hataVarsaGonder, kararSemasi, kimlik } from '../lib/istek.js';
import { girisGerekli, rolGerekli } from '../middleware/kimlik.js';
import { kurallariCalistir } from '../services/kuralMotoru.js';
import { ayar } from '../lib/kuralAyarlari.js';
import { kartGetir, protokolBul } from '../services/kartServisi.js';

const router = Router();
router.use(girisGerekli);

const ETKIN = { onayDurumu: { in: ['ONAY_BEKLIYOR', 'ONAYLANDI'] }, durum: { not: 'CIKARILDI' } };

// Dersin protokolde karşıladığı satır: ders protokolde adıyla geçiyorsa o satır; seçmeli dersse
// aynı türdeki boş seçmeli yuvası (önce dersin yarıyılındaki). Koordinatör sonradan değiştirebilir.
export async function protokolSatiriSec(tx, ogrenci, ders) {
  const protokol = await protokolBul(ogrenci, tx);
  if (!protokol) return null;
  const satir = protokol.satirlar.find((s) => s.dersId === ders.id);
  if (satir) return satir.id;
  const dolu = new Set((await tx.planDersi.findMany({
    where: { ogrenciId: ogrenci.id, protokolSatiriId: { not: null }, ...ETKIN },
    select: { protokolSatiriId: true },
  })).map((p) => p.protokolSatiriId));
  const bosYuvalar = protokol.satirlar.filter((s) => s.yuvaAdi && s.yuvaDersTuru === ders.tur && !dolu.has(s.id));
  return (bosYuvalar.find((s) => s.yariyil === ders.yariyil) ?? bosYuvalar[0])?.id ?? null;
}

// Öğrenci yalnız kendi kartını görür: kimlik oturumdan alınır.
router.get('/kartim', rolGerekli('OGRENCI'), async (req, res) => {
  const ogrenci = await prisma.ogrenci.findUnique({ where: { kullaniciId: req.kullanici.id }, select: { id: true } });
  res.json({ kart: await kartGetir(ogrenci.id) });
});

router.get('/ogrenciler/:id/kart', rolGerekli('KOORDINATOR', 'BOLUM_BASKANI'), async (req, res) => {
  const kart = kimlik('Öğrenci').safeParse(req.params.id).success ? await kartGetir(req.params.id) : null;
  if (!kart) return res.status(404).json({ hata: 'Öğrenci bulunamadı.' });
  res.json({ kart });
});

// Öğrenci katalogdan ders seçer; kayıt koordinatör onayına kadar "onay bekliyor" kalır.
// Katalog dışı ders girilemez (dersId katalogda ve aktif olmalı).
router.post('/plan', rolGerekli('OGRENCI'), async (req, res, next) => {
  const veri = dogrula(z.object({ dersId: kimlik('Ders') }), req, res);
  if (!veri) return;

  const ogrenci = await prisma.ogrenci.findUnique({ where: { kullaniciId: req.kullanici.id } });
  const ders = await prisma.ders.findFirst({ where: { id: veri.dersId, aktif: true } });
  if (!ders) return res.status(400).json({ hata: 'Ders katalogda bulunamadı.' });

  try {
    const plan = await prisma.$transaction(async (tx) => {
      const yeni = await tx.planDersi.create({
        data: {
          ogrenciId: ogrenci.id, dersId: ders.id, protokolSatiriId: await protokolSatiriSec(tx, ogrenci, ders),
          kaynak: 'OGRENCI', olusturanId: req.kullanici.id,
        },
      });
      await islemKaydet({
        kullaniciId: req.kullanici.id, eylem: 'PLAN_DERS_ISTENDI', varlik: 'PlanDersi', varlikId: yeni.id,
        yeniDeger: { ders: ders.kod, onayDurumu: 'ONAY_BEKLIYOR' }, ipAdresi: req.ip,
      }, tx);
      return yeni;
    });
    res.status(201).json({ plan });
  } catch (e) {
    if (e.code === 'P2002') return res.status(409).json({ hata: 'Bu ders planınızda zaten var.' });
    next(e);
  }
});

// Koordinatörün onay kuyruğu (bölüm başkanı da görür): ders seçimleri, dönem ders kayıtları,
// not girişleri ve katalog dışı ders talepleri.
router.get('/onay-bekleyenler', rolGerekli('KOORDINATOR', 'BOLUM_BASKANI'), async (req, res) => {
  const ogrenci = { select: { id: true, ogrenciNo: true, adSoyad: true } };
  const ders = { select: { kod: true, ad: true, akts: true } };
  const donem = { select: { akademikYil: true, tur: true } };
  const [bekleyenler, denemeler, notlar, talepler, sartliHarfler] = await Promise.all([
    prisma.planDersi.findMany({
      where: { onayDurumu: 'ONAY_BEKLIYOR' },
      orderBy: { olusturma: 'asc' },
      select: { id: true, olusturma: true, ogrenci, ders },
    }),
    prisma.dersDenemesi.findMany({
      where: { onayDurumu: 'ONAY_BEKLIYOR' },
      orderBy: { olusturma: 'asc' },
      select: { id: true, olusturma: true, alinanDonem: donem, planDersi: { select: { ogrenci, ders } } },
    }),
    prisma.notGirisi.findMany({
      where: { onayDurumu: 'ONAY_BEKLIYOR' },
      orderBy: { olusturma: 'asc' },
      select: {
        id: true, olusturma: true, harfNotu: true,
        transkriptBelge: { select: { id: true, orijinalAd: true, onayDurumu: true } },
        deneme: { select: { alinanDonem: donem, planDersi: { select: { ogrenci, ders } } } },
      },
    }),
    prisma.katalogDisiDersTalebi.findMany({
      where: { durum: 'BEKLIYOR' },
      orderBy: { olusturma: 'asc' },
      select: { id: true, olusturma: true, dersKodu: true, dersAdi: true, akts: true, aciklama: true, ogrenci },
    }),
    ayar('not.sartli_harfler'), // bu harflerde onaylarken transkriptteki sonuç seçilir
  ]);
  res.json({ bekleyenler, denemeler, notlar, talepler, sartliHarfler });
});

// Koordinatör onaylar veya gerekçeyle reddeder. Onaylanan ders kilitlenir (öğrenci değiştiremez).
router.post('/plan/:id/karar', rolGerekli('KOORDINATOR'), async (req, res, next) => {
  const veri = dogrula(kararSemasi, req, res);
  if (!veri) return;
  const onay = veri.karar === 'ONAYLA';

  try {
    const sonuc = await prisma.$transaction(async (tx) => {
      const eski = await tx.planDersi.findUnique({ where: { id: req.params.id }, include: { ders: true } });
      if (!eski) return { durum: 404, hata: 'Kayıt bulunamadı.' };
      if (eski.onayDurumu !== 'ONAY_BEKLIYOR') return { durum: 409, hata: 'Bu kayıt zaten sonuçlandırılmış.' };
      const yeni = await tx.planDersi.update({
        where: { id: eski.id },
        data: onay
          ? { onayDurumu: 'ONAYLANDI', onaylayanId: req.kullanici.id, onayTarihi: new Date() }
          : { onayDurumu: 'REDDEDILDI', onaylayanId: req.kullanici.id, redGerekcesi: veri.gerekce },
      });
      await islemKaydet({
        kullaniciId: req.kullanici.id, eylem: onay ? 'PLAN_ONAYLANDI' : 'PLAN_REDDEDILDI',
        varlik: 'PlanDersi', varlikId: eski.id,
        eskiDeger: { ders: eski.ders.kod, onayDurumu: eski.onayDurumu },
        yeniDeger: { ders: eski.ders.kod, onayDurumu: yeni.onayDurumu, redGerekcesi: yeni.redGerekcesi },
        ipAdresi: req.ip,
      }, tx);
      return { plan: yeni };
    });
    if (hataVarsaGonder(res, sonuc)) return;
    await kurallariCalistir(sonuc.plan.ogrenciId);
    res.json({ plan: sonuc.plan });
  } catch (e) {
    next(e);
  }
});

// ---------------------------------------------------------------------
// Koordinatörün ders planı işlemleri. Her değişiklik gerekçesi ve tarihiyle işlem kaydına yazılır.
// ---------------------------------------------------------------------

// Koordinatör öğrencinin ders listesine ders ekler (bölümün ders listesi değişince). Kayıt doğrudan onaylıdır.
router.post('/ogrenciler/:id/plan', rolGerekli('KOORDINATOR'), async (req, res, next) => {
  const veri = dogrula(z.object({ dersId: kimlik('Ders'), gerekce }), req, res);
  if (!veri) return;
  try {
    const sonuc = await prisma.$transaction(async (tx) => {
      const ogrenci = await tx.ogrenci.findUnique({ where: { id: req.params.id } });
      if (!ogrenci) return { durum: 404, hata: 'Öğrenci bulunamadı.' };
      const ders = await tx.ders.findFirst({ where: { id: veri.dersId, aktif: true } });
      if (!ders) return { hata: 'Ders katalogda bulunamadı.' };
      const plan = await tx.planDersi.create({
        data: {
          ogrenciId: ogrenci.id, dersId: ders.id, protokolSatiriId: await protokolSatiriSec(tx, ogrenci, ders),
          kaynak: 'KOORDINATOR', eklemeGerekcesi: veri.gerekce, onayDurumu: 'ONAYLANDI',
          olusturanId: req.kullanici.id, onaylayanId: req.kullanici.id, onayTarihi: new Date(),
        },
      });
      await islemKaydet({
        kullaniciId: req.kullanici.id, eylem: 'PLAN_DERS_EKLENDI', varlik: 'PlanDersi', varlikId: plan.id,
        yeniDeger: { ogrenci: ogrenci.ogrenciNo, ders: ders.kod, gerekce: veri.gerekce }, ipAdresi: req.ip,
      }, tx);
      return { plan };
    });
    if (hataVarsaGonder(res, sonuc)) return;
    await kurallariCalistir(sonuc.plan.ogrenciId);
    res.status(201).json({ plan: sonuc.plan });
  } catch (e) {
    if (e.code === 'P2002') return res.status(409).json({ hata: 'Bu ders öğrencinin planında zaten var.' });
    next(e);
  }
});

// Plan satırı üzerinde koordinatör işlemi: satırı bulur, uygunluğu kontrol eder, değiştirir ve kaydeder.
async function planIslemi(req, res, next, { eylem, kontrol, degisiklik, kayit }) {
  try {
    const sonuc = await prisma.$transaction(async (tx) => {
      const eski = await tx.planDersi.findUnique({
        where: { id: req.params.id },
        include: { ders: true, ogrenci: true },
      });
      if (!eski) return { durum: 404, hata: 'Kayıt bulunamadı.' };
      if (!['ONAY_BEKLIYOR', 'ONAYLANDI'].includes(eski.onayDurumu)) {
        return { durum: 409, hata: 'Reddedilen veya iptal edilen kayıt arşivdedir, değiştirilemez.' };
      }
      const engel = await kontrol?.(eski, tx);
      if (engel) return engel;
      const data = await degisiklik(eski, tx);
      const yeni = await tx.planDersi.update({ where: { id: eski.id }, data });
      const { eskiDeger, yeniDeger } = kayit(eski, yeni);
      await islemKaydet({
        kullaniciId: req.kullanici.id, eylem, varlik: 'PlanDersi', varlikId: eski.id,
        eskiDeger: { ders: eski.ders.kod, ...eskiDeger }, yeniDeger: { ders: eski.ders.kod, ...yeniDeger }, ipAdresi: req.ip,
      }, tx);
      return { plan: yeni };
    });
    if (hataVarsaGonder(res, sonuc)) return;
    await kurallariCalistir(sonuc.plan.ogrenciId);
    res.json({ plan: sonuc.plan });
  } catch (e) {
    if (e.code === 'P2002') return res.status(409).json({ hata: 'Bu protokol satırı başka bir dersle karşılanıyor.' });
    next(e);
  }
}

// Dersi öğrencinin listesinden çıkarır. Geçilmiş veya muaf ders çıkarılamaz (veritabanı da engeller).
router.post('/plan/:id/cikar', rolGerekli('KOORDINATOR'), (req, res, next) => {
  const veri = dogrula(gerekceSemasi, req, res);
  if (!veri) return;
  planIslemi(req, res, next, {
    eylem: 'PLAN_DERS_CIKARILDI',
    kontrol: (eski) => {
      if (eski.durum === 'CIKARILDI') return { durum: 409, hata: 'Ders zaten listeden çıkarılmış.' };
      if (['GECTI', 'MUAF'].includes(eski.durum)) return { durum: 409, hata: 'Geçilmiş veya muaf sayılmış ders listeden çıkarılamaz.' };
      return null;
    },
    degisiklik: () => ({ durum: 'CIKARILDI', cikarmaGerekcesi: veri.gerekce, cikarmaTarihi: new Date() }),
    kayit: (eski, yeni) => ({ eskiDeger: { durum: eski.durum }, yeniDeger: { durum: yeni.durum, gerekce: veri.gerekce } }),
  });
});

// Hatalı kaydı gerekçesiyle iptal eder. Kayıt silinmez, "iptal" olarak arşivde kalır.
router.post('/plan/:id/iptal', rolGerekli('KOORDINATOR'), (req, res, next) => {
  const veri = dogrula(gerekceSemasi, req, res);
  if (!veri) return;
  planIslemi(req, res, next, {
    eylem: 'PLAN_IPTAL_EDILDI',
    degisiklik: () => ({ onayDurumu: 'IPTAL', iptalGerekcesi: veri.gerekce, iptalTarihi: new Date() }),
    kayit: (eski, yeni) => ({
      eskiDeger: { onayDurumu: eski.onayDurumu }, yeniDeger: { onayDurumu: yeni.onayDurumu, gerekce: veri.gerekce },
    }),
  });
});

// Dersin protokolde hangi satırı (seçmeli yuvasını) karşıladığını değiştirir. null: protokol dışı.
router.post('/plan/:id/yuva', rolGerekli('KOORDINATOR'), (req, res, next) => {
  const veri = dogrula(z.object({ protokolSatiriId: kimlik('Protokol satırı').nullable() }), req, res);
  if (!veri) return;
  planIslemi(req, res, next, {
    eylem: 'PLAN_YUVA_DEGISTI',
    kontrol: async (eski, tx) => {
      if (!veri.protokolSatiriId) return null;
      const protokol = await protokolBul(eski.ogrenci, tx);
      const satir = protokol?.satirlar.find((s) => s.id === veri.protokolSatiriId);
      if (!satir) return { hata: 'Protokol satırı öğrencinin protokolünde yok.' };
      if (satir.dersId && satir.dersId !== eski.dersId) return { hata: 'Bu satır başka bir derse ayrılmış; yalnız seçmeli yuvası seçilebilir.' };
      return null;
    },
    degisiklik: () => ({ protokolSatiriId: veri.protokolSatiriId }),
    kayit: (eski, yeni) => ({ eskiDeger: { protokolSatiriId: eski.protokolSatiriId }, yeniDeger: { protokolSatiriId: yeni.protokolSatiriId } }),
  });
});

// Dersi muaf sayar (protokoldeki özel şartlar). Dayanak: öğrencinin onaylı Özel Şartlı Derslerin Muafiyeti Formu.
router.post('/plan/:id/muaf', rolGerekli('KOORDINATOR'), (req, res, next) => {
  const veri = dogrula(z.object({ belgeId: kimlik('Muafiyet formu'), gerekce }), req, res);
  if (!veri) return;
  planIslemi(req, res, next, {
    eylem: 'PLAN_DERS_MUAF',
    kontrol: async (eski, tx) => {
      if (eski.onayDurumu !== 'ONAYLANDI') return { durum: 409, hata: 'Önce ders seçimini onaylayın.' };
      if (['GECTI', 'MUAF', 'CIKARILDI'].includes(eski.durum)) return { durum: 409, hata: 'Bu ders muaf sayılamaz (geçilmiş, muaf veya çıkarılmış).' };
      const belge = await tx.belge.findUnique({ where: { id: veri.belgeId } });
      if (belge?.ogrenciId !== eski.ogrenciId || belge.tur !== 'MUAFIYET_FORMU' || belge.onayDurumu !== 'ONAYLANDI') {
        return { hata: 'Öğrencinin onaylanmış muafiyet formunu seçin.' };
      }
      return null;
    },
    degisiklik: () => ({ durum: 'MUAF', muafiyetBelgeId: veri.belgeId }),
    kayit: (eski, yeni) => ({ eskiDeger: { durum: eski.durum }, yeniDeger: { durum: yeni.durum, belgeId: veri.belgeId, gerekce: veri.gerekce } }),
  });
});

export default router;
