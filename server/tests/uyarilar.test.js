import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import request from 'supertest';
import { app } from '../src/app.js';
import { prisma } from '../src/lib/prisma.js';
import { ayar, ayarSurumu } from '../src/lib/kuralAyarlari.js';
import { kurallariDegerlendir } from '../src/services/kuralMotoru.js';

// Kural motoru: anadal GANO, izinli dönem, azami süre, kayıt dondurma, yandal sertifikası,
// uyarı kapatma, kararlar ve ayar sürümüyle saklanan uyarılar.

const SIFRE = process.env.DEMO_SIFRE || 'Demo.2026!';

async function girisYapan(eposta) {
  const ajan = request.agent(app);
  const yanit = await ajan.post('/api/kimlik/giris').send({ eposta, sifre: SIFRE });
  expect(yanit.status).toBe(200);
  const csrf = yanit.headers['set-cookie'].find((c) => c.startsWith('csrf=')).split(';')[0].slice(5);
  return { ajan, csrf };
}
const post = (k, yol, govde = {}) => k.ajan.post(yol).set('X-CSRF-Token', k.csrf).send(govde);

let koordinator;
let baskan;
let bolumler;
let donem; // 'YYYY-YYYY TUR' → dönem
const ek = String(Date.now()).slice(-7);

const kart = async (id) => (await koordinator.ajan.get(`/api/ogrenciler/${id}/kart`)).body.kart;
const acikUyarilar = async (id, kod) => (await kart(id)).uyarilar.filter((u) => u.durum === 'ACIK' && (!kod || u.kuralKodu === kod));

async function ogrenciEkle(no, programTuru, bolumKodu, kabul) {
  const yanit = await post(koordinator, '/api/ogrenciler', {
    ogrenciNo: no, adSoyad: 'Kural Deneme', eposta: `kural${no}@ornek.edu.tr`, programTuru,
    anadalBolumId: bolumler.find((b) => b.kod === bolumKodu).id, kabulDonemId: donem[kabul].id,
  });
  expect(yanit.status).toBe(201);
  return yanit.body.ogrenci.id;
}

beforeAll(async () => {
  await prisma.kullanici.updateMany({ data: { hataliGirisSayisi: 0, kilitliBitis: null } });
  koordinator = await girisYapan('koordinator@ornek.edu.tr');
  baskan = await girisYapan('baskan@ornek.edu.tr');
  const secenekler = (await koordinator.ajan.get('/api/secenekler')).body;
  bolumler = secenekler.bolumler;
  donem = Object.fromEntries(secenekler.donemler.map((d) => [`${d.akademikYil} ${d.tur}`, d]));
});
afterAll(() => prisma.$disconnect());

describe('ÇAP: anadal GANO (Ç2) ve sürümlü uyarı', () => {
  let id;
  beforeAll(async () => { id = await ogrenciEkle(`5${ek}1`, 'CAP', 'EEM', '2025-2026 GUZ'); });

  // Yönerge Md. 9/1-e: GANO bir defaya mahsus 2,50'nin altına bile düşebilir; ikinci kez 2,72'nin altına düşerse kayıt silinir.
  it('GANO ilk düşüşte 2,50 altında olsa da yalnız uyarı; uyarı kullanılan ayar sürümünü saklar', async () => {
    const yanit = await post(koordinator, `/api/ogrenciler/${id}/gano`, {
      donemId: donem['2025-2026 GUZ'].id, deger: '2,40', kaynak: 'TRANSKRIPT',
    });
    expect(yanit.status).toBe(201);
    const [uyari] = await acikUyarilar(id, 'Ç2');
    expect(uyari.hesaplananDeger.seviye).toBe('UYARI');
    expect(uyari.mesaj).toMatch(/İlk düşüş/);
    const esik = await ayarSurumu('cap.anadal_gano_esik');
    expect(uyari.ayarlar.map((a) => a.kuralAyari.id)).toContain(esik.id);
    expect(uyari.guncel).toBe(true);
  });

  it('aynı dönem için ikinci GANO girilemez; yalnız koordinatör girer', async () => {
    const govde = { donemId: donem['2025-2026 GUZ'].id, deger: 3, kaynak: 'TRANSKRIPT' };
    expect((await post(koordinator, `/api/ogrenciler/${id}/gano`, govde)).status).toBe(409);
    expect((await post(baskan, `/api/ogrenciler/${id}/gano`, govde)).status).toBe(403);
    expect((await post(koordinator, `/api/ogrenciler/${id}/gano`, { ...govde, donemId: donem['2025-2026 BAHAR'].id, deger: '4,5' })).status).toBe(400);
  });

  it('ikinci kez eşiğin altına düşünce kayıt silme uyarısı; önceki uyarı olduğu gibi kalır', async () => {
    await post(koordinator, `/api/ogrenciler/${id}/gano`, { donemId: donem['2025-2026 BAHAR'].id, deger: 2.6, kaynak: 'OGRENCI_ISLERI' });
    const uyarilar = await acikUyarilar(id, 'Ç2');
    expect(uyarilar).toHaveLength(2);
    expect(uyarilar.find((u) => u.hesaplananDeger.seviye === 'KAYIT_SILME').mesaj).toMatch(/ikinci kez/);
    // Eski uyarı bugünkü kontrolde artık çıkmıyor: güncel değil olarak işaretlenir, silinmez
    expect(uyarilar.find((u) => u.hesaplananDeger.seviye === 'UYARI').guncel).toBe(false);
  });

  it('ayar değişince yeni kontrol yeni sürümle yapılır, eski uyarı değişmez', async () => {
    // İleri tarihli bir alt sınır sürümü (YÖK yorumu gibi): o tarihte yapılan kontrol yeni sürümü kullanır
    const tarih = `${2100 + Math.floor(Math.random() * 800)}-0${1 + Math.floor(Math.random() * 8)}-1${Math.floor(Math.random() * 9)}`;
    const oTarih = new Date(`${tarih}T12:00:00+03:00`);
    const yeniDeger = (await ayar('cap.anadal_gano_alt_sinir', oTarih)) === 2.7 ? 2.65 : 2.7;
    const surum = await post(koordinator, '/api/kural-ayarlari', {
      anahtar: 'cap.anadal_gano_alt_sinir', deger: String(yeniDeger).replace('.', ','), dayanak: 'ÇAP Yön. Md. 9/1-e (test)', gecerlilikBaslangic: tarih,
    });
    expect(surum.status).toBe(201);

    const oncekiUyarilar = await acikUyarilar(id, 'Ç2');
    const sonuc = (await kurallariDegerlendir(id, { tarih: oTarih })).find((s) => s.kod === 'Ç2');
    expect(sonuc.ayarIdleri).toContain(surum.body.surum.id);
    expect(sonuc.mesaj).toMatch(/alt sınır/); // 2,60 yeni alt sınırın altında

    // Kayıtlı uyarılar aynı kaldı
    expect(await acikUyarilar(id, 'Ç2')).toEqual(oncekiUyarilar);
  });

  it('koordinatör uyarıyı açıklamayla kapatır; ikinci kez kapatılamaz, bölüm başkanı kapatamaz', async () => {
    const eski = (await acikUyarilar(id, 'Ç2')).find((u) => u.guncel === false);
    expect((await post(baskan, `/api/uyarilar/${eski.id}/kapat`, { aciklama: 'Deneme' })).status).toBe(403);
    expect((await post(koordinator, `/api/uyarilar/${eski.id}/kapat`, { aciklama: 'Yeni GANO ile güncellendi' })).status).toBe(200);
    expect((await post(koordinator, `/api/uyarilar/${eski.id}/kapat`, { aciklama: 'Tekrar' })).status).toBe(409);
    const kapali = (await kart(id)).uyarilar.find((u) => u.id === eski.id);
    expect(kapali.durum).toBe('KAPATILDI');
    expect(kapali.mesaj).toBe(eski.mesaj);
  });

  it('GANO kaydı gerekçeyle iptal edilir (silinmez)', async () => {
    const g = (await kart(id)).ganoKayitlari.find((x) => x.deger === 2.6);
    expect((await post(koordinator, `/api/gano/${g.id}/iptal`, { gerekce: 'Yanlış dönem girildi' })).status).toBe(200);
    const sonra = (await kart(id)).ganoKayitlari.find((x) => x.id === g.id);
    expect(sonra.iptal).toBe(true);
  });
});

describe('ÇAP: ders almama (Ç3), azami süre (Ç5), kayıt dondurma (Ç4)', () => {
  let id;
  beforeAll(async () => { id = await ogrenciEkle(`5${ek}2`, 'CAP', 'EEM', '2024-2025 GUZ'); });

  // Tüm öğrencileri kontrol eder; test veritabanı silinmediği için her çalıştırmada büyür, süre uzun tutulur.
  it('üst üste iki dönem ders almayan öğrenci için kayıt silme uyarısı', async () => {
    await post(koordinator, '/api/kurallar/kontrol');
    const [uyari] = await acikUyarilar(id, 'Ç3');
    expect(uyari.hesaplananDeger.seviye).toBe('KAYIT_SILME');
  }, 120_000);

  it('mazeretli dönem ders almama hesabına girmez', async () => {
    const yanit = await post(koordinator, `/api/ogrenciler/${id}/izinler`, {
      donemId: donem['2025-2026 BAHAR'].id, tur: 'MAZERET', aciklama: 'Sağlık raporu',
    });
    expect(yanit.status).toBe(201);
    expect((await kurallariDegerlendir(id)).some((s) => s.kod === 'Ç3')).toBe(false);
  });

  it('azami süre aşılınca ilişik kesme uyarısı; kaydı dondurulan öğrencide süre kontrolü durur', async () => {
    const ileri = new Date('2031-10-15T12:00:00+03:00'); // kabulden 15 dönem sonra
    const c5 = (await kurallariDegerlendir(id, { tarih: ileri })).find((s) => s.kod === 'Ç5');
    expect(c5.seviye).toBe('KAYIT_SILME');
    expect(c5.deger.azamiDonem).toBe((await ayar('cap.azami_sure_yil_4yillik')) * 2);

    expect((await post(koordinator, `/api/ogrenciler/${id}/durum`, { durum: 'DONDURULMUS', gerekce: 'Yönetim kurulu kararı' })).status).toBe(200);
    const sonuc = await kurallariDegerlendir(id, { tarih: ileri });
    expect(sonuc.some((s) => ['Ç3', 'Ç5'].includes(s.kod))).toBe(false);
  });
});

describe('Yandal: ders planı (Y1), sertifika (Y5), kararlar ve yeniden kayıt (Y7)', () => {
  let id;
  const no = `5${ek}3`;
  const dersler = ['3301454', '3301552', '3301553', '3301654', '3301156', '3301351', '3301352']; // 33 AKTS, 7 ders

  beforeAll(async () => { id = await ogrenciEkle(no, 'YDP', 'MAK', '2025-2026 GUZ'); });

  it('plan yandal şartının altındaysa uyarı', async () => {
    const ders = await prisma.ders.findUnique({ where: { kod: dersler[0] } });
    await post(koordinator, `/api/ogrenciler/${id}/plan`, { dersId: ders.id, gerekce: 'Yandal ders listesi' });
    const [uyari] = await acikUyarilar(id, 'Y1');
    expect(uyari.mesaj).toMatch(/en az/);
  });

  it('tüm dersler geçilip anadal mezuniyeti girilince sertifika uyarısı; koordinatör kararı verir', async () => {
    for (const kod of dersler.slice(1)) {
      const ders = await prisma.ders.findUnique({ where: { kod } });
      await post(koordinator, `/api/ogrenciler/${id}/plan`, { dersId: ders.id, gerekce: 'Yandal ders listesi' });
    }
    const planlar = (await kart(id)).planDersleri;
    for (const p of planlar) {
      const yanit = await post(koordinator, `/api/ogrenciler/${id}/denemeler`, {
        planDersiId: p.id, donemId: donem['2025-2026 GUZ'].id, harfNotu: 'BB', gecmisAktarim: true,
      });
      expect(yanit.status).toBe(201);
    }
    expect(await acikUyarilar(id, 'Y5')).toHaveLength(0); // anadal mezuniyeti henüz yok

    const mezuniyet = await post(koordinator, `/api/ogrenciler/${id}/anadal-mezuniyeti`, { donemId: donem['2025-2026 BAHAR'].id, gerekce: 'Anadal diploması' });
    expect(mezuniyet.status).toBe(200);
    const [uyari] = await acikUyarilar(id, 'Y5');
    expect(uyari.hesaplananDeger.seviye).toBe('SERTIFIKA');

    // Bölüm başkanı karar veremez
    expect((await post(baskan, `/api/ogrenciler/${id}/kararlar`, { tur: 'SERTIFIKA', gerekce: 'Deneme' })).status).toBe(403);
    // Mezuniyet kararı yandal öğrencisine uygun değil
    expect((await post(koordinator, `/api/ogrenciler/${id}/kararlar`, { tur: 'MEZUNIYET', gerekce: 'Deneme' })).status).toBe(409);

    const karar = await post(koordinator, `/api/ogrenciler/${id}/kararlar`, { tur: 'SERTIFIKA', gerekce: 'Yönetim kurulu kararı', uyariId: uyari.id });
    expect(karar.status).toBe(201);
    const sonra = await kart(id);
    expect(sonra.durum).toBe('SERTIFIKA_ALDI');
    expect(sonra.uyarilar.find((u) => u.id === uyari.id).durum).toBe('KAPATILDI');
    expect(sonra.kararlar[0].tur).toBe('SERTIFIKA');
  });

  it('karar gerekçeyle iptal edilir, öğrenci önceki durumuna döner', async () => {
    const [karar] = (await kart(id)).kararlar;
    expect((await post(koordinator, `/api/kararlar/${karar.id}/iptal`, { gerekce: 'Yanlış öğrenci' })).status).toBe(200);
    const sonra = await kart(id);
    expect(sonra.durum).toBe('AKTIF');
    expect(sonra.kararlar.find((k) => k.id === karar.id).iptal).toBe(true);
  });

  it('kaydı silinen yandal öğrencisi aynı yandala yeniden eklenemez', async () => {
    expect((await post(koordinator, `/api/ogrenciler/${id}/kararlar`, { tur: 'KAYIT_SILME', gerekce: 'Öğrencinin isteği' })).status).toBe(201);
    const tekrar = await post(koordinator, '/api/ogrenciler', {
      ogrenciNo: no, adSoyad: 'Kural Deneme', eposta: `yeni${no}@ornek.edu.tr`, programTuru: 'YDP',
      anadalBolumId: bolumler.find((b) => b.kod === 'MAK').id, kabulDonemId: donem['2026-2027 GUZ'].id,
    });
    expect(tekrar.status).toBe(409);
    expect(tekrar.body.hata).toMatch(/7\/11/);
  });

  it('kayıtlı öğrenci ikinci bir programa eklenemez (S1)', async () => {
    const tekrar = await post(koordinator, '/api/ogrenciler', {
      ogrenciNo: `5${ek}1`, adSoyad: 'Kural Deneme', eposta: `baska${ek}@ornek.edu.tr`, programTuru: 'YDP',
      anadalBolumId: bolumler.find((b) => b.kod === 'EEM').id, kabulDonemId: donem['2026-2027 GUZ'].id,
    });
    expect(tekrar.status).toBe(409);
    expect(tekrar.body.hata).toMatch(/yalnız bir programa/);
  });
});
