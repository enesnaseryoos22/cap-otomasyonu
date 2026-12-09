import { Router } from 'express';
import multer from 'multer';
import { z } from 'zod';
import { prisma } from '../lib/prisma.js';
import { islemKaydet } from '../lib/islemKaydi.js';
import { dogrula, kimlik } from '../lib/istek.js';
import { csvCoz, CsvHatasi } from '../lib/csv.js';
import { girisGerekli, rolGerekli } from '../middleware/kimlik.js';
import { ogrenciEklemeSemasi } from '../validation/ogrenci.js';
import { kurallariCalistir } from '../services/kuralMotoru.js';
import { AktarimHatasi, donemBulVeyaEkle, donemCoz, gecmisDersAktar } from '../services/aktarim.js';

// Mevcut öğrencilerin verisinin sisteme alınması (yalnız koordinatör):
//  - tek tek: öğrenci kartından geçmiş dönem dersi ve notu
//  - toplu: öğrenci listesi ve geçmiş ders/not listesi CSV dosyasıyla
// Öğrenci numarası benzersiz anahtardır: kayıtlı öğrenci ve zaten girilmiş ders/dönem atlanır,
// dosya tekrar yüklense de kayıt çoğalmaz.
const router = Router();
router.use(girisGerekli);
const koordinator = rolGerekli('KOORDINATOR');

const harfNotuMetni = (h) => String(h ?? '').trim().toLocaleUpperCase('tr');

// Şartlı harfin (ör. DC) sonucu: CSV'de "Geçti" / "Kaldı" yazılır. Boşsa undefined.
function sartliSonucCoz(metin) {
  const m = harfNotuMetni(metin).normalize('NFD').replace(/\p{M}/gu, ''); // "Geçti", "gecti" → GECTI
  if (!m) return undefined;
  if (['GECTI', 'KALDI'].includes(m)) return m;
  throw new AktarimHatasi(`Sonuç anlaşılamadı: "${metin}" (Geçti veya Kaldı yazın).`);
}

// ---------------------------------------------------------------------
// Tek ders: öğrenci kartındaki "Geçmiş Ders Aktar"
// ---------------------------------------------------------------------
router.post('/ogrenciler/:id/gecmis-ders', koordinator, async (req, res, next) => {
  const veri = dogrula(z.object({
    dersId: kimlik('Ders'),
    donem: z.string().optional(),
    harfNotu: z.string().max(5).optional(),
    sartliSonuc: z.enum(['GECTI', 'KALDI']).optional(),
  }), req, res);
  if (!veri) return;
  try {
    const sonuc = await prisma.$transaction(async (tx) => {
      const ogrenci = kimlik('Öğrenci').safeParse(req.params.id).success && await tx.ogrenci.findUnique({ where: { id: req.params.id } });
      if (!ogrenci) return { durum: 404, hata: 'Öğrenci bulunamadı.' };
      const ders = await tx.ders.findFirst({ where: { id: veri.dersId, aktif: true } });
      if (!ders) return { hata: 'Ders katalogda bulunamadı.' };
      const harfNotu = harfNotuMetni(veri.harfNotu);
      const donem = veri.donem && harfNotu !== 'MUAF' ? await donemBulVeyaEkle(tx, veri.donem) : null;
      const kayit = await gecmisDersAktar(tx, req, { ogrenci, ders, donem, harfNotu, sartliSonuc: veri.sartliSonuc, kaynak: 'GECMIS_AKTARIM' });
      if (kayit.atlandi) return { durum: 409, hata: 'Bu ders bu dönem için zaten girilmiş.' };
      return { ogrenciId: ogrenci.id };
    });
    if (sonuc.hata) return res.status(sonuc.durum ?? 400).json({ hata: sonuc.hata });
    await kurallariCalistir(sonuc.ogrenciId);
    res.status(201).json({ tamam: true });
  } catch (e) {
    if (e instanceof AktarimHatasi) return res.status(400).json({ hata: e.message });
    next(e);
  }
});

// ---------------------------------------------------------------------
// CSV ile toplu aktarım. Önce önizleme (hiçbir şey yazılmaz), sonra "uygula".
// Tüm satırlar tek işlemde yazılır: bir satır bile hatalıysa hiçbir satır yazılmaz.
// ---------------------------------------------------------------------
const csvYukleyici = multer({ storage: multer.memoryStorage(), limits: { fileSize: 1024 * 1024, files: 1, fields: 5 } });

function csvDosyasi(req, res, next) {
  csvYukleyici.single('dosya')(req, res, (err) => {
    if (err?.code === 'LIMIT_FILE_SIZE') return res.status(413).json({ hata: 'CSV dosyası en çok 1 MB olabilir.' });
    if (err || !req.file) return res.status(400).json({ hata: 'CSV dosyası seçin.' });
    if (!/\.(csv|txt)$/i.test(req.file.originalname)) return res.status(400).json({ hata: 'Dosya .csv uzantılı olmalı.' });
    next();
  });
}

const GERI_AL = Symbol('geri al');

// Satırları sırayla işler. Önizlemede ve hata varsa işlem geri alınır, böylece önizleme
// gerçek aktarımla aynı kontrollerden geçer.
async function topluAktar(req, res, next, { tur, zorunlu, satirIsle }) {
  try {
    const satirlar = csvCoz(req.file.buffer, zorunlu);
    const uygula = req.body?.uygula === 'true';
    const sonuclar = [];
    try {
      await prisma.$transaction(async (tx) => {
        const gorulen = new Set(); // dosya içindeki tekrarlar
        for (const s of satirlar) {
          try {
            const r = await satirIsle(tx, s.alanlar, gorulen);
            sonuclar.push({ satir: s.no, durum: r.atlandi ? 'ATLANDI' : 'TAMAM', mesaj: r.mesaj ?? '', ogrenciId: r.ogrenciId });
          } catch (e) {
            if (!(e instanceof AktarimHatasi)) throw e;
            sonuclar.push({ satir: s.no, durum: 'HATA', mesaj: e.message });
          }
        }
        if (!uygula || sonuclar.some((r) => r.durum === 'HATA')) throw GERI_AL;
        await islemKaydet({
          kullaniciId: req.kullanici.id, eylem: 'CSV_AKTARIMI', varlik: tur,
          yeniDeger: { dosya: req.file.originalname, satir: satirlar.length, eklenen: sonuclar.filter((r) => r.durum === 'TAMAM').length },
          ipAdresi: req.ip,
        }, tx);
      }, { timeout: 120_000, maxWait: 10_000 });
    } catch (e) {
      if (e !== GERI_AL) throw e;
    }
    const uygulandi = uygula && !sonuclar.some((r) => r.durum === 'HATA');
    if (uygulandi) {
      for (const id of new Set(sonuclar.map((r) => r.ogrenciId).filter(Boolean))) await kurallariCalistir(id);
    }
    const say = (d) => sonuclar.filter((r) => r.durum === d).length;
    res.json({
      uygulandi,
      ozet: { toplam: sonuclar.length, tamam: say('TAMAM'), atlandi: say('ATLANDI'), hata: say('HATA') },
      satirlar: sonuclar.map(({ ogrenciId, ...r }) => r),
    });
  } catch (e) {
    if (e instanceof CsvHatasi) return res.status(400).json({ hata: e.message });
    next(e);
  }
}

// Öğrenci listesi: ogrenci_no; ad_soyad; eposta; program; anadal_bolum; kabul_donemi; [cap_ogrenci_no]
const PROGRAMLAR = { CAP: 'CAP', 'ÇAP': 'CAP', 'ÇİFT ANADAL': 'CAP', YDP: 'YDP', YANDAL: 'YDP', 'YAN DAL': 'YDP' };
const ogrenciAlanlari = ogrenciEklemeSemasi.omit({ anadalBolumId: true, kabulDonemId: true });

router.post('/aktarim/ogrenciler', koordinator, csvDosyasi, (req, res, next) => topluAktar(req, res, next, {
  tur: 'Ogrenci',
  zorunlu: ['ogrenci_no', 'ad_soyad', 'eposta', 'program', 'anadal_bolum', 'kabul_donemi'],
  satirIsle: async (tx, a, gorulen) => {
    const alanlar = ogrenciAlanlari.safeParse({
      ogrenciNo: a.ogrenci_no, adSoyad: a.ad_soyad, eposta: a.eposta,
      programTuru: PROGRAMLAR[a.program.toLocaleUpperCase('tr')] ?? a.program, capOgrenciNo: a.cap_ogrenci_no ?? '',
    });
    if (!alanlar.success) throw new AktarimHatasi(alanlar.error.issues[0].message);
    const o = alanlar.data;

    for (const [ad, deger] of [['Öğrenci no', o.ogrenciNo], ['E-posta', o.eposta], ['ÇAP/YDP no', o.capOgrenciNo]]) {
      if (!deger) continue;
      if (gorulen.has(`${ad}:${deger}`)) throw new AktarimHatasi(`${ad} dosyada iki kez geçiyor: ${deger}.`);
      gorulen.add(`${ad}:${deger}`);
    }

    // Öğrenci no benzersiz anahtar: kayıtlı öğrenci atlanır (bilgileri değiştirilmez)
    const mevcut = await tx.ogrenci.findUnique({ where: { ogrenciNo: o.ogrenciNo } });
    if (mevcut) return { atlandi: true, mesaj: `Zaten kayıtlı (${mevcut.adSoyad}); değiştirilmedi.` };
    if (await tx.ogrenci.findUnique({ where: { eposta: o.eposta } })) throw new AktarimHatasi(`E-posta başka bir öğrenciye kayıtlı: ${o.eposta}.`);
    if (o.capOgrenciNo && await tx.ogrenci.findUnique({ where: { capOgrenciNo: o.capOgrenciNo } })) {
      throw new AktarimHatasi(`ÇAP/YDP no başka bir öğrenciye kayıtlı: ${o.capOgrenciNo}.`);
    }
    const bolumKodu = a.anadal_bolum.toLocaleUpperCase('tr');
    const bolum = await tx.bolum.findFirst({ where: { aktif: true, OR: [{ kod: bolumKodu }, { ad: { equals: a.anadal_bolum, mode: 'insensitive' } }] } });
    if (!bolum) throw new AktarimHatasi(`Anadal bölümü bulunamadı: "${a.anadal_bolum}" (bölüm kodu yazın, ör. EEM).`);
    const donem = await donemBulVeyaEkle(tx, a.kabul_donemi);

    const yeni = await tx.ogrenci.create({ data: { ...o, anadalBolumId: bolum.id, kabulDonemId: donem.id, kaynak: 'CSV_AKTARIM' } });
    await islemKaydet({
      kullaniciId: req.kullanici.id, eylem: 'OGRENCI_EKLENDI', varlik: 'Ogrenci', varlikId: yeni.id,
      yeniDeger: { ...o, anadalBolum: bolum.kod, kabulDonemi: `${donem.akademikYil} ${donem.tur}`, kaynak: 'CSV_AKTARIM' }, ipAdresi: req.ip,
    }, tx);
    return { mesaj: `${o.adSoyad} (${bolum.kod}, ${o.programTuru === 'CAP' ? 'ÇAP' : 'Yandal'})` };
  },
}));

// Geçmiş ders ve not listesi: ogrenci_no; ders_kodu; donem; harf_notu (boş: not yok, MUAF: muaf);
// isteğe bağlı sonuc sütunu: şartlı harflerde (ör. DC) transkriptteki sonuç (Geçti / Kaldı)
router.post('/aktarim/dersler', koordinator, csvDosyasi, (req, res, next) => topluAktar(req, res, next, {
  tur: 'DersDenemesi',
  zorunlu: ['ogrenci_no', 'ders_kodu', 'donem', 'harf_notu'],
  satirIsle: async (tx, a, gorulen) => {
    const harfNotu = harfNotuMetni(a.harf_notu);
    const muaf = harfNotu === 'MUAF';
    if (!muaf && !donemCoz(a.donem)) throw new AktarimHatasi(`Dönem anlaşılamadı: "${a.donem}" (örnek: 2024-2025 Güz).`);
    const anahtar = `${a.ogrenci_no}|${a.ders_kodu}|${muaf ? 'MUAF' : JSON.stringify(donemCoz(a.donem))}`;
    if (gorulen.has(anahtar)) throw new AktarimHatasi('Bu satır dosyada iki kez geçiyor.');
    gorulen.add(anahtar);

    const ogrenci = await tx.ogrenci.findUnique({ where: { ogrenciNo: a.ogrenci_no } });
    if (!ogrenci) throw new AktarimHatasi(`Öğrenci bulunamadı: ${a.ogrenci_no} (önce öğrenci listesini aktarın).`);
    const ders = await tx.ders.findFirst({ where: { kod: a.ders_kodu, aktif: true } });
    if (!ders) throw new AktarimHatasi(`Ders katalogda bulunamadı: ${a.ders_kodu}.`);
    const donem = muaf ? null : await donemBulVeyaEkle(tx, a.donem);

    const sartliSonuc = sartliSonucCoz(a.sonuc);
    const kayit = await gecmisDersAktar(tx, req, { ogrenci, ders, donem, harfNotu, sartliSonuc, kaynak: 'CSV_AKTARIM' });
    if (kayit.atlandi) return { atlandi: true, mesaj: 'Zaten girilmiş; atlandı.' };
    return { ogrenciId: ogrenci.id, mesaj: `${ogrenci.adSoyad}: ${ders.kod} ${ders.ad} · ${muaf ? 'muaf' : harfNotu || 'not yok'}` };
  },
}));

export default router;
