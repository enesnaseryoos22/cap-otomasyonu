import { prisma } from '../lib/prisma.js';
import { ayarSurumu } from '../lib/kuralAyarlari.js';
import { protokolBul, etkinPlan } from './kartServisi.js';

// Yönerge kurallarının kontrolü (TASLAK §6: Ç1–Ç7, Y1–Y7, S1–S4).
// - Yalnız onaylı kayıtlar hesaba girer.
// - Sayısal değerler kural ayarlarından, kontrol tarihindeki sürümle okunur.
// - Her uyarı, hesaplandığı ayar sürümleriyle saklanır; değer sonradan değişse de eski uyarı değişmez.
// - Uyarı karar değildir: kararı (mezuniyet, sertifika, kayıt silme) koordinatör verir.
// S1 (tek program), S2 (transkript), S3 (katalog) ve Y7 (yeniden kayıt) kayıt anında engellenir;
// Ç4 (kayıt dondurma) ders alma ve süre kurallarını durdurur. Bu yüzden onlar burada uyarı üretmez.

// Uyarının önemi (arayüzde renk ve önerilen karar buna göre seçilir)
export const SEVIYE = { BILGI: 'BILGI', UYARI: 'UYARI', KAYIT_SILME: 'KAYIT_SILME', MEZUNIYET: 'MEZUNIYET', SERTIFIKA: 'SERTIFIKA' };

// ----- Dönem sırası: her dönem bir sayıya çevrilir (Güz = yıl*2, Bahar = yıl*2+1, Yaz araya girer) -----
const TUR_SIRA = { GUZ: 0, BAHAR: 1, YAZ: 1.5 };
export const donemSirasi = (d) => Number(d.akademikYil.slice(0, 4)) * 2 + TUR_SIRA[d.tur];
const donemYaz = (no) => `${Math.floor(no / 2)}-${Math.floor(no / 2) + 1} ${no % 2 ? 'Bahar' : 'Güz'}`;

// Kontrol tarihindeki dönem: tarihleri tanımlıysa o dönem, değilse akademik takvim (Eylül–Ocak Güz, Şubat–Ağustos Bahar)
async function tarihtekiDonem(tarih, db) {
  const tanimli = await db.donem.findFirst({ where: { tur: { not: 'YAZ' }, baslangic: { lte: tarih }, bitis: { gte: tarih } } });
  if (tanimli) return donemSirasi(tanimli);
  const [yil, ay] = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Istanbul' }).format(tarih).split('-').map(Number);
  if (ay >= 9) return yil * 2;
  if (ay === 1) return (yil - 1) * 2;
  return (yil - 1) * 2 + 1;
}

const sayi = (n) => Number(n).toLocaleString('tr-TR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const gectiMi = (p) => ['GECTI', 'MUAF'].includes(p.durum);

// Ağırlıklı not ortalaması (AKTS ile). Tekrar edilen derste ortalamaya giren deneme ayardan seçilir (S4).
// sonDonem verilirse o döneme kadarki notlar hesaplanır (dönem dönem ortalama için).
async function ortalama(planlar, a, sonDonem = Infinity) {
  const katsayilar = await a('not.harf_katsayilari');
  const girmeyen = await a('not.ortalamaya_girmeyen_harfler');
  const tekrar = await a('not.tekrar_gecerli_deneme');
  let toplam = 0;
  let agirlik = 0;
  for (const p of planlar) {
    const notlu = p.denemeler.filter((d) => d.harfNotu in katsayilar && !girmeyen.includes(d.harfNotu) && donemSirasi(d.alinanDonem) <= sonDonem);
    if (!notlu.length) continue;
    const secilen = tekrar === 'EN_YUKSEK'
      ? notlu.reduce((e, d) => (katsayilar[d.harfNotu] > katsayilar[e.harfNotu] ? d : e))
      : notlu.reduce((e, d) => (donemSirasi(d.alinanDonem) >= donemSirasi(e.alinanDonem) ? d : e));
    toplam += katsayilar[secilen.harfNotu] * p.ders.akts;
    agirlik += p.ders.akts;
  }
  return agirlik ? Math.round((toplam / agirlik) * 100) / 100 : null;
}

// ----- Kurallar. Her kural ya null (uyarı yok) ya da { seviye, mesaj, deger } döndürür. -----
// o: öğrencinin onaylı verisi; a(anahtar): ayarı okur ve kullanılan sürümü kaydeder.

// Protokol satırı planda karşılanıyor mu (ders veya seçmeli yuvası)
const satirKarsilayan = (s, planlar) => planlar.find((p) => p.protokolSatiriId === s.id || (s.dersId && p.dersId === s.dersId));

const KURALLAR = {
  // Ç1: ders planı protokolle karşılaştırılır, eksik satırlar gösterilir
  Ç1: async (o) => {
    if (!o.protokol || !o.planlar.length) return null;
    const eksik = o.protokol.satirlar.filter((s) => !satirKarsilayan(s, o.planlar));
    if (!eksik.length) return null;
    const adlar = eksik.map((s) => s.ders?.kod ?? s.yuvaAdi);
    // Aynı adlı seçmeli yuvaları bir kez yazılır: "5. Yarıyıl Teknik Seçmeli (×3)"
    const sayac = adlar.reduce((m, ad) => m.set(ad, (m.get(ad) ?? 0) + 1), new Map());
    const liste = [...sayac].map(([ad, n]) => (n > 1 ? `${ad} (×${n})` : ad));
    return {
      seviye: SEVIYE.BILGI,
      mesaj: `Ders planında protokoldeki ${eksik.length} satır karşılanmamış: ${liste.slice(0, 6).join(', ')}${liste.length > 6 ? ' …' : ''}`,
      deger: { eksik: adlar },
    };
  },

  // Ç2: anadal GANO eşiğin altına ilk düşüşte uyarı; ikinci düşüşte kayıt silme uyarısı (Yönerge Md. 9/1-e).
  // Alt sınır ayarı 0'dan büyükse ilk düşüşte o sınırın altı da kayıt silme sebebidir (YÖK Yönetmeliği yorumu);
  // yönergede ilk düşüş için alt sınır yoktur (ayar 0).
  Ç2: async (o, a) => {
    if (!o.sonGano) return null;
    const esik = await a('cap.anadal_gano_esik');
    const alt = await a('cap.anadal_gano_alt_sinir');
    const g = o.sonGano;
    if (g.deger >= esik) return null;
    const dusus = o.ganolar.filter((x) => x.deger < esik).length;
    const deger = { gano: g.deger, donem: g.donemAdi, esik, altSinir: alt, dusus };
    if (alt > 0 && g.deger < alt) {
      return { seviye: SEVIYE.KAYIT_SILME, deger, mesaj: `Anadal GANO ${sayi(g.deger)} (${g.donemAdi}), bir defaya mahsus alt sınır ${sayi(alt)}'in altında. Kayıt silme değerlendirilmeli.` };
    }
    if (dusus >= 2) {
      return { seviye: SEVIYE.KAYIT_SILME, deger, mesaj: `Anadal GANO ${sayi(g.deger)} (${g.donemAdi}) ikinci kez ${sayi(esik)} eşiğinin altında. Kayıt silme değerlendirilmeli.` };
    }
    const izin = alt > 0 ? `bir defaya mahsus ${sayi(alt)}'e kadar izin verilir` : 'yönerge bir defaya mahsus izin verir';
    return { seviye: SEVIYE.UYARI, deger, mesaj: `Anadal GANO ${sayi(g.deger)} (${g.donemAdi}) ${sayi(esik)} eşiğinin altına düştü. İlk düşüş: ${izin}. İkinci kez ${sayi(esik)}'nin altına düşerse kayıt silinir.` };
  },

  // Ç3: mazeretsiz üst üste dönemlerde ders almama
  Ç3: (o, a) => dersAlmama(o, a, 'cap.ders_almama_donem'),

  // Ç5: azami süre kabul döneminden itibaren işler (dondurulan dönemler sayılmaz)
  Ç5: async (o, a) => {
    const yil = await a('cap.azami_sure_yil_4yillik');
    const uyariDonem = await a('cap.azami_sure_uyari_donem');
    const maks = yil * 2;
    const kabul = donemSirasi(o.kabulDonemi);
    const dondurulan = o.izinler.filter((i) => i.tur === 'KAYIT_DONDURMA' && i.no >= kabul && i.no <= o.simdi).length;
    const kullanilan = o.simdi - kabul + 1 - dondurulan;
    const kalan = maks - kullanilan + 1; // bu dönem dahil kalan dönem
    const deger = { azamiDonem: maks, kullanilan, kalan: Math.max(kalan, 0) };
    if (kullanilan > maks) {
      return { seviye: SEVIYE.KAYIT_SILME, deger, mesaj: `Azami süre (${yil} yıl, ${maks} dönem) aşıldı: ${kullanilan}. dönem. İlişik kesme değerlendirilmeli.` };
    }
    if (kalan <= uyariDonem) {
      return { seviye: SEVIYE.UYARI, deger, mesaj: `Azami sürenin son ${kalan} dönemi (${yil} yıl, ${maks} dönem; şu an ${kullanilan}. dönem).` };
    }
    return null;
  },

  // Ç6: mezuniyete uygunluk
  Ç6: async (o, a) => {
    const esik = await a('cap.anadal_gano_esik');
    if (!o.protokol || !o.planlar.length) return null;
    const tamam = o.protokol.satirlar.every((s) => { const p = satirKarsilayan(s, o.planlar); return p && gectiMi(p); })
      && o.planlar.every(gectiMi);
    if (!tamam || !o.mezuniyetDonemi || !o.sonGano || o.sonGano.deger < esik) return null;
    return {
      seviye: SEVIYE.MEZUNIYET,
      deger: { gano: o.sonGano.deger, esik, anadalMezuniyet: o.mezuniyetDonemi },
      mesaj: `Mezuniyete uygun: plandaki tüm dersler tamamlandı, anadaldan mezun (${o.mezuniyetDonemi}), anadal GANO ${sayi(o.sonGano.deger)} ≥ ${sayi(esik)}.`,
    };
  },

  // Ç7: ayrılan veya kaydı silinen ÇAP öğrencisinin dersleri yandal şartını karşılıyorsa sertifika uyarısı
  Ç7: async (o, a) => {
    const sart = await yandalSarti(o, a);
    if (!sart.uygun) return null;
    return {
      seviye: SEVIYE.SERTIFIKA, deger: sart,
      mesaj: `Ayrılan öğrencinin dersleri yandal şartını karşılıyor: ${sart.ders} ders, ${sart.akts} AKTS, ortalama ${sayi(sart.ortalama)}. Yandal sertifikası değerlendirilmeli.`,
    };
  },

  // Y1: yandal ders planı en az belirli AKTS ve ders sayısında olmalı
  Y1: async (o, a) => {
    if (!o.planlar.length) return null;
    const minAkts = await a('ydp.min_akts');
    const minDers = await a('ydp.min_ders');
    const akts = o.planlar.reduce((t, p) => t + p.ders.akts, 0);
    if (akts >= minAkts && o.planlar.length >= minDers) return null;
    return {
      seviye: SEVIYE.UYARI, deger: { akts, ders: o.planlar.length, minAkts, minDers },
      mesaj: `Yandal ders planı ${akts} AKTS ve ${o.planlar.length} dersten oluşuyor; en az ${minAkts} AKTS ve ${minDers} ders olmalı.`,
    };
  },

  // Y2: anadal GANO eşiğin altındaysa kayıt silme uyarısı
  Y2: async (o, a) => {
    if (!o.sonGano) return null;
    const esik = await a('ydp.anadal_gano_esik');
    if (o.sonGano.deger >= esik) return null;
    return {
      seviye: SEVIYE.KAYIT_SILME, deger: { gano: o.sonGano.deger, donem: o.sonGano.donemAdi, esik },
      mesaj: `Anadal GANO ${sayi(o.sonGano.deger)} (${o.sonGano.donemAdi}), yandal için gereken ${sayi(esik)}'in altında. Kayıt silme değerlendirilmeli.`,
    };
  },

  // Y3: yandal ortalaması üst üste belirli sayıda dönem eşiğin altında
  Y3: async (o, a) => {
    const esik = await a('ydp.gano_esik');
    const n = await a('ydp.gano_esik_donem');
    const notluDonemler = [...new Set(o.planlar.flatMap((p) => p.denemeler.filter((d) => d.harfNotu).map((d) => donemSirasi(d.alinanDonem))))].sort((x, y) => x - y);
    const son = notluDonemler.slice(-n);
    if (son.length < n) return null;
    const ortalamalar = [];
    for (const no of son) ortalamalar.push(await ortalama(o.planlar, a, no));
    if (!ortalamalar.every((x) => x !== null && x < esik)) return null;
    return {
      seviye: SEVIYE.KAYIT_SILME, deger: { ortalamalar, esik },
      mesaj: `Yandal ortalaması son ${n} dönemde ${sayi(esik)}'in altında (${ortalamalar.map(sayi).join(', ')}). Kayıt silme değerlendirilmeli.`,
    };
  },

  // Y4: izinsiz üst üste dönemlerde ders almama
  Y4: (o, a) => dersAlmama(o, a, 'ydp.ders_almama_donem'),

  // Y5: sertifikaya uygunluk
  Y5: async (o, a) => {
    if (!o.mezuniyetDonemi) return null;
    const sart = await yandalSarti(o, a);
    if (!sart.uygun || !o.planlar.every(gectiMi)) return null;
    return {
      seviye: SEVIYE.SERTIFIKA, deger: sart,
      mesaj: `Sertifikaya uygun: anadaldan mezun (${o.mezuniyetDonemi}), ${sart.ders} ders ve ${sart.akts} AKTS tamamlandı, yandal ortalaması ${sayi(sart.ortalama)}.`,
    };
  },

  // Y6: anadal mezuniyetinden sonra en çok belirli sayıda yarıyıl ek süre
  Y6: async (o, a) => {
    if (!o.mezuniyetDonemNo) return null;
    const ek = await a('ydp.ek_sure_yariyil');
    const gecen = o.simdi - o.mezuniyetDonemNo;
    const deger = { ekSure: ek, gecen };
    if (gecen > ek) {
      return { seviye: SEVIYE.KAYIT_SILME, deger, mesaj: `Anadal mezuniyetinden sonraki ${ek} yarıyıllık ek süre doldu (${gecen}. yarıyıl). Kayıt silme değerlendirilmeli.` };
    }
    if (gecen === ek) {
      return { seviye: SEVIYE.UYARI, deger, mesaj: `Anadal mezuniyetinden sonraki ek sürenin son yarıyılı (${ek} yarıyıl).` };
    }
    return null;
  },
};

// Ç3 ve Y4: kabulden sonraki son N tamamlanmış dönemin hiçbirinde onaylı ders yoksa (izinli dönem hariç)
async function dersAlmama(o, a, anahtar) {
  const n = await a(anahtar);
  const kabul = donemSirasi(o.kabulDonemi);
  const donemler = Array.from({ length: n }, (_, i) => o.simdi - n + i);
  if (donemler[0] < kabul) return null; // yeterli dönem geçmedi
  if (donemler.some((no) => o.izinler.some((i) => i.no === no))) return null; // izinli dönem sayılmaz
  const dersAldigi = new Set(o.planlar.flatMap((p) => p.denemeler.map((d) => donemSirasi(d.alinanDonem))));
  if (donemler.some((no) => dersAldigi.has(no))) return null;
  return {
    seviye: SEVIYE.KAYIT_SILME, deger: { donemler: donemler.map(donemYaz), sinir: n },
    mesaj: `Üst üste ${n} dönem (${donemler.map(donemYaz).join(', ')}) ders alınmadı. Kayıt silme değerlendirilmeli.`,
  };
}

// Yandal sertifikası şartı: geçilen ders sayısı, AKTS ve ortalama
async function yandalSarti(o, a) {
  const minAkts = await a('ydp.min_akts');
  const minDers = await a('ydp.min_ders');
  const esik = await a('ydp.gano_esik');
  const gecen = o.planlar.filter(gectiMi);
  const akts = gecen.reduce((t, p) => t + p.ders.akts, 0);
  const ort = await ortalama(o.planlar, a);
  return { ders: gecen.length, akts, ortalama: ort, minAkts, minDers, esik, uygun: gecen.length >= minDers && akts >= minAkts && ort !== null && ort >= esik };
}

// Öğrencinin durumuna ve programına göre çalışacak kurallar
function calisacakKurallar(o) {
  if (['MEZUN', 'SERTIFIKA_ALDI'].includes(o.durum)) return [];
  if (['AYRILDI', 'KAYDI_SILINDI'].includes(o.durum)) return o.programTuru === 'CAP' ? ['Ç7'] : [];
  const kurallar = o.programTuru === 'CAP' ? ['Ç1', 'Ç2', 'Ç3', 'Ç5', 'Ç6'] : ['Y1', 'Y2', 'Y3', 'Y4', 'Y5', 'Y6'];
  // Ç4: kaydı dondurulan öğrencide ders alma ve süre kontrolleri durur
  return o.durum === 'DONDURULMUS' ? kurallar.filter((k) => !['Ç3', 'Ç5', 'Y4', 'Y6'].includes(k)) : kurallar;
}

// Öğrencinin onaylı verisini kurallar için hazırlar
async function veriHazirla(ogrenciId, tarih, db) {
  const ogrenci = await db.ogrenci.findUnique({
    where: { id: ogrenciId },
    include: {
      kabulDonemi: true,
      anadalMezuniyetDonemi: true,
      ganoKayitlari: { where: { iptal: false }, include: { donem: true } },
      izinliDonemler: { where: { iptal: false }, include: { donem: true } },
      planDersleri: {
        where: { onayDurumu: 'ONAYLANDI', durum: { not: 'CIKARILDI' } },
        include: { ders: true, denemeler: { where: { onayDurumu: 'ONAYLANDI' }, include: { alinanDonem: true } } },
      },
    },
  });
  if (!ogrenci) return null;
  const ganolar = ogrenci.ganoKayitlari
    .map((g) => ({ deger: Number(g.deger), no: donemSirasi(g.donem), donemAdi: `${g.donem.akademikYil} ${g.donem.tur === 'GUZ' ? 'Güz' : g.donem.tur === 'BAHAR' ? 'Bahar' : 'Yaz'}` }))
    .sort((x, y) => x.no - y.no);
  return {
    ...ogrenci,
    simdi: await tarihtekiDonem(tarih, db),
    protokol: await protokolBul(ogrenci, db),
    planlar: ogrenci.planDersleri.filter(etkinPlan),
    ganolar,
    sonGano: ganolar.at(-1) ?? null,
    izinler: ogrenci.izinliDonemler.map((i) => ({ tur: i.tur, no: donemSirasi(i.donem) })),
    mezuniyetDonemi: ogrenci.anadalMezuniyetDonemi ? `${ogrenci.anadalMezuniyetDonemi.akademikYil} ${ogrenci.anadalMezuniyetDonemi.tur === 'GUZ' ? 'Güz' : 'Bahar'}` : null,
    mezuniyetDonemNo: ogrenci.anadalMezuniyetDonemi ? donemSirasi(ogrenci.anadalMezuniyetDonemi) : null,
  };
}

// Kuralları değerlendirir, hiçbir şey yazmaz. Dönüş: [{ kod, seviye, mesaj, deger, ayarIdleri }]
export async function kurallariDegerlendir(ogrenciId, { tarih = new Date(), db = prisma } = {}) {
  const o = await veriHazirla(ogrenciId, tarih, db);
  if (!o) return [];
  const sonuclar = [];
  for (const kod of calisacakKurallar(o)) {
    const surumler = new Set();
    const a = async (anahtar) => {
      const s = await ayarSurumu(anahtar, tarih, db);
      surumler.add(s.id);
      return s.deger;
    };
    const sonuc = await KURALLAR[kod](o, a);
    if (sonuc) sonuclar.push({ kod, ...sonuc, ayarIdleri: [...surumler] });
  }
  return sonuclar;
}

// Kuralları çalıştırır ve yeni uyarıları kullanılan ayar sürümleriyle kaydeder.
// Aynı kural aynı sonucu veriyorsa (açık uyarının metni aynıysa) yeni uyarı açılmaz.
// Hata olursa işlem engellenmez (uyarı karar değildir); hata sunucu günlüğüne yazılır.
export async function kurallariCalistir(ogrenciId, { tarih = new Date(), db = prisma } = {}) {
  try {
    const sonuclar = await kurallariDegerlendir(ogrenciId, { tarih, db });
    const acik = await db.uyari.findMany({ where: { ogrenciId, durum: 'ACIK' }, select: { kuralKodu: true, mesaj: true } });
    const yeniler = [];
    for (const s of sonuclar) {
      if (acik.some((u) => u.kuralKodu === s.kod && u.mesaj === s.mesaj)) continue;
      yeniler.push(await db.uyari.create({
        data: {
          ogrenciId, kuralKodu: s.kod, mesaj: s.mesaj, hesaplananDeger: { seviye: s.seviye, ...s.deger },
          ayarlar: { create: s.ayarIdleri.map((kuralAyariId) => ({ kuralAyariId })) },
        },
      }));
    }
    return yeniler;
  } catch (e) {
    console.error('Kural kontrolü yapılamadı:', e);
    return [];
  }
}
