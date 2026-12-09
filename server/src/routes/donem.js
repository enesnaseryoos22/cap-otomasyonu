import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../lib/prisma.js';
import { islemKaydet } from '../lib/islemKaydi.js';
import { dogrula, gerekce, gerekceSemasi, hataVarsaGonder, kararSemasi, kimlik } from '../lib/istek.js';
import { ayar, notSonucu, sartliHata } from '../lib/kuralAyarlari.js';
import { planDurumunuGuncelle } from '../lib/dersDurumu.js';
import { girisGerekli, rolGerekli } from '../middleware/kimlik.js';
import { kurallariCalistir } from '../services/kuralMotoru.js';

// Dönem işlemleri: dönem başında o dönem alınan derslerin girişi (ders denemesi),
// dönem sonunda not girişi (transkript zorunlu) ve koordinatörün düzeltme ve iptali.
// Onaylı kayıt değişince öğrencinin kuralları yeniden çalıştırılır.
const router = Router();
router.use(girisGerekli);

const harfNotu = z.string({ required_error: 'Harf notu seçin.' }).trim().toUpperCase().regex(/^[A-Z]{1,3}$/, 'Harf notu seçin.');
const donemYaz = (d) => `${d.akademikYil} ${d.tur}`;
// Şartlı harf notunun (ör. DC) transkriptteki sonucu; koordinatör seçer
const sartliSonuc = z.enum(['GECTI', 'KALDI'], { errorMap: () => ({ message: 'Geçti veya Kaldı seçin.' }) }).optional();

// Not onayı: onaylarken şartlı harfin sonucu da seçilir
const notKararSemasi = z.discriminatedUnion('karar', [
  z.object({ karar: z.literal('ONAYLA'), sartliSonuc }),
  z.object({ karar: z.literal('REDDET'), gerekce }),
], { errorMap: () => ({ message: 'Karar seçin.' }) });

// Formlardaki dönem listesi, geçerli harf notları ve şartlı harfler (tüm roller)
router.get('/donemler', async (req, res) => {
  const [donemler, katsayi, sartliHarfler] = await Promise.all([
    prisma.donem.findMany({
      orderBy: [{ akademikYil: 'desc' }, { tur: 'desc' }],
      select: { id: true, akademikYil: true, tur: true, baslangic: true, bitis: true },
    }),
    prisma.kuralAyari.findFirst({
      where: { anahtar: 'not.harf_katsayilari', gecerlilikBaslangic: { lte: new Date() } },
      orderBy: { gecerlilikBaslangic: 'desc' },
    }),
    ayar('not.sartli_harfler'),
  ]);
  // Harfler katsayıya göre büyükten küçüğe: AA, BA … DC, FF, F, G, K
  const harfNotlari = Object.entries(katsayi?.deger ?? {})
    .sort((a, b) => b[1] - a[1] || b[0].length - a[0].length || a[0].localeCompare(b[0]))
    .map(([harf]) => harf);
  res.json({ donemler, harfNotlari, sartliHarfler });
});

// Harf notundan deneme alanları: sonuç ayardan (geçer/kalır), geçtiği dönem alındığı dönemdir.
// Hatalı harfte veya sonucu seçilmemiş şartlı harfte { hata } döner.
async function notAlanlari(harf, donemId, tx, sartli) {
  if (!harf) return { harfNotu: null, sonuc: 'ALINDI', gecilenDonemId: null };
  const sonuc = await notSonucu(harf, tx, sartli);
  if (!sonuc) return { hata: 'Harf notu tanımlı değil (kural ayarlarındaki harf notlarına bakın).' };
  if (sonuc === 'SARTLI') return { hata: sartliHata(harf) };
  return { harfNotu: harf, sonuc, gecilenDonemId: sonuc === 'GECTI' ? donemId : null };
}

// Dönemin en son ÇAP/YDP transkripti (onay bekleyen veya onaylı)
function donemTranskripti(tx, ogrenciId, donemId) {
  return tx.belge.findFirst({
    where: { ogrenciId, donemId, tur: 'CAP_YDP_TRANSKRIPTI', onayDurumu: { in: ['ONAY_BEKLIYOR', 'ONAYLANDI'] } },
    orderBy: { surumNo: 'desc' },
  });
}

// ---------------------------------------------------------------------
// Öğrenci: dönem başında o dönem aldığı dersi girer (onaya gider)
// ---------------------------------------------------------------------
router.post('/denemeler', rolGerekli('OGRENCI'), async (req, res, next) => {
  const veri = dogrula(z.object({ planDersiId: kimlik('Ders'), donemId: kimlik('Dönem') }), req, res);
  if (!veri) return;
  try {
    const sonuc = await prisma.$transaction(async (tx) => {
      const ogrenci = await tx.ogrenci.findUnique({ where: { kullaniciId: req.kullanici.id } });
      const plan = await tx.planDersi.findUnique({ where: { id: veri.planDersiId }, include: { ders: true, denemeler: true } });
      if (plan?.ogrenciId !== ogrenci.id) return { durum: 404, hata: 'Ders planınızda bulunamadı.' };
      if (plan.onayDurumu !== 'ONAYLANDI') return { durum: 409, hata: 'Ders seçimi henüz onaylanmadı.' };
      if (!['PLANLANDI', 'KALDI'].includes(plan.durum)) return { durum: 409, hata: 'Bu ders şu anda alınamaz (alınmış, geçilmiş, muaf veya çıkarılmış).' };
      if (plan.denemeler.some((d) => d.onayDurumu === 'ONAY_BEKLIYOR')) return { durum: 409, hata: 'Bu ders için onay bekleyen bir kaydınız var.' };
      const donem = await tx.donem.findUnique({ where: { id: veri.donemId } });
      if (!donem) return { hata: 'Dönem bulunamadı.' };

      const deneme = await tx.dersDenemesi.create({
        data: { planDersiId: plan.id, alinanDonemId: donem.id, kaynak: 'OGRENCI', olusturanId: req.kullanici.id },
      });
      await islemKaydet({
        kullaniciId: req.kullanici.id, eylem: 'DONEM_DERS_KAYDI', varlik: 'DersDenemesi', varlikId: deneme.id,
        yeniDeger: { ders: plan.ders.kod, donem: donemYaz(donem), onayDurumu: 'ONAY_BEKLIYOR' }, ipAdresi: req.ip,
      }, tx);
      return { deneme };
    });
    if (hataVarsaGonder(res, sonuc)) return;
    // Kurallar onaylı veriyle çalışır; bekleyen kayıt onaylanınca kontrol yapılır.
    res.status(201).json({ deneme: sonuc.deneme });
  } catch (e) {
    if (e.code === 'P2002') return res.status(409).json({ hata: 'Bu ders bu dönem için zaten girilmiş.' });
    next(e);
  }
});

// ---------------------------------------------------------------------
// Koordinatör: denemeyi doğrudan girer (onaylı). Mevcut öğrencilerin geçmiş dönemleri
// "geçmiş aktarım" kaynağıyla girilir ve onay kuyruğuna düşmez.
// ---------------------------------------------------------------------
router.post('/ogrenciler/:id/denemeler', rolGerekli('KOORDINATOR'), async (req, res, next) => {
  const veri = dogrula(z.object({
    planDersiId: kimlik('Ders'), donemId: kimlik('Dönem'),
    harfNotu: harfNotu.nullable().optional(), sartliSonuc, gecmisAktarim: z.boolean().optional(),
  }), req, res);
  if (!veri) return;
  try {
    const sonuc = await prisma.$transaction(async (tx) => {
      const plan = await tx.planDersi.findUnique({ where: { id: veri.planDersiId }, include: { ders: true } });
      if (plan?.ogrenciId !== req.params.id) return { durum: 404, hata: 'Ders öğrencinin planında bulunamadı.' };
      if (plan.onayDurumu !== 'ONAYLANDI') return { durum: 409, hata: 'Önce ders seçimini onaylayın.' };
      if (['MUAF', 'CIKARILDI'].includes(plan.durum)) return { durum: 409, hata: 'Muaf veya çıkarılmış derse deneme girilemez.' };
      const donem = await tx.donem.findUnique({ where: { id: veri.donemId } });
      if (!donem) return { hata: 'Dönem bulunamadı.' };
      const notlar = await notAlanlari(veri.harfNotu, donem.id, tx, veri.sartliSonuc);
      if (notlar.hata) return notlar;

      const kaynak = veri.gecmisAktarim ? 'GECMIS_AKTARIM' : 'KOORDINATOR';
      const deneme = await tx.dersDenemesi.create({
        data: {
          planDersiId: plan.id, alinanDonemId: donem.id, ...notlar, kaynak, onayDurumu: 'ONAYLANDI',
          olusturanId: req.kullanici.id, onaylayanId: req.kullanici.id, onayTarihi: new Date(),
        },
      });
      const durum = await planDurumunuGuncelle(tx, plan.id);
      await islemKaydet({
        kullaniciId: req.kullanici.id, eylem: veri.gecmisAktarim ? 'GECMIS_DENEME_AKTARILDI' : 'DENEME_EKLENDI',
        varlik: 'DersDenemesi', varlikId: deneme.id,
        eskiDeger: durum ? { dersDurumu: durum.eski } : undefined,
        yeniDeger: { ders: plan.ders.kod, donem: donemYaz(donem), harfNotu: notlar.harfNotu, sonuc: notlar.sonuc, kaynak, dersDurumu: durum?.yeni },
        ipAdresi: req.ip,
      }, tx);
      return { deneme };
    });
    if (hataVarsaGonder(res, sonuc)) return;
    res.status(201).json({ deneme: sonuc.deneme });
  } catch (e) {
    if (e.code === 'P2002') return res.status(409).json({ hata: 'Bu ders bu dönem için zaten girilmiş.' });
    next(e);
  }
});

// Koordinatör dönem ders kaydını onaylar veya gerekçeyle reddeder
router.post('/denemeler/:id/karar', rolGerekli('KOORDINATOR'), async (req, res, next) => {
  const veri = dogrula(kararSemasi, req, res);
  if (!veri) return;
  const onay = veri.karar === 'ONAYLA';
  try {
    const sonuc = await prisma.$transaction(async (tx) => {
      const eski = await tx.dersDenemesi.findUnique({ where: { id: req.params.id }, include: { planDersi: { include: { ders: true } }, alinanDonem: true } });
      if (!eski) return { durum: 404, hata: 'Kayıt bulunamadı.' };
      if (eski.onayDurumu !== 'ONAY_BEKLIYOR') return { durum: 409, hata: 'Bu kayıt zaten sonuçlandırılmış.' };
      const yeni = await tx.dersDenemesi.update({
        where: { id: eski.id },
        data: onay
          ? { onayDurumu: 'ONAYLANDI', onaylayanId: req.kullanici.id, onayTarihi: new Date() }
          : { onayDurumu: 'REDDEDILDI', onaylayanId: req.kullanici.id, redGerekcesi: veri.gerekce },
      });
      const durum = onay ? await planDurumunuGuncelle(tx, eski.planDersiId) : null;
      await islemKaydet({
        kullaniciId: req.kullanici.id, eylem: onay ? 'DONEM_DERS_KAYDI_ONAYLANDI' : 'DONEM_DERS_KAYDI_REDDEDILDI',
        varlik: 'DersDenemesi', varlikId: eski.id,
        eskiDeger: { onayDurumu: eski.onayDurumu, dersDurumu: durum?.eski },
        yeniDeger: {
          ders: eski.planDersi.ders.kod, donem: donemYaz(eski.alinanDonem), onayDurumu: yeni.onayDurumu,
          redGerekcesi: yeni.redGerekcesi, dersDurumu: durum?.yeni,
        },
        ipAdresi: req.ip,
      }, tx);
      return { deneme: yeni, ogrenciId: eski.planDersi.ogrenciId };
    });
    if (hataVarsaGonder(res, sonuc)) return;
    await kurallariCalistir(sonuc.ogrenciId);
    res.json({ deneme: sonuc.deneme });
  } catch (e) {
    next(e);
  }
});

// Koordinatör onaylı denemenin notunu düzeltir (null: notu kaldırır). Düzeltme işlem kaydına eski ve yeni değerle yazılır.
router.post('/denemeler/:id/duzelt', rolGerekli('KOORDINATOR'), async (req, res, next) => {
  const veri = dogrula(z.object({ harfNotu: harfNotu.nullable(), sartliSonuc, gerekce }), req, res);
  if (!veri) return;
  try {
    const sonuc = await prisma.$transaction(async (tx) => {
      const eski = await tx.dersDenemesi.findUnique({ where: { id: req.params.id }, include: { planDersi: { include: { ders: true } } } });
      if (!eski) return { durum: 404, hata: 'Kayıt bulunamadı.' };
      if (eski.onayDurumu !== 'ONAYLANDI') return { durum: 409, hata: 'Yalnız onaylı kayıt düzeltilir; bekleyen kaydı onaylayın veya reddedin.' };
      const notlar = await notAlanlari(veri.harfNotu, eski.alinanDonemId, tx, veri.sartliSonuc);
      if (notlar.hata) return notlar;

      // S2: öğrencinin kaydına not ancak dönem transkriptiyle yazılır
      let transkriptBelgeId = eski.transkriptBelgeId;
      if (eski.kaynak === 'OGRENCI' && notlar.harfNotu && !transkriptBelgeId) {
        transkriptBelgeId = (await donemTranskripti(tx, eski.planDersi.ogrenciId, eski.alinanDonemId))?.id;
        if (!transkriptBelgeId) return { hata: 'Bu dönem için öğrencinin ÇAP/YDP transkripti yok; not transkriptsiz yazılamaz.' };
      }
      const yeni = await tx.dersDenemesi.update({ where: { id: eski.id }, data: { ...notlar, transkriptBelgeId } });
      const durum = await planDurumunuGuncelle(tx, eski.planDersiId);
      await islemKaydet({
        kullaniciId: req.kullanici.id, eylem: 'DENEME_DUZELTILDI', varlik: 'DersDenemesi', varlikId: eski.id,
        eskiDeger: { ders: eski.planDersi.ders.kod, harfNotu: eski.harfNotu, sonuc: eski.sonuc, dersDurumu: durum?.eski },
        yeniDeger: { ders: eski.planDersi.ders.kod, harfNotu: yeni.harfNotu, sonuc: yeni.sonuc, dersDurumu: durum?.yeni, gerekce: veri.gerekce },
        ipAdresi: req.ip,
      }, tx);
      return { deneme: yeni, ogrenciId: eski.planDersi.ogrenciId };
    });
    if (hataVarsaGonder(res, sonuc)) return;
    await kurallariCalistir(sonuc.ogrenciId);
    res.json({ deneme: sonuc.deneme });
  } catch (e) {
    next(e);
  }
});

// Koordinatör hatalı denemeyi gerekçesiyle iptal eder (silinmez, arşivde kalır)
router.post('/denemeler/:id/iptal', rolGerekli('KOORDINATOR'), async (req, res, next) => {
  const veri = dogrula(gerekceSemasi, req, res);
  if (!veri) return;
  try {
    const sonuc = await prisma.$transaction(async (tx) => {
      const eski = await tx.dersDenemesi.findUnique({ where: { id: req.params.id }, include: { planDersi: { include: { ders: true } } } });
      if (!eski) return { durum: 404, hata: 'Kayıt bulunamadı.' };
      if (!['ONAY_BEKLIYOR', 'ONAYLANDI'].includes(eski.onayDurumu)) return { durum: 409, hata: 'Bu kayıt zaten arşivde.' };
      const yeni = await tx.dersDenemesi.update({
        where: { id: eski.id }, data: { onayDurumu: 'IPTAL', iptalGerekcesi: veri.gerekce, iptalTarihi: new Date() },
      });
      const durum = await planDurumunuGuncelle(tx, eski.planDersiId);
      await islemKaydet({
        kullaniciId: req.kullanici.id, eylem: 'DENEME_IPTAL_EDILDI', varlik: 'DersDenemesi', varlikId: eski.id,
        eskiDeger: { ders: eski.planDersi.ders.kod, onayDurumu: eski.onayDurumu, harfNotu: eski.harfNotu, dersDurumu: durum?.eski },
        yeniDeger: { onayDurumu: 'IPTAL', gerekce: veri.gerekce, dersDurumu: durum?.yeni },
        ipAdresi: req.ip,
      }, tx);
      return { deneme: yeni, ogrenciId: eski.planDersi.ogrenciId };
    });
    if (hataVarsaGonder(res, sonuc)) return;
    await kurallariCalistir(sonuc.ogrenciId);
    res.json({ deneme: sonuc.deneme });
  } catch (e) {
    next(e);
  }
});

// ---------------------------------------------------------------------
// Öğrenci: dönem sonu notları. Transkript yüklenmeden onaya gönderilemez (S2).
// ---------------------------------------------------------------------
router.post('/not-girisleri', rolGerekli('OGRENCI'), async (req, res, next) => {
  const veri = dogrula(z.object({
    donemId: kimlik('Dönem'),
    notlar: z.array(z.object({ denemeId: kimlik('Ders'), harfNotu }), { required_error: 'Not girin.' }).min(1, 'En az bir dersin notunu girin.').max(30),
  }), req, res);
  if (!veri) return;
  try {
    const sonuc = await prisma.$transaction(async (tx) => {
      const ogrenci = await tx.ogrenci.findUnique({ where: { kullaniciId: req.kullanici.id } });
      const transkript = await donemTranskripti(tx, ogrenci.id, veri.donemId);
      if (!transkript) {
        return { hata: 'Önce bu dönemin ÇAP/YDP transkriptini yükleyin. Transkript yüklenmeden notlar onaya gönderilemez.' };
      }
      // Önce tüm notlar kontrol edilir, sonra yazılır (biri hatalıysa hiçbiri kaydedilmez)
      const denemeler = [];
      for (const n of veri.notlar) {
        const deneme = await tx.dersDenemesi.findUnique({ where: { id: n.denemeId }, include: { planDersi: { include: { ders: true } } } });
        if (deneme?.planDersi.ogrenciId !== ogrenci.id || deneme.alinanDonemId !== veri.donemId) {
          return { durum: 404, hata: 'Ders bu dönemki kayıtlarınızda bulunamadı.' };
        }
        if (deneme.onayDurumu !== 'ONAYLANDI') return { durum: 409, hata: `${deneme.planDersi.ders.kod}: dönem ders kaydı henüz onaylanmadı.` };
        if (deneme.harfNotu) return { durum: 409, hata: `${deneme.planDersi.ders.kod}: bu dersin notu zaten işlenmiş.` };
        if (!(await notSonucu(n.harfNotu, tx))) return { hata: `${n.harfNotu} geçerli bir harf notu değil.` };
        denemeler.push(deneme);
      }
      const girisler = [];
      for (const [i, n] of veri.notlar.entries()) {
        const deneme = denemeler[i];
        const giris = await tx.notGirisi.create({
          data: { denemeId: deneme.id, harfNotu: n.harfNotu, transkriptBelgeId: transkript.id, olusturanId: req.kullanici.id },
        });
        await islemKaydet({
          kullaniciId: req.kullanici.id, eylem: 'NOT_GIRILDI', varlik: 'NotGirisi', varlikId: giris.id,
          yeniDeger: { ders: deneme.planDersi.ders.kod, harfNotu: n.harfNotu, transkript: transkript.orijinalAd, onayDurumu: 'ONAY_BEKLIYOR' },
          ipAdresi: req.ip,
        }, tx);
        girisler.push(giris);
      }
      return { girisler };
    });
    if (hataVarsaGonder(res, sonuc)) return;
    res.status(201).json({ girisler: sonuc.girisler });
  } catch (e) {
    if (e.code === 'P2002') return res.status(409).json({ hata: 'Bu ders için onay bekleyen bir not girişiniz var.' });
    next(e);
  }
});

// Koordinatör notu transkriptle karşılaştırıp onaylar (not denemeye yazılır) veya gerekçeyle reddeder
router.post('/not-girisleri/:id/karar', rolGerekli('KOORDINATOR'), async (req, res, next) => {
  const veri = dogrula(notKararSemasi, req, res);
  if (!veri) return;
  const onay = veri.karar === 'ONAYLA';
  try {
    const sonuc = await prisma.$transaction(async (tx) => {
      const giris = await tx.notGirisi.findUnique({
        where: { id: req.params.id },
        include: { transkriptBelge: true, deneme: { include: { planDersi: { include: { ders: true } } } } },
      });
      if (!giris) return { durum: 404, hata: 'Kayıt bulunamadı.' };
      if (giris.onayDurumu !== 'ONAY_BEKLIYOR') return { durum: 409, hata: 'Bu kayıt zaten sonuçlandırılmış.' };
      const ders = giris.deneme.planDersi.ders.kod;

      if (!onay) {
        await tx.notGirisi.update({
          where: { id: giris.id }, data: { onayDurumu: 'REDDEDILDI', onaylayanId: req.kullanici.id, redGerekcesi: veri.gerekce },
        });
        await islemKaydet({
          kullaniciId: req.kullanici.id, eylem: 'NOT_REDDEDILDI', varlik: 'NotGirisi', varlikId: giris.id,
          eskiDeger: { onayDurumu: 'ONAY_BEKLIYOR' }, yeniDeger: { ders, harfNotu: giris.harfNotu, onayDurumu: 'REDDEDILDI', redGerekcesi: veri.gerekce },
          ipAdresi: req.ip,
        }, tx);
        return {};
      }

      if (['REDDEDILDI', 'IPTAL'].includes(giris.transkriptBelge.onayDurumu)) {
        return { durum: 409, hata: 'Notun dayandığı transkript reddedilmiş; not onaylanamaz.' };
      }
      if (giris.deneme.onayDurumu !== 'ONAYLANDI' || giris.deneme.harfNotu) {
        return { durum: 409, hata: 'Ders kaydı değişmiş; notu reddedip öğrenciden yeniden girmesini isteyin.' };
      }
      const notlar = await notAlanlari(giris.harfNotu, giris.deneme.alinanDonemId, tx, veri.sartliSonuc);
      if (notlar.hata) return notlar;
      await tx.notGirisi.update({
        where: { id: giris.id }, data: { onayDurumu: 'ONAYLANDI', onaylayanId: req.kullanici.id, onayTarihi: new Date() },
      });
      await tx.dersDenemesi.update({ where: { id: giris.denemeId }, data: { ...notlar, transkriptBelgeId: giris.transkriptBelgeId } });
      const durum = await planDurumunuGuncelle(tx, giris.deneme.planDersiId);
      await islemKaydet({
        kullaniciId: req.kullanici.id, eylem: 'NOT_ONAYLANDI', varlik: 'NotGirisi', varlikId: giris.id,
        eskiDeger: { onayDurumu: 'ONAY_BEKLIYOR', sonuc: giris.deneme.sonuc, dersDurumu: durum?.eski },
        yeniDeger: { ders, harfNotu: notlar.harfNotu, sonuc: notlar.sonuc, onayDurumu: 'ONAYLANDI', dersDurumu: durum?.yeni },
        ipAdresi: req.ip,
      }, tx);
      return { ogrenciId: giris.deneme.planDersi.ogrenciId };
    });
    if (hataVarsaGonder(res, sonuc)) return;
    if (sonuc.ogrenciId) await kurallariCalistir(sonuc.ogrenciId);
    res.json({ tamam: true });
  } catch (e) {
    next(e);
  }
});

export default router;
