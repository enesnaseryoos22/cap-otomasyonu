import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../lib/prisma.js';
import { islemKaydet } from '../lib/islemKaydi.js';
import { girisGerekli, rolGerekli } from '../middleware/kimlik.js';
import { dogrula } from '../lib/istek.js';
import { IMZALAR, TEKNIK_UST_SINIR_MB } from '../lib/dosyaKontrolu.js';

// Yönerge kuralları (sürümlü ayarlar). Değerler koda gömülmez; koordinatör yeni sürüm ekler.
// Eski sürüm silinmez ve değişmez. Uyarılar hesaplandıkları sürümü saklar, bu yüzden
// geçmiş kontroller yeni değerle yeniden yazılmaz.
const router = Router();
router.use(girisGerekli);

// Seçenekli metin ayarları
const SECENEKLER = {
  'not.tekrar_gecerli_deneme': ['SON', 'EN_YUKSEK'],
  'not.ortalama_agirlik': ['AKTS'],
};

// Türkiye saatine göre bugünün tarihi (YYYY-MM-DD)
const bugun = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Istanbul' }).format(new Date());

// Metin olarak girilen değeri, mevcut değerin biçimine göre çözer. Hatalıysa { hata } döner.
// Sayı: "2,72" veya "2.72". Liste: virgülle ayrılır. Harf katsayıları: "AA=4; BA=3,5" (satır veya ; ile ayrılır).
function degerCoz(anahtar, metin, ornek) {
  const sayi = (m) => {
    const n = Number(String(m).trim().replace(',', '.'));
    return String(m).trim() !== '' && Number.isFinite(n) ? n : null;
  };
  const gano = anahtar.includes('gano') || anahtar === 'not.harf_katsayilari';

  if (typeof ornek === 'number') {
    const n = sayi(metin);
    if (n === null) return { hata: 'Değer bir sayı olmalı.' };
    if (gano && (n < 0 || n > 4)) return { hata: 'Not ortalaması 0 ile 4 arasında olmalı.' };
    if (!gano && (!Number.isInteger(n) || n < 1)) return { hata: 'Değer pozitif bir tam sayı olmalı.' };
    if (anahtar === 'dosya.max_mb' && n > TEKNIK_UST_SINIR_MB) return { hata: `Dosya sınırı en çok ${TEKNIK_UST_SINIR_MB} MB olabilir.` };
    return { deger: n };
  }

  if (Array.isArray(ornek)) {
    const liste = [...new Set(String(metin).split(',').map((p) => p.trim()).filter(Boolean))];
    if (!liste.length) return { hata: 'En az bir değer girin.' };
    if (anahtar === 'dosya.izinli_turler') {
      const bilinen = IMZALAR.map((t) => t.mime);
      const bilinmeyen = liste.find((t) => !bilinen.includes(t));
      if (bilinmeyen) return { hata: `Desteklenen türler: ${bilinen.join(', ')}` };
    }
    return { deger: liste };
  }

  if (ornek && typeof ornek === 'object') {
    const deger = {};
    for (const parca of String(metin).split(/[;\n]/).map((p) => p.trim()).filter(Boolean)) {
      const [harf, d] = parca.split('=').map((p) => p?.trim());
      const n = sayi(d ?? '');
      if (!/^[A-Z]{1,2}$/.test(harf ?? '') || n === null || n < 0 || n > 4) {
        return { hata: `"${parca}" anlaşılamadı. Örnek: AA=4; BA=3,5` };
      }
      deger[harf] = n;
    }
    if (!Object.keys(deger).length) return { hata: 'En az bir harf notu girin.' };
    return { deger };
  }

  const m = String(metin).trim();
  if (SECENEKLER[anahtar] && !SECENEKLER[anahtar].includes(m)) return { hata: `Seçenekler: ${SECENEKLER[anahtar].join(', ')}` };
  if (!m) return { hata: 'Değer girin.' };
  return { deger: m };
}

// Tüm ayarlar: her anahtarın geçerli sürümü ve sürüm geçmişi (en yeni üstte)
router.get('/kural-ayarlari', rolGerekli('KOORDINATOR', 'BOLUM_BASKANI'), async (req, res) => {
  const satirlar = await prisma.kuralAyari.findMany({
    orderBy: [{ anahtar: 'asc' }, { gecerlilikBaslangic: 'desc' }],
    select: {
      id: true, anahtar: true, deger: true, aciklama: true, dayanak: true, gecerlilikBaslangic: true, olusturma: true,
      giren: { select: { eposta: true } },
      _count: { select: { uyarilar: true } }, // bu sürümle hesaplanmış uyarı sayısı
    },
  });
  const simdi = new Date();
  const gruplar = new Map();
  for (const s of satirlar) {
    if (!gruplar.has(s.anahtar)) gruplar.set(s.anahtar, { anahtar: s.anahtar, aciklama: s.aciklama, secenekler: SECENEKLER[s.anahtar] ?? null, surumler: [] });
    const g = gruplar.get(s.anahtar);
    const ileride = s.gecerlilikBaslangic > simdi;
    const gecerli = !ileride && !g.surumler.some((x) => x.gecerli);
    g.surumler.push({ ...s, uyariSayisi: s._count.uyarilar, _count: undefined, ileride, gecerli });
  }
  res.json({ ayarlar: [...gruplar.values()], bugun: bugun() });
});

const yeniSurumSemasi = z.object({
  anahtar: z.string().min(1),
  deger: z.string({ required_error: 'Değer girin.' }).max(1000),
  dayanak: z.string({ required_error: 'Dayanak maddesini yazın.' }).trim()
    .min(3, 'Dayanak maddesini yazın (ör. ÇAP Yön. Md. 9/1-e).').max(200),
  gecerlilikBaslangic: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Geçerlilik tarihini seçin.').optional(),
});

// Koordinatör bir ayarın yeni sürümünü ekler. Eski sürüm olduğu gibi kalır.
// Geçmiş tarihli sürüm eklenemez: geçmişteki kontroller o günün değeriyle yapılmıştır.
router.post('/kural-ayarlari', rolGerekli('KOORDINATOR'), async (req, res, next) => {
  const veri = dogrula(yeniSurumSemasi, req, res);
  if (!veri) return;
  const tarih = veri.gecerlilikBaslangic ?? bugun();
  if (tarih < bugun()) return res.status(400).json({ hata: 'Geçmiş tarihli sürüm eklenemez; geçmiş kontroller yeniden yazılmaz.' });
  // Bugün geçerli olacaksa şu an başlar; ileri tarihliyse o günün başında (Türkiye saati)
  const baslangic = tarih === bugun() ? new Date() : new Date(`${tarih}T00:00:00+03:00`);

  try {
    const simdiki = await prisma.kuralAyari.findFirst({
      where: { anahtar: veri.anahtar, gecerlilikBaslangic: { lte: baslangic } },
      orderBy: { gecerlilikBaslangic: 'desc' },
    });
    if (!simdiki) return res.status(404).json({ hata: 'Ayar bulunamadı.' });
    const cozum = degerCoz(veri.anahtar, veri.deger, simdiki.deger);
    if (cozum.hata) return res.status(400).json({ hata: cozum.hata });
    if (JSON.stringify(cozum.deger) === JSON.stringify(simdiki.deger)) {
      return res.status(400).json({ hata: 'Yeni değer, o tarihte geçerli olan değerle aynı.' });
    }

    const surum = await prisma.$transaction(async (tx) => {
      const yeni = await tx.kuralAyari.create({
        data: {
          anahtar: veri.anahtar, deger: cozum.deger, aciklama: simdiki.aciklama, dayanak: veri.dayanak,
          gecerlilikBaslangic: baslangic, girenId: req.kullanici.id,
        },
      });
      await islemKaydet({
        kullaniciId: req.kullanici.id, eylem: 'KURAL_AYARI_SURUMU_EKLENDI', varlik: 'KuralAyari', varlikId: yeni.id,
        eskiDeger: { anahtar: simdiki.anahtar, deger: simdiki.deger, dayanak: simdiki.dayanak, surumId: simdiki.id },
        yeniDeger: { anahtar: yeni.anahtar, deger: yeni.deger, dayanak: yeni.dayanak, gecerlilikBaslangic: yeni.gecerlilikBaslangic },
        ipAdresi: req.ip,
      }, tx);
      return yeni;
    });
    res.status(201).json({ surum });
  } catch (e) {
    if (e.code === 'P2002') return res.status(409).json({ hata: 'Bu tarihte başlayan bir sürüm zaten var.' });
    next(e);
  }
});

export default router;
