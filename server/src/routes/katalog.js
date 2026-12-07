import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../lib/prisma.js';
import { islemKaydet } from '../lib/islemKaydi.js';
import { dogrula, hataVarsaGonder } from '../lib/istek.js';
import { girisGerekli, rolGerekli } from '../middleware/kimlik.js';
import { protokolBul } from '../services/kartServisi.js';

const router = Router();
router.use(girisGerekli);

const DERS_TURLERI = ['ZORUNLU', 'TEKNIK_SECMELI', 'SOSYAL_SECMELI'];

// Ders bilgileri (katalog düzenleme ve katalog dışı talebi kabul ederken)
const dersAlanlari = {
  ad: z.string({ required_error: 'Ders adı yazın.' }).trim().min(2, 'Ders adı yazın.').max(150),
  akts: z.coerce.number({ invalid_type_error: 'AKTS sayı olmalı.' }).int().min(1, 'AKTS 1–30 arası olmalı.').max(30, 'AKTS 1–30 arası olmalı.'),
  yariyil: z.coerce.number({ invalid_type_error: 'Yarıyıl sayı olmalı.' }).int().min(1, 'Yarıyıl 1–8 arası olmalı.').max(8, 'Yarıyıl 1–8 arası olmalı.'),
  tur: z.enum(DERS_TURLERI, { errorMap: () => ({ message: 'Ders türü seçin.' }) }),
  ulusalKredi: z.coerce.number().int().min(0).max(30).nullable().optional(),
};
const dersKodu = z.string({ required_error: 'Ders kodu yazın.' }).trim().toUpperCase()
  .regex(/^[0-9A-Z]{3,12}$/, 'Ders kodu 3–12 harf veya rakam olmalı.');
const yeniDersSemasi = z.object({ kod: dersKodu, ...dersAlanlari });
const dersGuncellemeSemasi = z.object({ ...dersAlanlari, aktif: z.boolean() }).partial();

const DERS_ALANLARI = { id: true, kod: true, ad: true, akts: true, yariyil: true, tur: true, ulusalKredi: true, aktif: true };

// Ders kataloğu. Öğrenci yalnız aktif dersleri görür ve kendi protokolündeki dersler işaretlenir.
// Koordinatör ve bölüm başkanı ?tumu=1 ile pasif dersleri de görür.
router.get('/katalog', async (req, res) => {
  const tumu = req.query.tumu === '1' && req.kullanici.rol !== 'OGRENCI';
  const dersler = await prisma.ders.findMany({
    where: tumu ? {} : { aktif: true },
    orderBy: [{ yariyil: 'asc' }, { kod: 'asc' }],
    select: DERS_ALANLARI,
  });
  let protokolDersleri = new Set();
  if (req.kullanici.rol === 'OGRENCI') {
    const ogrenci = await prisma.ogrenci.findUnique({ where: { kullaniciId: req.kullanici.id } });
    const protokol = await protokolBul(ogrenci);
    protokolDersleri = new Set(protokol?.satirlar.map((s) => s.dersId).filter(Boolean));
  }
  res.json({ dersler: dersler.map((d) => ({ ...d, protokolde: protokolDersleri.has(d.id) })) });
});

// Koordinatör kataloğa ders ekler
router.post('/katalog', rolGerekli('KOORDINATOR'), async (req, res, next) => {
  const veri = dogrula(yeniDersSemasi, req, res);
  if (!veri) return;
  try {
    const ders = await prisma.$transaction(async (tx) => {
      const yeni = await tx.ders.create({ data: veri, select: DERS_ALANLARI });
      await islemKaydet({
        kullaniciId: req.kullanici.id, eylem: 'DERS_EKLENDI', varlik: 'Ders', varlikId: yeni.id,
        yeniDeger: veri, ipAdresi: req.ip,
      }, tx);
      return yeni;
    });
    res.status(201).json({ ders });
  } catch (e) {
    if (e.code === 'P2002') return res.status(409).json({ hata: 'Bu ders kodu katalogda zaten var.' });
    next(e);
  }
});

// Koordinatör ders bilgisini günceller veya pasife alır. Ders silinmez; kodu değişmez
// (öğrenci kayıtları ve OBİS eşleşmesi koda dayanır).
router.put('/katalog/:id', rolGerekli('KOORDINATOR'), async (req, res, next) => {
  const veri = dogrula(dersGuncellemeSemasi, req, res);
  if (!veri) return;
  try {
    const sonuc = await prisma.$transaction(async (tx) => {
      const eski = await tx.ders.findUnique({ where: { id: req.params.id }, select: DERS_ALANLARI });
      if (!eski) return { durum: 404, hata: 'Ders bulunamadı.' };
      // Yalnız değişen alanlar kaydedilir
      const degisen = Object.fromEntries(Object.entries(veri).filter(([k, v]) => eski[k] !== v));
      if (!Object.keys(degisen).length) return { ders: eski };
      const ders = await tx.ders.update({ where: { id: eski.id }, data: degisen, select: DERS_ALANLARI });
      await islemKaydet({
        kullaniciId: req.kullanici.id,
        eylem: degisen.aktif === false ? 'DERS_PASIFE_ALINDI' : 'DERS_GUNCELLENDI',
        varlik: 'Ders', varlikId: eski.id,
        eskiDeger: Object.fromEntries(Object.keys(degisen).map((k) => [k, eski[k]])),
        yeniDeger: { kod: eski.kod, ...degisen }, ipAdresi: req.ip,
      }, tx);
      return { ders };
    });
    if (hataVarsaGonder(res, sonuc)) return;
    res.json({ ders: sonuc.ders });
  } catch (e) {
    next(e);
  }
});

// ---------------------------------------------------------------------
// Katalog dışı ders talebi (S3): öğrenci serbest metinle ders ekleyemez, koordinatöre talep gönderir.
// ---------------------------------------------------------------------

const TALEP_ALANLARI = {
  id: true, dersKodu: true, dersAdi: true, akts: true, aciklama: true, durum: true, yanit: true,
  yanitTarihi: true, olusturma: true,
  ogrenci: { select: { id: true, ogrenciNo: true, adSoyad: true } },
  eklenenDers: { select: { kod: true, ad: true } },
};

router.get('/ders-talepleri', async (req, res) => {
  const where = {};
  if (req.kullanici.rol === 'OGRENCI') {
    const ogrenci = await prisma.ogrenci.findUnique({ where: { kullaniciId: req.kullanici.id } });
    where.ogrenciId = ogrenci.id;
  }
  const talepler = await prisma.katalogDisiDersTalebi.findMany({ where, orderBy: { olusturma: 'desc' }, select: TALEP_ALANLARI });
  res.json({ talepler });
});

const talepSemasi = z.object({
  dersKodu: z.string().trim().toUpperCase().max(12).optional().transform((v) => v || null),
  dersAdi: z.string({ required_error: 'Ders adı yazın.' }).trim().min(2, 'Ders adı yazın.').max(150),
  akts: z.coerce.number().int().min(1, 'AKTS 1–30 arası olmalı.').max(30, 'AKTS 1–30 arası olmalı.').optional().nullable(),
  aciklama: z.string({ required_error: 'Açıklama yazın.' }).trim().min(5, 'Neden bu dersi almak istediğinizi kısaca yazın.').max(1000),
});

router.post('/ders-talepleri', rolGerekli('OGRENCI'), async (req, res, next) => {
  const veri = dogrula(talepSemasi, req, res);
  if (!veri) return;
  try {
    const ogrenci = await prisma.ogrenci.findUnique({ where: { kullaniciId: req.kullanici.id } });
    const talep = await prisma.$transaction(async (tx) => {
      const yeni = await tx.katalogDisiDersTalebi.create({ data: { ...veri, ogrenciId: ogrenci.id }, select: TALEP_ALANLARI });
      await islemKaydet({
        kullaniciId: req.kullanici.id, eylem: 'DERS_TALEBI_GONDERILDI', varlik: 'KatalogDisiDersTalebi',
        varlikId: yeni.id, yeniDeger: veri, ipAdresi: req.ip,
      }, tx);
      return yeni;
    });
    res.status(201).json({ talep });
  } catch (e) {
    next(e);
  }
});

const yanitSemasi = z.discriminatedUnion('karar', [
  z.object({ karar: z.literal('RED'), yanit: z.string().trim().min(3, 'Ret gerekçesi yazın.').max(1000) }),
  z.object({
    karar: z.literal('KABUL'),
    yanit: z.string().trim().max(1000).optional().transform((v) => v || 'Talep kabul edildi; ders kataloğa ve ders planınıza eklendi.'),
    ders: yeniDersSemasi,
  }),
], { errorMap: () => ({ message: 'Karar seçin.' }) });

// Koordinatör talebi yanıtlar. Kabulde ders kataloğa eklenir (kod zaten varsa o ders kullanılır)
// ve öğrencinin ders planına onaylı olarak eklenir.
router.post('/ders-talepleri/:id/yanit', rolGerekli('KOORDINATOR'), async (req, res, next) => {
  const veri = dogrula(yanitSemasi, req, res);
  if (!veri) return;
  try {
    const sonuc = await prisma.$transaction(async (tx) => {
      const talep = await tx.katalogDisiDersTalebi.findUnique({ where: { id: req.params.id } });
      if (!talep) return { durum: 404, hata: 'Talep bulunamadı.' };
      if (talep.durum !== 'BEKLIYOR') return { durum: 409, hata: 'Bu talep zaten yanıtlanmış.' };
      const ortak = { yanit: veri.yanit, yanitlayanId: req.kullanici.id, yanitTarihi: new Date() };

      if (veri.karar === 'RED') {
        await tx.katalogDisiDersTalebi.update({ where: { id: talep.id }, data: { ...ortak, durum: 'REDDEDILDI' } });
        await islemKaydet({
          kullaniciId: req.kullanici.id, eylem: 'DERS_TALEBI_REDDEDILDI', varlik: 'KatalogDisiDersTalebi',
          varlikId: talep.id, eskiDeger: { durum: 'BEKLIYOR' }, yeniDeger: { durum: 'REDDEDILDI', yanit: veri.yanit },
          ipAdresi: req.ip,
        }, tx);
        return {};
      }

      let ders = await tx.ders.findUnique({ where: { kod: veri.ders.kod } });
      if (!ders) {
        ders = await tx.ders.create({ data: veri.ders });
        await islemKaydet({
          kullaniciId: req.kullanici.id, eylem: 'DERS_EKLENDI', varlik: 'Ders', varlikId: ders.id,
          yeniDeger: { ...veri.ders, talepId: talep.id }, ipAdresi: req.ip,
        }, tx);
      } else if (!ders.aktif) {
        return { durum: 409, hata: 'Bu kodla pasif bir ders var; önce katalogda aktif hale getirin.' };
      }
      const mevcut = await tx.planDersi.findFirst({
        where: { ogrenciId: talep.ogrenciId, dersId: ders.id, onayDurumu: { in: ['ONAY_BEKLIYOR', 'ONAYLANDI'] }, durum: { not: 'CIKARILDI' } },
      });
      if (!mevcut) {
        const plan = await tx.planDersi.create({
          data: {
            ogrenciId: talep.ogrenciId, dersId: ders.id, kaynak: 'KOORDINATOR', onayDurumu: 'ONAYLANDI',
            eklemeGerekcesi: `Katalog dışı ders talebi kabul edildi: ${veri.yanit}`,
            olusturanId: req.kullanici.id, onaylayanId: req.kullanici.id, onayTarihi: new Date(),
          },
        });
        await islemKaydet({
          kullaniciId: req.kullanici.id, eylem: 'PLAN_DERS_EKLENDI', varlik: 'PlanDersi', varlikId: plan.id,
          yeniDeger: { ders: ders.kod, gerekce: plan.eklemeGerekcesi }, ipAdresi: req.ip,
        }, tx);
      }
      await tx.katalogDisiDersTalebi.update({
        where: { id: talep.id }, data: { ...ortak, durum: 'KABUL_EDILDI', eklenenDersId: ders.id },
      });
      await islemKaydet({
        kullaniciId: req.kullanici.id, eylem: 'DERS_TALEBI_KABUL_EDILDI', varlik: 'KatalogDisiDersTalebi',
        varlikId: talep.id, eskiDeger: { durum: 'BEKLIYOR' }, yeniDeger: { durum: 'KABUL_EDILDI', ders: ders.kod },
        ipAdresi: req.ip,
      }, tx);
      return {};
    });
    if (hataVarsaGonder(res, sonuc)) return;
    res.json({ tamam: true });
  } catch (e) {
    if (e.code === 'P2002') return res.status(409).json({ hata: 'Bu ders kodu katalogda zaten var.' });
    next(e);
  }
});

export default router;
