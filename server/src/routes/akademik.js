import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../lib/prisma.js';
import { islemKaydet } from '../lib/islemKaydi.js';
import { girisGerekli, rolGerekli } from '../middleware/kimlik.js';
import { dogrula, gerekce, gerekceSemasi, hataVarsaGonder, kimlik } from '../lib/istek.js';
import { kurallariCalistir } from '../services/kuralMotoru.js';

// Kuralların girdileri ve sonuçları: anadal GANO, izinli dönemler, anadal mezuniyeti, öğrenci durumu,
// uyarılar ve kararlar. Hepsini yalnız koordinatör yazar (veritabanı da rolü denetler); bölüm başkanı görür.
const router = Router();
router.use(girisGerekli);

const donemYaz = (d) => `${d.akademikYil} ${d.tur}`;
const bugun = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Istanbul' }).format(new Date());

// Öğrenciye ait bir işlem: öğrenciyi bulur, değişikliği yapar, işlem kaydını yazar, sonra kuralları çalıştırır.
async function ogrenciIslemi(req, res, next, islem, durumKodu = 200) {
  try {
    const sonuc = await prisma.$transaction(async (tx) => {
      const ogrenci = await tx.ogrenci.findUnique({ where: { id: req.params.id } });
      if (!ogrenci) return { durum: 404, hata: 'Öğrenci bulunamadı.' };
      return islem(tx, ogrenci);
    });
    if (hataVarsaGonder(res, sonuc)) return;
    await kurallariCalistir(sonuc.ogrenciId ?? req.params.id);
    res.status(durumKodu).json(sonuc.yanit ?? { tamam: true });
  } catch (e) {
    if (e.code === 'P2002') return res.status(409).json({ hata: sonuc409(req.path) });
    next(e);
  }
}
const sonuc409 = (yol) => (yol.includes('gano') ? 'Bu dönem için GANO zaten girilmiş; düzeltmek için önce kaydı iptal edin.'
  : yol.includes('izin') ? 'Bu dönem zaten izinli olarak girilmiş.'
    : 'Bu türde geçerli bir karar zaten var; önce onu iptal edin.');

// ---------------------------------------------------------------------
// Anadal GANO: yalnız koordinatör girer ve kaynağını yazar
// ---------------------------------------------------------------------
const ganoSemasi = z.object({
  donemId: kimlik('Dönem'),
  deger: z.union([z.number(), z.string()]).transform((d) => Number(String(d).trim().replace(',', '.')))
    .refine((d) => Number.isFinite(d) && d >= 0 && d <= 4, 'GANO 0 ile 4 arasında olmalı (ör. 2,85).')
    .refine((d) => Math.abs(d * 100 - Math.round(d * 100)) < 1e-6, 'GANO en çok iki ondalık basamaklı olmalı.'),
  kaynak: z.enum(['TRANSKRIPT', 'OGRENCI_ISLERI', 'DIGER'], { errorMap: () => ({ message: 'GANO kaynağını seçin.' }) }),
  kaynakAciklama: z.string().trim().max(200).optional(),
}).refine((v) => v.kaynak !== 'DIGER' || v.kaynakAciklama, { message: 'Kaynak "Diğer" ise açıklama yazın.' });

router.post('/ogrenciler/:id/gano', rolGerekli('KOORDINATOR'), (req, res, next) => {
  const veri = dogrula(ganoSemasi, req, res);
  if (!veri) return;
  ogrenciIslemi(req, res, next, async (tx, ogrenci) => {
    const donem = await tx.donem.findUnique({ where: { id: veri.donemId } });
    if (!donem) return { hata: 'Dönem bulunamadı.' };
    const kayit = await tx.anadalGanoKaydi.create({
      data: { ogrenciId: ogrenci.id, donemId: donem.id, deger: veri.deger, kaynak: veri.kaynak, kaynakAciklama: veri.kaynakAciklama || null, girenId: req.kullanici.id },
    });
    await islemKaydet({
      kullaniciId: req.kullanici.id, eylem: 'ANADAL_GANO_GIRILDI', varlik: 'AnadalGanoKaydi', varlikId: kayit.id,
      yeniDeger: { ogrenci: ogrenci.ogrenciNo, donem: donemYaz(donem), gano: veri.deger, kaynak: veri.kaynak, kaynakAciklama: veri.kaynakAciklama }, ipAdresi: req.ip,
    }, tx);
    return { yanit: { gano: kayit } };
  }, 201);
});

router.post('/gano/:kayitId/iptal', rolGerekli('KOORDINATOR'), (req, res, next) => kayitIptal(req, res, next, 'anadalGanoKaydi', 'ANADAL_GANO_IPTAL_EDILDI', 'AnadalGanoKaydi'));

// ---------------------------------------------------------------------
// İzinli dönemler (kayıt dondurma, mazeret): ders almama ve süre hesabına girmez (Ç3, Ç4, Ç5, Y4)
// ---------------------------------------------------------------------
router.post('/ogrenciler/:id/izinler', rolGerekli('KOORDINATOR'), (req, res, next) => {
  const veri = dogrula(z.object({
    donemId: kimlik('Dönem'),
    tur: z.enum(['KAYIT_DONDURMA', 'MAZERET'], { errorMap: () => ({ message: 'İzin türünü seçin.' }) }),
    aciklama: gerekce,
  }), req, res);
  if (!veri) return;
  ogrenciIslemi(req, res, next, async (tx, ogrenci) => {
    const donem = await tx.donem.findUnique({ where: { id: veri.donemId } });
    if (!donem) return { hata: 'Dönem bulunamadı.' };
    const kayit = await tx.izinliDonem.create({
      data: { ogrenciId: ogrenci.id, donemId: donem.id, tur: veri.tur, aciklama: veri.aciklama, girenId: req.kullanici.id },
    });
    await islemKaydet({
      kullaniciId: req.kullanici.id, eylem: 'IZINLI_DONEM_EKLENDI', varlik: 'IzinliDonem', varlikId: kayit.id,
      yeniDeger: { ogrenci: ogrenci.ogrenciNo, donem: donemYaz(donem), tur: veri.tur, aciklama: veri.aciklama }, ipAdresi: req.ip,
    }, tx);
    return { yanit: { izin: kayit } };
  }, 201);
});

router.post('/izinler/:kayitId/iptal', rolGerekli('KOORDINATOR'), (req, res, next) => kayitIptal(req, res, next, 'izinliDonem', 'IZINLI_DONEM_IPTAL_EDILDI', 'IzinliDonem'));

// GANO ve izin kaydının gerekçeyle iptali (silinmez)
async function kayitIptal(req, res, next, model, eylem, varlik) {
  const veri = dogrula(gerekceSemasi, req, res);
  if (!veri) return;
  try {
    const sonuc = await prisma.$transaction(async (tx) => {
      const eski = await tx[model].findUnique({ where: { id: req.params.kayitId }, include: { donem: true } });
      if (!eski) return { durum: 404, hata: 'Kayıt bulunamadı.' };
      if (eski.iptal) return { durum: 409, hata: 'Bu kayıt zaten iptal edilmiş.' };
      await tx[model].update({ where: { id: eski.id }, data: { iptal: true, iptalGerekcesi: veri.gerekce, iptalTarihi: new Date() } });
      const { donem, ...alanlar } = eski;
      await islemKaydet({
        kullaniciId: req.kullanici.id, eylem, varlik, varlikId: eski.id,
        eskiDeger: { ...alanlar, donem: donemYaz(donem) }, yeniDeger: { iptal: true, gerekce: veri.gerekce }, ipAdresi: req.ip,
      }, tx);
      return { ogrenciId: eski.ogrenciId };
    });
    if (hataVarsaGonder(res, sonuc)) return;
    await kurallariCalistir(sonuc.ogrenciId);
    res.json({ tamam: true });
  } catch (e) {
    next(e);
  }
}

// ---------------------------------------------------------------------
// Anadal mezuniyet dönemi (Ç6, Y5, Y6) ve öğrenci durumu
// ---------------------------------------------------------------------
router.post('/ogrenciler/:id/anadal-mezuniyeti', rolGerekli('KOORDINATOR'), (req, res, next) => {
  const veri = dogrula(z.object({ donemId: kimlik('Dönem').nullable(), gerekce }), req, res);
  if (!veri) return;
  ogrenciIslemi(req, res, next, async (tx, ogrenci) => {
    const donem = veri.donemId ? await tx.donem.findUnique({ where: { id: veri.donemId } }) : null;
    if (veri.donemId && !donem) return { hata: 'Dönem bulunamadı.' };
    const eski = ogrenci.anadalMezuniyetDonemId ? await tx.donem.findUnique({ where: { id: ogrenci.anadalMezuniyetDonemId } }) : null;
    await tx.ogrenci.update({ where: { id: ogrenci.id }, data: { anadalMezuniyetDonemId: donem?.id ?? null } });
    await islemKaydet({
      kullaniciId: req.kullanici.id, eylem: 'ANADAL_MEZUNIYETI_GUNCELLENDI', varlik: 'Ogrenci', varlikId: ogrenci.id,
      eskiDeger: { anadalMezuniyetDonemi: eski ? donemYaz(eski) : null },
      yeniDeger: { anadalMezuniyetDonemi: donem ? donemYaz(donem) : null, gerekce: veri.gerekce }, ipAdresi: req.ip,
    }, tx);
    return {};
  });
});

// Elle değişen durumlar. Mezun, sertifika ve kayıt silme durumları yalnız kararla değişir.
const ELLE_DURUMLAR = ['AKTIF', 'DONDURULMUS', 'AYRILDI'];
router.post('/ogrenciler/:id/durum', rolGerekli('KOORDINATOR'), (req, res, next) => {
  const veri = dogrula(z.object({
    durum: z.enum(ELLE_DURUMLAR, { errorMap: () => ({ message: 'Durum seçin.' }) }), gerekce,
  }), req, res);
  if (!veri) return;
  ogrenciIslemi(req, res, next, async (tx, ogrenci) => {
    if (!ELLE_DURUMLAR.includes(ogrenci.durum)) {
      return { durum: 409, hata: 'Bu öğrenci için karar verilmiş; durumu değiştirmek için önce kararı iptal edin.' };
    }
    if (ogrenci.durum === veri.durum) return { hata: 'Öğrenci zaten bu durumda.' };
    await tx.ogrenci.update({ where: { id: ogrenci.id }, data: { durum: veri.durum } });
    await islemKaydet({
      kullaniciId: req.kullanici.id, eylem: 'OGRENCI_DURUMU_DEGISTI', varlik: 'Ogrenci', varlikId: ogrenci.id,
      eskiDeger: { durum: ogrenci.durum }, yeniDeger: { durum: veri.durum, gerekce: veri.gerekce }, ipAdresi: req.ip,
    }, tx);
    return {};
  });
});

// ---------------------------------------------------------------------
// Uyarılar
// ---------------------------------------------------------------------
export const UYARI_ALANLARI = {
  id: true, kuralKodu: true, mesaj: true, hesaplananDeger: true, durum: true, kapatmaAciklamasi: true, kapanis: true, olusturma: true,
  kapatan: { select: { eposta: true } },
  ayarlar: { select: { kuralAyari: { select: { id: true, anahtar: true, deger: true, dayanak: true, gecerlilikBaslangic: true } } } },
};

// Açık uyarılar (koordinatör ve bölüm başkanı paneli)
router.get('/uyarilar', rolGerekli('KOORDINATOR', 'BOLUM_BASKANI'), async (req, res) => {
  const uyarilar = await prisma.uyari.findMany({
    where: { durum: 'ACIK' },
    orderBy: { olusturma: 'desc' },
    select: { ...UYARI_ALANLARI, ogrenci: { select: { id: true, ogrenciNo: true, adSoyad: true, programTuru: true } } },
  });
  res.json({ uyarilar });
});

// Koordinatör uyarıyı açıklamasıyla kapatır (içeriği değişmez, silinmez)
router.post('/uyarilar/:uyariId/kapat', rolGerekli('KOORDINATOR'), async (req, res, next) => {
  const veri = dogrula(z.object({ aciklama: gerekce }), req, res);
  if (!veri) return;
  try {
    const uyari = await prisma.uyari.findUnique({ where: { id: req.params.uyariId } });
    if (!uyari) return res.status(404).json({ hata: 'Uyarı bulunamadı.' });
    if (uyari.durum !== 'ACIK') return res.status(409).json({ hata: 'Bu uyarı zaten kapatılmış.' });
    await prisma.$transaction(async (tx) => {
      await uyariKapat(tx, uyari, req.kullanici.id, veri.aciklama);
      await islemKaydet({
        kullaniciId: req.kullanici.id, eylem: 'UYARI_KAPATILDI', varlik: 'Uyari', varlikId: uyari.id,
        eskiDeger: { kural: uyari.kuralKodu, durum: 'ACIK' }, yeniDeger: { durum: 'KAPATILDI', aciklama: veri.aciklama }, ipAdresi: req.ip,
      }, tx);
    });
    res.json({ tamam: true });
  } catch (e) {
    next(e);
  }
});

const uyariKapat = (tx, uyari, kapatanId, aciklama) => tx.uyari.update({
  where: { id: uyari.id }, data: { durum: 'KAPATILDI', kapatanId, kapatmaAciklamasi: aciklama, kapanis: new Date() },
});

// Dönem sonu kontrolü: tüm öğrencilerin kuralları şimdi çalıştırılır
router.post('/kurallar/kontrol', rolGerekli('KOORDINATOR'), async (req, res, next) => {
  try {
    const ogrenciler = await prisma.ogrenci.findMany({ select: { id: true } });
    let yeni = 0;
    for (const o of ogrenciler) yeni += (await kurallariCalistir(o.id)).length;
    await islemKaydet({
      kullaniciId: req.kullanici.id, eylem: 'KURAL_KONTROLU_YAPILDI', yeniDeger: { ogrenci: ogrenciler.length, yeniUyari: yeni }, ipAdresi: req.ip,
    });
    res.json({ ogrenci: ogrenciler.length, yeniUyari: yeni });
  } catch (e) {
    next(e);
  }
});

// ---------------------------------------------------------------------
// Kararlar: sistem uyarır, kararı koordinatör verir. Karar öğrencinin durumunu değiştirir.
// ---------------------------------------------------------------------
const KARAR_DURUMU = { MEZUNIYET: 'MEZUN', SERTIFIKA: 'SERTIFIKA_ALDI', KAYIT_SILME: 'KAYDI_SILINDI' };

router.post('/ogrenciler/:id/kararlar', rolGerekli('KOORDINATOR'), (req, res, next) => {
  const veri = dogrula(z.object({
    tur: z.enum(['MEZUNIYET', 'SERTIFIKA', 'KAYIT_SILME'], { errorMap: () => ({ message: 'Karar türünü seçin.' }) }),
    gerekce,
    kararTarihi: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Karar tarihini seçin.').optional(),
    uyariId: z.string().uuid().nullable().optional(),
  }), req, res);
  if (!veri) return;
  ogrenciIslemi(req, res, next, async (tx, ogrenci) => {
    const tarih = veri.kararTarihi ?? bugun();
    if (tarih > bugun()) return { hata: 'Karar tarihi ileri bir tarih olamaz.' };
    // Hangi karar hangi durumdaki öğrenciye verilebilir
    const aktif = ['AKTIF', 'DONDURULMUS'].includes(ogrenci.durum);
    const uygun = {
      MEZUNIYET: ogrenci.programTuru === 'CAP' && aktif,
      // Yandal sertifikası; ÇAP'tan ayrılan öğrenci de alabilir (Ç7)
      SERTIFIKA: ogrenci.programTuru === 'YDP' ? aktif : ['AYRILDI', 'KAYDI_SILINDI'].includes(ogrenci.durum),
      KAYIT_SILME: aktif,
    }[veri.tur];
    if (!uygun) return { durum: 409, hata: 'Bu karar öğrencinin programına veya şu anki durumuna uygun değil.' };

    let uyari = null;
    if (veri.uyariId) {
      uyari = await tx.uyari.findUnique({ where: { id: veri.uyariId } });
      if (uyari?.ogrenciId !== ogrenci.id) return { hata: 'Uyarı bu öğrenciye ait değil.' };
    }
    const karar = await tx.karar.create({
      data: {
        ogrenciId: ogrenci.id, tur: veri.tur, gerekce: veri.gerekce, kararTarihi: new Date(`${tarih}T00:00:00Z`),
        uyariId: uyari?.id ?? null, verenId: req.kullanici.id,
      },
    });
    const yeniDurum = KARAR_DURUMU[veri.tur];
    await tx.ogrenci.update({ where: { id: ogrenci.id }, data: { durum: yeniDurum } });
    if (uyari?.durum === 'ACIK') await uyariKapat(tx, uyari, req.kullanici.id, `Karar verildi: ${veri.tur}`);
    await islemKaydet({
      kullaniciId: req.kullanici.id, eylem: 'KARAR_VERILDI', varlik: 'Karar', varlikId: karar.id,
      eskiDeger: { ogrenci: ogrenci.ogrenciNo, durum: ogrenci.durum },
      yeniDeger: { ogrenci: ogrenci.ogrenciNo, tur: veri.tur, durum: yeniDurum, kararTarihi: tarih, gerekce: veri.gerekce, uyari: uyari?.kuralKodu },
      ipAdresi: req.ip,
    }, tx);
    return { yanit: { karar } };
  }, 201);
});

// Karar gerekçeyle iptal edilir; öğrenci karardan önceki durumuna döner (işlem kaydından)
router.post('/kararlar/:kararId/iptal', rolGerekli('KOORDINATOR'), async (req, res, next) => {
  const veri = dogrula(gerekceSemasi, req, res);
  if (!veri) return;
  try {
    const sonuc = await prisma.$transaction(async (tx) => {
      const karar = await tx.karar.findUnique({ where: { id: req.params.kararId }, include: { ogrenci: true } });
      if (!karar) return { durum: 404, hata: 'Karar bulunamadı.' };
      if (karar.iptal) return { durum: 409, hata: 'Bu karar zaten iptal edilmiş.' };
      const verilis = await tx.islemKaydi.findFirst({ where: { eylem: 'KARAR_VERILDI', varlik: 'Karar', varlikId: karar.id } });
      const oncekiDurum = verilis?.eskiDeger?.durum ?? 'AKTIF';
      await tx.karar.update({ where: { id: karar.id }, data: { iptal: true, iptalGerekcesi: veri.gerekce, iptalTarihi: new Date() } });
      await tx.ogrenci.update({ where: { id: karar.ogrenciId }, data: { durum: oncekiDurum } });
      await islemKaydet({
        kullaniciId: req.kullanici.id, eylem: 'KARAR_IPTAL_EDILDI', varlik: 'Karar', varlikId: karar.id,
        eskiDeger: { tur: karar.tur, durum: karar.ogrenci.durum }, yeniDeger: { iptal: true, durum: oncekiDurum, gerekce: veri.gerekce },
        ipAdresi: req.ip,
      }, tx);
      return { ogrenciId: karar.ogrenciId };
    });
    if (hataVarsaGonder(res, sonuc)) return;
    await kurallariCalistir(sonuc.ogrenciId);
    res.json({ tamam: true });
  } catch (e) {
    next(e);
  }
});

export default router;
