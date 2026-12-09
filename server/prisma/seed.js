// Örnek (sentetik) veri. Gerçek öğrenci verisi kullanılmaz.
// Çalıştırma: npm run db:seed  (veri zaten varsa atlanır)
import 'dotenv/config';
import { readFileSync } from 'node:fs';
import argon2 from 'argon2';
import { PrismaClient } from '@prisma/client';
import { sifreSorunu } from '../src/lib/sifreKurali.js';

const prisma = new PrismaClient();

function csvOku(dosya) {
  const metin = readFileSync(new URL(`./veri/${dosya}`, import.meta.url), 'utf8').replace(/^﻿/, '');
  const [baslik, ...satirlar] = metin.trim().split(/\r?\n/);
  const alanlar = baslik.split(';');
  return satirlar.map((s) => Object.fromEntries(s.split(';').map((d, i) => [alanlar[i], d.trim()])));
}

// --- Kural ayarları (docs/PROJE-NOTLARI.md §3). Değerler yönergeden; koordinatör sonradan yeni sürüm ekler. ---
const capYonergesi = new Date('2026-06-02T00:00:00+03:00');
const ydpYonergesi = new Date('2023-10-26T00:00:00+03:00');
const duzeltme = new Date('2026-12-09T00:00:00+03:00');
const sinavYonetmeligi = 'SÜ Ön Lisans ve Lisans Eğitim-Öğretim ve Sınav Yön. (RG 07.05.2023)';
const AYARLAR = [
    ['cap.anadal_gano_esik', 2.72, 'ÇAP: anadal GANO alt eşiği', 'ÇAP Yön. Md. 9/1-e, 8/1-c', capYonergesi],
    ['cap.anadal_gano_alt_sinir', 2.5, 'ÇAP: bir defaya mahsus düşülebilecek alt sınır', 'ÇAP Yön. Md. 9/1-e', capYonergesi],
    ['cap.ders_almama_donem', 2, 'ÇAP: üst üste ders almama sınırı (dönem)', 'ÇAP Yön. Md. 9/1-d', capYonergesi],
    ['cap.azami_sure_yil_4yillik', 7, 'ÇAP: 4 yıllık programda azami süre (yıl)', 'ÇAP Yön. Md. 8/1-d; 2547/44-c', capYonergesi],
    ['cap.azami_sure_uyari_donem', 2, 'ÇAP: azami süre dolmadan önce uyarı (son dönem sayısı)', 'Tasarım kararı', capYonergesi],
    ['ydp.min_akts', 30, 'YDP: ders planında en az AKTS', 'YDP Yön. Md. 5/1-g', ydpYonergesi],
    ['ydp.min_ders', 6, 'YDP: ders planında en az ders sayısı', 'YDP Yön. Md. 5/1-g', ydpYonergesi],
    ['ydp.anadal_gano_esik', 2.3, 'YDP: anadal GANO alt eşiği', 'YDP Yön. Md. 7/5', ydpYonergesi],
    ['ydp.gano_esik', 2.0, 'YDP: yandal ortalaması alt eşiği', 'YDP Yön. Md. 7/6, 7/8', ydpYonergesi],
    ['ydp.gano_esik_donem', 2, 'YDP: eşik altında üst üste dönem sınırı', 'YDP Yön. Md. 7/6', ydpYonergesi],
    ['ydp.ders_almama_donem', 2, 'YDP: üst üste ders almama sınırı (dönem)', 'YDP Yön. Md. 7/4', ydpYonergesi],
    ['ydp.ek_sure_yariyil', 2, 'YDP: anadal mezuniyetinden sonra ek süre (yarıyıl)', 'YDP Yön. Md. 7/9', ydpYonergesi],
    ['not.harf_katsayilari', { AA: 4.0, BA: 3.5, BB: 3.0, CB: 2.5, CC: 2.0, DC: 1.5, DD: 1.0, FD: 0.5, FF: 0.0, F: 0.0, G: 0.0, K: 0.0 },
      'Harf notu katsayıları', 'Selçuk Üniversitesi not sistemi sayfası (selcuk.edu.tr)', capYonergesi],
    ['not.ortalamaya_girmeyen_harfler', ['G', 'K'], 'Ortalamaya girmeyen harfler: G (Geçti) ve K (Kaldı), notsuz dersler (ör. staj)',
      'Selçuk Üniversitesi not sistemi sayfası; tasarım kararı', capYonergesi],
    ['not.tekrar_gecerli_deneme', 'SON', 'Tekrarlanan derste ortalamaya giren deneme (teyit edilecek)', 'Sınav Yönetmeliği', capYonergesi],
    ['not.ortalama_agirlik', 'AKTS', 'Ortalama hesabında ağırlık', 'Tasarım kararı', capYonergesi],
    ['dosya.izinli_turler', ['application/pdf', 'image/jpeg', 'image/png'], 'Yüklenebilecek dosya türleri', 'Tasarım kararı', capYonergesi],
    ['dosya.max_mb', 10, 'En büyük dosya boyutu (MB)', 'Tasarım kararı', capYonergesi],
    ['not.basarisiz_harfler', ['FD', 'FF', 'F', 'K'], 'Başarısız sayılan harf notları (diğerleri geçer)',
      'Selçuk Üniversitesi not sistemi sayfası; koordinatöre teyit ettirilecek', capYonergesi],
    ['not.sartli_harfler', ['DC'], 'Şartlı geçer harf notları: dönem ortalaması (YANO) 2,50 ve üzerindeyse geçer, değilse kalır. Sonucu koordinatör transkripte bakarak seçer.',
      sinavYonetmeligi, duzeltme],
];

// Sonradan eklenen yeni sürümler. Eski sürüm silinmez, geçmişte kalır.
// 9 Aralık 2026: harf notları, Selçuk Üniversitesi Ön Lisans ve Lisans Eğitim-Öğretim ve Sınav Yönetmeliği'ne
// (RG 07.05.2023) göre düzeltildi. Yönetmelikte DD ve FD yoktur; DC şartlı geçerdir (Md. 13/3-b, 15/1).
const SURUMLER = [
  // Yönerge ile YÖK Yönetmeliği farklı; koordinatör e-postası: çelişkide yönerge esas alınır.
  // Yönerge ilk düşüş için alt sınır koymaz: 0 = sınır yok. YÖK yorumu için koordinatör 2,50 girer.
  ['cap.anadal_gano_alt_sinir', 0, 'ÇAP: ilk düşüşte kayıt silme sebebi olan alt sınır (0: sınır yok, yönergeye göre)', 'ÇAP Yön. Md. 9/1-e', duzeltme],
  ['not.harf_katsayilari', { AA: 4.0, BA: 3.5, BB: 3.0, CB: 2.5, CC: 2.0, DC: 1.5, FF: 0.0, F: 0.0, G: 0.0, K: 0.0 },
    'Harf notu katsayıları (G ve K kredisiz dersler içindir, ortalamaya girmez)', `${sinavYonetmeligi} Md. 13/2`, duzeltme],
  ['not.basarisiz_harfler', ['FF', 'F', 'K'], 'Başarısız sayılan harf notları (DC şartlıdır, ayrı ayardadır)', `${sinavYonetmeligi} Md. 13/3, 15/1`, duzeltme],
  ['not.ortalamaya_girmeyen_harfler', ['G', 'K'], 'Ortalamaya girmeyen harfler: G (Geçer) ve K (Kalır), kredisiz dersler', `${sinavYonetmeligi} Md. 13/2-3`, duzeltme],
  ['not.tekrar_gecerli_deneme', 'SON', 'Tekrarlanan derste ortalamaya giren deneme', `${sinavYonetmeligi} Md. 14/2`, duzeltme],
];

// Eksik ayar anahtarlarını ekler. Mevcut veritabanında da (canlı ortam dahil) çalışır; var olan
// sürümlere dokunmaz. Böylece sonradan eklenen bir kural ayarı her ortama gelir.
async function ayarlariTamamla(koordinatorId) {
  const mevcut = new Set((await prisma.kuralAyari.findMany({ select: { anahtar: true } })).map((a) => a.anahtar));
  for (const [anahtar, deger, aciklama, dayanak, gecerlilikBaslangic] of AYARLAR) {
    if (mevcut.has(anahtar)) continue;
    await prisma.kuralAyari.create({
      data: { anahtar, deger, aciklama, dayanak, gecerlilikBaslangic, girenId: koordinatorId },
    });
    console.log(`Kural ayarı eklendi: ${anahtar}`);
  }
  for (const [anahtar, deger, aciklama, dayanak, gecerlilikBaslangic] of SURUMLER) {
    const varMi = await prisma.kuralAyari.findUnique({ where: { anahtar_gecerlilikBaslangic: { anahtar, gecerlilikBaslangic } } });
    if (varMi) continue;
    await prisma.kuralAyari.create({
      data: { anahtar, deger, aciklama, dayanak, gecerlilikBaslangic, girenId: koordinatorId },
    });
    console.log(`Kural ayarının yeni sürümü eklendi: ${anahtar}`);
  }
}

// Deneme hesaplarının şifresi .env'deki DEMO_SIFRE'dir. Depo herkese açık olduğu için kodda şifre yoktur.
async function demoSifreOzeti() {
  const sifre = process.env.DEMO_SIFRE;
  if (!sifre) throw new Error('DEMO_SIFRE tanımlı değil (.env).');
  const sorun = sifreSorunu(sifre);
  if (sorun) throw new Error(`DEMO_SIFRE şifre kurallarına uymuyor: ${sorun}`);
  return argon2.hash(sifre);
}

// Yan dalı tamamlamış ve anadaldan mezun olmuş YDP öğrencisi (sertifika uyarısı ve kararı için).
// Öğrenci yoksa eklenir; mevcut veritabanında da (canlı ortam dahil) çalışır.
async function yandalMezunuEkle(koordinatorId) {
  const ogrenciNo = '214302005';
  if (await prisma.ogrenci.findUnique({ where: { ogrenciNo } })) return;

  const donem = (yilTur) => {
    const [akademikYil, tur] = yilTur.split(' ');
    return prisma.donem.upsert({ where: { akademikYil_tur: { akademikYil, tur } }, update: {}, create: { akademikYil, tur } });
  };
  const mak = await prisma.bolum.findUniqueOrThrow({ where: { kod: 'MAK' } });
  const hesap = await prisma.kullanici.create({
    data: { eposta: 'ogrenci5@ornek.edu.tr', rol: 'OGRENCI', sifreHash: await demoSifreOzeti() },
  });
  const elif = await prisma.ogrenci.create({
    data: {
      ogrenciNo, adSoyad: 'Elif Şahin', eposta: 'ogrenci5@ornek.edu.tr', programTuru: 'YDP', capOgrenciNo: 'Y24001',
      anadalBolumId: mak.id, kabulDonemId: (await donem('2024-2025 GUZ')).id,
      anadalMezuniyetDonemId: (await donem('2025-2026 BAHAR')).id,
      kaynak: 'GECMIS_AKTARIM', kullaniciId: hesap.id,
    },
  });
  const aktarim = { onayDurumu: 'ONAYLANDI', kaynak: 'GECMIS_AKTARIM', olusturanId: koordinatorId, onaylayanId: koordinatorId, onayTarihi: new Date() };

  // [ders kodu, alınan dönem, harf notu]: 7 ders, 31 AKTS; Ayrık Matematik bir kez kalınıp tekrar alındı
  const denemeler = [
    ['3301351', '2024-2025 GUZ', 'CC'],
    ['3301354', '2024-2025 GUZ', 'BA'],
    ['3301256', '2024-2025 BAHAR', 'BB'],
    ['3301258', '2024-2025 BAHAR', 'FF'],
    ['3301353', '2025-2026 GUZ', 'AA'],
    ['3301258', '2025-2026 BAHAR', 'CB'],
    ['3301454', '2025-2026 BAHAR', 'AA'],
    ['3301455', '2025-2026 BAHAR', 'BB'],
  ];
  const plan = {};
  for (const [kod, donemAdi, harfNotu] of denemeler) {
    if (!plan[kod]) {
      const ders = await prisma.ders.findUniqueOrThrow({ where: { kod } });
      plan[kod] = await prisma.planDersi.create({ data: { ogrenciId: elif.id, dersId: ders.id, ...aktarim } });
    }
    const alinan = await donem(donemAdi);
    const sonuc = harfNotu === 'FF' ? 'KALDI' : 'GECTI';
    await prisma.dersDenemesi.create({
      data: { planDersiId: plan[kod].id, alinanDonemId: alinan.id, harfNotu, sonuc, gecilenDonemId: sonuc === 'GECTI' ? alinan.id : null, ...aktarim },
    });
  }
  for (const p of Object.values(plan)) {
    await prisma.planDersi.update({ where: { id: p.id }, data: { durum: 'GECTI' } });
  }

  await prisma.anadalGanoKaydi.create({
    data: { ogrenciId: elif.id, donemId: (await donem('2025-2026 BAHAR')).id, deger: 3.05, kaynak: 'TRANSKRIPT', girenId: koordinatorId },
  });
  await prisma.islemKaydi.create({
    data: { kullaniciId: koordinatorId, eylem: 'ORNEK_VERI_YUKLENDI', yeniDeger: { aciklama: 'Sentetik yan dal mezunu: Elif Şahin' } },
  });
  console.log('Örnek yan dal mezunu eklendi: Elif Şahin');
}

async function main() {
  if (await prisma.bolum.count()) {
    const koordinator = await prisma.kullanici.findFirst({ where: { rol: 'KOORDINATOR' }, orderBy: { olusturma: 'asc' } });
    await ayarlariTamamla(koordinator.id);
    await yandalMezunuEkle(koordinator.id);
    console.log('Örnek veri zaten yüklü, atlandı.');
    return;
  }

  // --- Kullanıcılar (3 rol) ---
  const sifreHash = await demoSifreOzeti();
  const kullanici = (eposta, rol) => prisma.kullanici.create({ data: { eposta, rol, sifreHash } });

  const koordinator = await kullanici('koordinator@ornek.edu.tr', 'KOORDINATOR');
  await kullanici('baskan@ornek.edu.tr', 'BOLUM_BASKANI');

  await ayarlariTamamla(koordinator.id);

  // --- Bölümler ---
  const eem = await prisma.bolum.create({ data: { kod: 'EEM', ad: 'Elektrik-Elektronik Mühendisliği' } });
  const mak = await prisma.bolum.create({ data: { kod: 'MAK', ad: 'Makine Mühendisliği' } });

  // --- Dönemler ---
  const donem = {};
  for (const yil of ['2024-2025', '2025-2026', '2026-2027']) {
    for (const tur of ['GUZ', 'BAHAR']) {
      donem[`${yil} ${tur}`] = await prisma.donem.create({ data: { akademikYil: yil, tur } });
    }
  }
  await prisma.donem.update({
    where: { id: donem['2026-2027 GUZ'].id },
    data: { baslangic: new Date('2026-09-14'), bitis: new Date('2027-01-17') },
  });

  // --- Ders kataloğu (Bologna sayfasından) ---
  const ders = {};
  for (const d of csvOku('dersler.csv')) {
    ders[d.kod] = await prisma.ders.create({
      data: { kod: d.kod, ad: d.ad, yariyil: Number(d.yariyil), tur: d.tur, akts: Number(d.akts) },
    });
  }
  console.log(`${Object.keys(ders).length} ders eklendi`);

  // --- EEM → BM ÇAP protokolü ---
  const protokol = await prisma.protokol.create({
    data: { bolumId: eem.id, programTuru: 'CAP', ad: 'Elektrik-Elektronik Müh. → Bilgisayar Müh. ÇAP Protokolü' },
  });
  const protokolSatiri = {};
  for (const s of csvOku('protokol-eem.csv')) {
    protokolSatiri[s.sira] = await prisma.protokolSatiri.create({
      data: {
        protokolId: protokol.id,
        sira: Number(s.sira),
        dersId: s.dersKodu ? ders[s.dersKodu].id : null,
        yuvaAdi: s.yuvaAdi || null,
        yuvaDersTuru: s.yuvaAdi ? 'TEKNIK_SECMELI' : null,
        yariyil: Number(s.yariyil),
        akts: Number(s.akts),
        ozelSartNo: s.ozelSartNo ? Number(s.ozelSartNo) : null,
      },
    });
  }
  for (const o of csvOku('ozel-sartlar-eem.csv')) {
    await prisma.ozelSart.create({
      data: {
        protokolId: protokol.id,
        no: Number(o.no),
        anadalDersKodu: o.anadalDersKodu,
        anadalDersAdi: o.anadalDersAdi,
        bmDersId: ders[o.bmDersKodu].id,
      },
    });
  }

  // --- Öğrenciler ---
  // 1) Yeni ÇAP öğrencisi: henüz ders seçmedi
  await prisma.ogrenci.create({
    data: {
      ogrenciNo: '224301001', adSoyad: 'Ayşe Yılmaz', eposta: 'ogrenci1@ornek.edu.tr',
      programTuru: 'CAP', anadalBolumId: eem.id, kabulDonemId: donem['2026-2027 GUZ'].id,
      kullaniciId: (await kullanici('ogrenci1@ornek.edu.tr', 'OGRENCI')).id,
    },
  });

  // 2) Mevcut ÇAP öğrencisi: geçmiş dönem verisi koordinatörce aktarıldı (doğrudan onaylı)
  const mehmet = await prisma.ogrenci.create({
    data: {
      ogrenciNo: '214301002', adSoyad: 'Mehmet Demir', eposta: 'ogrenci2@ornek.edu.tr',
      programTuru: 'CAP', anadalBolumId: eem.id, kabulDonemId: donem['2025-2026 GUZ'].id,
      capOgrenciNo: 'C25001', kaynak: 'GECMIS_AKTARIM',
      kullaniciId: (await kullanici('ogrenci2@ornek.edu.tr', 'OGRENCI')).id,
    },
  });
  const simdi = new Date();
  const aktarim = { onayDurumu: 'ONAYLANDI', kaynak: 'GECMIS_AKTARIM', olusturanId: koordinator.id, onaylayanId: koordinator.id, onayTarihi: simdi };

  // Protokoldeki belirli derslerin hepsi plana eklenir (seçmeli yuvaları henüz boş)
  const plan = {};
  for (const s of Object.values(protokolSatiri).filter((s) => s.dersId)) {
    plan[s.dersId] = await prisma.planDersi.create({
      data: { ogrenciId: mehmet.id, dersId: s.dersId, protokolSatiriId: s.id, ...aktarim },
    });
  }
  // Denemeler: [ders kodu, alınan dönem, harf notu, sonuç]
  const denemeler = [
    ['3301156', '2025-2026 GUZ', 'BA', 'GECTI'],
    ['3301351', '2025-2026 GUZ', 'BB', 'GECTI'],
    ['3301352', '2025-2026 GUZ', 'FF', 'KALDI'],
    ['3301452', '2025-2026 BAHAR', 'CB', 'GECTI'],
    ['3301454', '2025-2026 BAHAR', 'AA', 'GECTI'],
    ['3301352', '2026-2027 GUZ', null, 'ALINDI'], // kaldığı dersi tekrar alıyor
  ];
  for (const [kod, donemAdi, harfNotu, sonuc] of denemeler) {
    await prisma.dersDenemesi.create({
      data: {
        planDersiId: plan[ders[kod].id].id, alinanDonemId: donem[donemAdi].id, harfNotu, sonuc,
        gecilenDonemId: sonuc === 'GECTI' ? donem[donemAdi].id : null,
        ...aktarim,
      },
    });
  }
  // Plan satırının durumu son denemeye göre
  for (const kod of ['3301156', '3301351', '3301452', '3301454']) {
    await prisma.planDersi.update({ where: { id: plan[ders[kod].id].id }, data: { durum: 'GECTI' } });
  }
  await prisma.planDersi.update({ where: { id: plan[ders['3301352'].id].id }, data: { durum: 'ALINDI' } });

  // Anadal GANO'su (koordinatör, kaynağıyla)
  await prisma.anadalGanoKaydi.create({
    data: {
      ogrenciId: mehmet.id, donemId: donem['2025-2026 BAHAR'].id, deger: 2.95,
      kaynak: 'TRANSKRIPT', girenId: koordinator.id,
    },
  });

  // 3) YDP öğrencisi (Makine)
  await prisma.ogrenci.create({
    data: {
      ogrenciNo: '234302003', adSoyad: 'Zeynep Kaya', eposta: 'ogrenci3@ornek.edu.tr',
      programTuru: 'YDP', anadalBolumId: mak.id, kabulDonemId: donem['2026-2027 GUZ'].id,
      kullaniciId: (await kullanici('ogrenci3@ornek.edu.tr', 'OGRENCI')).id,
    },
  });

  // 4) Eklenmiş ama hesabı henüz açılmamış öğrenci
  await prisma.ogrenci.create({
    data: {
      ogrenciNo: '224301004', adSoyad: 'Can Öztürk', eposta: 'ogrenci4@ornek.edu.tr',
      programTuru: 'CAP', anadalBolumId: eem.id, kabulDonemId: donem['2026-2027 GUZ'].id,
    },
  });

  await prisma.islemKaydi.create({
    data: { kullaniciId: koordinator.id, eylem: 'ORNEK_VERI_YUKLENDI', yeniDeger: { aciklama: 'Sentetik başlangıç verisi' } },
  });
  await yandalMezunuEkle(koordinator.id);

  console.log('Örnek veri yüklendi.');
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
