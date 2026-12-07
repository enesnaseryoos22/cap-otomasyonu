import { prisma } from '../lib/prisma.js';
import { kurallariDegerlendir } from './kuralMotoru.js';

// Öğrencinin programına ait protokol: ÇAP'ta anadal bölümüne göre, YDP'de bölümden bağımsız.
export function protokolBul(ogrenci, db = prisma) {
  return db.protokol.findFirst({
    where: {
      aktif: true,
      programTuru: ogrenci.programTuru,
      bolumId: ogrenci.programTuru === 'CAP' ? ogrenci.anadalBolumId : null,
    },
    include: {
      satirlar: {
        orderBy: { sira: 'asc' },
        select: {
          id: true, sira: true, dersId: true, yuvaAdi: true, yuvaDersTuru: true, yariyil: true, akts: true, ozelSartNo: true,
          ders: { select: { kod: true, ad: true } },
        },
      },
      ozelSartlar: {
        orderBy: { no: 'asc' },
        select: { no: true, anadalDersKodu: true, anadalDersAdi: true, bmDers: { select: { id: true, kod: true, ad: true } } },
      },
    },
  });
}

// Etkin plan satırı: onay bekleyen veya onaylı, listeden çıkarılmamış
export const etkinPlan = (p) => ['ONAY_BEKLIYOR', 'ONAYLANDI'].includes(p.onayDurumu) && p.durum !== 'CIKARILDI';

const DONEM = { select: { id: true, akademikYil: true, tur: true } };

// Öğrenci kartı: kimlik, protokol (seçmeli yuvaları ve özel şartlar), ders planı (arşiv dahil),
// her dersin tüm denemeleri ve not girişleri, belgeler, AKTS özeti; anadal GANO geçmişi, izinli dönemler,
// uyarılar (hesaplandıkları kural sürümüyle) ve kararlar.
export async function kartGetir(ogrenciId) {
  const ogrenci = await prisma.ogrenci.findUnique({
    where: { id: ogrenciId },
    select: {
      id: true, ogrenciNo: true, adSoyad: true, eposta: true, programTuru: true, durum: true, capOgrenciNo: true,
      anadalBolumId: true,
      anadalBolum: { select: { ad: true } },
      kabulDonemi: DONEM,
      anadalMezuniyetDonemi: DONEM,
      ganoKayitlari: {
        orderBy: [{ donem: { akademikYil: 'asc' } }, { donem: { tur: 'asc' } }, { olusturma: 'asc' }],
        select: {
          id: true, deger: true, kaynak: true, kaynakAciklama: true, iptal: true, iptalGerekcesi: true, olusturma: true,
          donem: DONEM, giren: { select: { eposta: true } },
        },
      },
      izinliDonemler: {
        orderBy: { olusturma: 'asc' },
        select: { id: true, tur: true, aciklama: true, iptal: true, iptalGerekcesi: true, olusturma: true, donem: DONEM },
      },
      uyarilar: {
        orderBy: { olusturma: 'desc' },
        select: {
          id: true, kuralKodu: true, mesaj: true, hesaplananDeger: true, durum: true, kapatmaAciklamasi: true, kapanis: true, olusturma: true,
          ayarlar: { select: { kuralAyari: { select: { id: true, anahtar: true, deger: true, dayanak: true, gecerlilikBaslangic: true } } } },
        },
      },
      kararlar: {
        orderBy: { olusturma: 'desc' },
        select: { id: true, tur: true, gerekce: true, kararTarihi: true, iptal: true, iptalGerekcesi: true, olusturma: true, uyari: { select: { kuralKodu: true } } },
      },
      planDersleri: {
        orderBy: [{ ders: { yariyil: 'asc' } }, { ders: { kod: 'asc' } }],
        select: {
          id: true, durum: true, onayDurumu: true, kaynak: true, protokolSatiriId: true,
          eklemeGerekcesi: true, cikarmaGerekcesi: true, cikarmaTarihi: true, redGerekcesi: true,
          iptalGerekcesi: true, iptalTarihi: true, muafiyetBelgeId: true, onayTarihi: true, olusturma: true,
          ders: { select: { id: true, kod: true, ad: true, akts: true, yariyil: true, tur: true } },
          // Her alış ayrı deneme: alındığı dönem, notu, sonucu ve geçtiği dönem (reddedilen ve iptal edilenler de arşivde görünür)
          denemeler: {
            orderBy: [{ alinanDonem: { akademikYil: 'asc' } }, { alinanDonem: { tur: 'asc' } }, { olusturma: 'asc' }],
            select: {
              id: true, harfNotu: true, sonuc: true, onayDurumu: true, kaynak: true, redGerekcesi: true, iptalGerekcesi: true,
              alinanDonem: DONEM,
              gecilenDonem: DONEM,
              notGirisleri: {
                orderBy: { olusturma: 'asc' },
                select: { id: true, harfNotu: true, onayDurumu: true, redGerekcesi: true, olusturma: true, transkriptBelgeId: true },
              },
            },
          },
        },
      },
      // Belge arşivi: tüm sürümler (eski sürümler silinmez)
      // (mesaj ekleri yazışmada görünür, burada değil)
      belgeler: {
        where: { tur: { not: 'MESAJ_EKI' } },
        orderBy: [{ tur: 'asc' }, { surumNo: 'desc' }],
        select: {
          id: true, tur: true, orijinalAd: true, boyut: true, surumNo: true, donem: DONEM,
          onayDurumu: true, redGerekcesi: true, olusturma: true, kaynak: true, belgeTalebiId: true,
        },
      },
      // Koordinatörün istediği ek belge veya bilgiler
      belgeTalepleri: {
        orderBy: { olusturma: 'desc' },
        select: {
          id: true, aciklama: true, belgeTuru: true, sonTarih: true, durum: true, yanit: true, kapanis: true, olusturma: true,
          belgeler: { orderBy: { surumNo: 'desc' }, select: { id: true, orijinalAd: true, surumNo: true, onayDurumu: true, redGerekcesi: true } },
        },
      },
    },
  });
  if (!ogrenci) return null;

  const protokol = await protokolBul(ogrenci);
  const etkin = ogrenci.planDersleri.filter(etkinPlan);
  const onayli = etkin.filter((p) => p.onayDurumu === 'ONAYLANDI');
  const toplam = (liste) => liste.reduce((t, p) => t + p.ders.akts, 0);
  const tamamlanan = toplam(onayli.filter((p) => ['GECTI', 'MUAF'].includes(p.durum)));
  const gerekli = protokol ? protokol.satirlar.reduce((t, s) => t + s.akts, 0) : null;

  // Protokol satırlarının hangi plan dersiyle karşılandığı (seçmeli yuvaları dahil)
  const satirlar = protokol?.satirlar.map((s) => {
    const karsilayan = etkin.find((p) => p.protokolSatiriId === s.id);
    return {
      ...s,
      karsilayan: karsilayan
        ? { planDersiId: karsilayan.id, kod: karsilayan.ders.kod, ad: karsilayan.ders.ad, durum: karsilayan.durum, onayDurumu: karsilayan.onayDurumu }
        : null,
    };
  });

  // Açık uyarı bugünkü kontrolde hâlâ çıkıyor mu? Çıkmıyorsa koordinatör kapatabilir.
  const guncelSonuclar = await kurallariDegerlendir(ogrenci.id);
  const uyarilar = ogrenci.uyarilar.map((u) => ({
    ...u,
    guncel: u.durum === 'ACIK' ? guncelSonuclar.some((s) => s.kod === u.kuralKodu && s.mesaj === u.mesaj) : null,
  }));

  const { anadalBolumId, ...kimlik } = ogrenci;
  return {
    ...kimlik,
    uyarilar,
    ganoKayitlari: ogrenci.ganoKayitlari.map((g) => ({ ...g, deger: Number(g.deger) })),
    protokolAdi: protokol?.ad ?? null,
    protokol: protokol ? { satirlar, ozelSartlar: protokol.ozelSartlar } : null,
    akts: {
      gerekli, // protokoldeki toplam AKTS
      tamamlanan, // geçilen ve muaf dersler
      devamEden: toplam(onayli.filter((p) => p.durum === 'ALINDI')),
      // Henüz alınmamış veya kalınıp yeniden alınacak dersler
      planlanan: toplam(onayli.filter((p) => ['PLANLANDI', 'KALDI'].includes(p.durum))),
      onayBekleyen: toplam(etkin.filter((p) => p.onayDurumu === 'ONAY_BEKLIYOR')),
      kalan: gerekli === null ? null : Math.max(gerekli - tamamlanan, 0),
    },
  };
}
