import { islemKaydet } from '../lib/islemKaydi.js';
import { notSonucu, sartliHata } from '../lib/kuralAyarlari.js';
import { planDurumunuGuncelle } from '../lib/dersDurumu.js';
import { protokolSatiriSec } from '../routes/plan.js';

// Mevcut öğrencilerin geçmiş verisinin aktarımı. Elle giriş (tek ders) ve CSV ile toplu aktarım
// aynı fonksiyonlardan geçer; böylece aynı doğrulama uygulanır ve her kayıtta kaynak tutulur
// (GECMIS_AKTARIM: elle, CSV_AKTARIM: dosyadan). Aktarılan kayıtlar onay kuyruğuna düşmez, onaylı başlar.

export class AktarimHatasi extends Error {}

const DONEM_TURLERI = { GUZ: 'GUZ', 'GÜZ': 'GUZ', BAHAR: 'BAHAR', YAZ: 'YAZ' };

// "2024-2025 Güz" → { akademikYil: '2024-2025', tur: 'GUZ' }. Geçersizse null.
export function donemCoz(metin) {
  const m = String(metin ?? '').trim().toLocaleUpperCase('tr').match(/^(\d{4})\s*[-/]\s*(\d{4})\s+(\S+)$/);
  if (!m || Number(m[2]) !== Number(m[1]) + 1 || !DONEM_TURLERI[m[3]]) return null;
  return { akademikYil: `${m[1]}-${m[2]}`, tur: DONEM_TURLERI[m[3]] };
}

// Dönemi bulur; eski dönemler sistemde yoksa eklenir
export async function donemBulVeyaEkle(tx, metin) {
  const d = donemCoz(metin);
  if (!d) throw new AktarimHatasi(`Dönem anlaşılamadı: "${metin}" (örnek: 2024-2025 Güz).`);
  return (await tx.donem.findUnique({ where: { akademikYil_tur: d } })) ?? tx.donem.create({ data: d });
}

const ETKIN = { onayDurumu: { in: ['ONAY_BEKLIYOR', 'ONAYLANDI'] }, durum: { not: 'CIKARILDI' } };
const onayli = (req) => ({ onayDurumu: 'ONAYLANDI', olusturanId: req.kullanici.id, onaylayanId: req.kullanici.id, onayTarihi: new Date() });

// Öğrencinin geçmişte aldığı bir dersi notuyla aktarır.
// Ders planda yoksa plana eklenir; harfNotu 'MUAF' ise ders muaf sayılır (dönem gerekmez);
// harfNotu boşsa ders o dönem alınmış ama notu henüz yok demektir.
// Şartlı harf notunda (ör. DC) transkriptteki sonuç (sartliSonuc: GECTI / KALDI) da verilmelidir.
// Aynı dersin aynı dönemi zaten girilmişse { atlandi: true } döner (dosya iki kez yüklenirse kayıt çoğalmaz).
export async function gecmisDersAktar(tx, req, { ogrenci, ders, donem, harfNotu, sartliSonuc, kaynak }) {
  const muaf = harfNotu === 'MUAF';
  let notBilgisi = { harfNotu: null, sonuc: 'ALINDI' };
  if (harfNotu && !muaf) {
    const sonuc = await notSonucu(harfNotu, tx, sartliSonuc);
    if (!sonuc) throw new AktarimHatasi(`Harf notu tanımlı değil: ${harfNotu}.`);
    if (sonuc === 'SARTLI') throw new AktarimHatasi(sartliHata(harfNotu));
    notBilgisi = { harfNotu, sonuc };
  }
  if (!muaf && !donem) throw new AktarimHatasi('Dönem yazın.');

  let plan = await tx.planDersi.findFirst({ where: { ogrenciId: ogrenci.id, dersId: ders.id, ...ETKIN } });
  if (plan?.onayDurumu === 'ONAY_BEKLIYOR') throw new AktarimHatasi(`${ders.kod} için onay bekleyen bir ders seçimi var; önce onu sonuçlandırın.`);
  if (plan?.durum === 'MUAF') {
    if (muaf) return { atlandi: true };
    throw new AktarimHatasi(`${ders.kod} bu öğrencide muaf sayılmış; not girilemez.`);
  }
  if (muaf && plan && plan.durum !== 'PLANLANDI') throw new AktarimHatasi(`${ders.kod} alınmış veya geçilmiş; muaf sayılamaz.`);
  // Öğrencinin ya da koordinatörün eklediği plan satırı muafiyet formuyla muaf sayılır (veritabanı da ister)
  if (muaf && plan && !['GECMIS_AKTARIM', 'CSV_AKTARIM'].includes(plan.kaynak)) {
    throw new AktarimHatasi(`${ders.kod} planda zaten var; muafiyeti ders planındaki "Muaf say" işlemiyle (muafiyet formuyla) girin.`);
  }

  const yeniPlan = !plan;
  if (yeniPlan) {
    plan = await tx.planDersi.create({
      data: {
        ogrenciId: ogrenci.id, dersId: ders.id, protokolSatiriId: await protokolSatiriSec(tx, ogrenci, ders),
        kaynak, durum: muaf ? 'MUAF' : 'PLANLANDI', ...onayli(req),
      },
    });
  } else if (muaf) {
    plan = await tx.planDersi.update({ where: { id: plan.id }, data: { durum: 'MUAF' } });
  }

  let deneme = null;
  if (!muaf) {
    const onceki = await tx.dersDenemesi.findFirst({ where: { planDersiId: plan.id, alinanDonemId: donem.id, onayDurumu: { in: ['ONAY_BEKLIYOR', 'ONAYLANDI'] } } });
    if (onceki) return { atlandi: true };
    deneme = await tx.dersDenemesi.create({
      data: {
        planDersiId: plan.id, alinanDonemId: donem.id, ...notBilgisi,
        gecilenDonemId: notBilgisi.sonuc === 'GECTI' ? donem.id : null, kaynak, ...onayli(req),
      },
    });
    await planDurumunuGuncelle(tx, plan.id);
  }

  await islemKaydet({
    kullaniciId: req.kullanici.id, eylem: kaynak === 'CSV_AKTARIM' ? 'CSV_DERS_AKTARILDI' : 'GECMIS_DERS_AKTARILDI',
    varlik: deneme ? 'DersDenemesi' : 'PlanDersi', varlikId: deneme?.id ?? plan.id,
    yeniDeger: {
      ogrenci: ogrenci.ogrenciNo, ders: ders.kod, donem: donem ? `${donem.akademikYil} ${donem.tur}` : null,
      harfNotu: muaf ? 'MUAF' : notBilgisi.harfNotu, sonuc: muaf ? 'MUAF' : notBilgisi.sonuc, plandaYeni: yeniPlan, kaynak,
    },
    ipAdresi: req.ip,
  }, tx);
  return { plan, deneme };
}
