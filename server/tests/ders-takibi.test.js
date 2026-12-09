import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import request from 'supertest';
import { app } from '../src/app.js';
import { prisma } from '../src/lib/prisma.js';

// Ders takibi: katalog düzenleme, katalog dışı ders talebi, koordinatörün ders ekleme/çıkarma,
// seçmeli yuvaları ve muafiyet, dönem ders kaydı, transkriptli not girişi, düzeltme ve iptal.

const SIFRE = process.env.DEMO_SIFRE || 'Demo.2026!';
const YENI_SIFRE = 'Yeni.Sifre-2026x';
const PDF = Buffer.from('%PDF-1.4\n1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj\n%%EOF\n');

async function girisYapan(eposta, sifre = SIFRE) {
  const ajan = request.agent(app);
  const yanit = await ajan.post('/api/kimlik/giris').send({ eposta, sifre });
  expect(yanit.status).toBe(200);
  const csrf = yanit.headers['set-cookie'].find((c) => c.startsWith('csrf=')).split(';')[0].slice(5);
  // Geçici şifreyle açılan hesap önce şifresini değiştirir
  if (yanit.body.kullanici.sifreDegistirmeli) {
    const degistir = await ajan.post('/api/kimlik/sifre').set('X-CSRF-Token', csrf).send({ mevcutSifre: sifre, yeniSifre: YENI_SIFRE });
    expect(degistir.status).toBe(200);
  }
  return { ajan, csrf };
}
const post = (k, yol, govde = {}) => k.ajan.post(yol).set('X-CSRF-Token', k.csrf).send(govde);
const put = (k, yol, govde = {}) => k.ajan.put(yol).set('X-CSRF-Token', k.csrf).send(govde);
const belgeYukle = (k, tur, donemId) => {
  const istek = k.ajan.post('/api/belgeler').set('X-CSRF-Token', k.csrf).field('tur', tur);
  if (donemId) istek.field('donemId', donemId);
  return istek.attach('dosya', PDF, `${tur.toLowerCase()}.pdf`);
};

let koordinator;
let baskan;
let ogrenci;
let ogrenciId;
let donem; // 2026-2027 Güz
const ek = String(Date.now()).slice(-7);

const kart = async () => (await koordinator.ajan.get(`/api/ogrenciler/${ogrenciId}/kart`)).body.kart;
const planSatiri = async (kod) => (await kart()).planDersleri.find((p) => p.ders.kod === kod && p.onayDurumu !== 'REDDEDILDI');
const dersBul = async (kod) => prisma.ders.findUnique({ where: { kod } });

beforeAll(async () => {
  await prisma.kullanici.updateMany({ data: { hataliGirisSayisi: 0, kilitliBitis: null } });
  koordinator = await girisYapan('koordinator@ornek.edu.tr');
  baskan = await girisYapan('baskan@ornek.edu.tr');
  const { bolumler, donemler } = (await koordinator.ajan.get('/api/secenekler')).body;
  donem = donemler.find((d) => d.akademikYil === '2026-2027' && d.tur === 'GUZ');
  const eklenen = await post(koordinator, '/api/ogrenciler', {
    ogrenciNo: `6${ek}0`, adSoyad: 'Takip Deneme', eposta: `takip${ek}@ornek.edu.tr`, programTuru: 'CAP',
    anadalBolumId: bolumler.find((b) => b.kod === 'EEM').id, kabulDonemId: donem.id,
  });
  ogrenciId = eklenen.body.ogrenci.id;
  const hesap = await post(koordinator, `/api/ogrenciler/${ogrenciId}/hesap`);
  ogrenci = await girisYapan(eklenen.body.ogrenci.eposta, hesap.body.geciciSifre);
});
afterAll(() => prisma.$disconnect());

describe('Ders kataloğu düzenleme', () => {
  const kod = `T${ek}`;
  let dersId;

  it('koordinatör ders ekler; aynı kod ikinci kez eklenemez', async () => {
    const yanit = await post(koordinator, '/api/katalog', { kod, ad: 'Test Dersi', akts: 4, yariyil: 5, tur: 'TEKNIK_SECMELI' });
    expect(yanit.status).toBe(201);
    dersId = yanit.body.ders.id;
    expect((await post(koordinator, '/api/katalog', { kod, ad: 'Başka', akts: 4, yariyil: 5, tur: 'ZORUNLU' })).status).toBe(409);
  });

  it('öğrenci ve bölüm başkanı kataloğu değiştiremez', async () => {
    expect((await post(ogrenci, '/api/katalog', { kod: `X${ek}`, ad: 'X', akts: 4, yariyil: 5, tur: 'ZORUNLU' })).status).toBe(403);
    expect((await put(baskan, `/api/katalog/${dersId}`, { akts: 5 })).status).toBe(403);
  });

  it('güncelleme eski ve yeni değeriyle kaydedilir; pasif ders öğrenci kataloğunda görünmez', async () => {
    expect((await put(koordinator, `/api/katalog/${dersId}`, { akts: 5 })).body.ders.akts).toBe(5);
    const islem = await prisma.islemKaydi.findFirst({ where: { eylem: 'DERS_GUNCELLENDI', varlikId: dersId } });
    expect(islem.eskiDeger).toEqual({ akts: 4 });
    expect(islem.yeniDeger).toMatchObject({ akts: 5 });

    await put(koordinator, `/api/katalog/${dersId}`, { aktif: false });
    const ogrenciKatalogu = (await ogrenci.ajan.get('/api/katalog')).body.dersler;
    expect(ogrenciKatalogu.some((d) => d.kod === kod)).toBe(false);
    const tumu = (await koordinator.ajan.get('/api/katalog?tumu=1')).body.dersler;
    expect(tumu.find((d) => d.kod === kod).aktif).toBe(false);
  });

  it('geçersiz değer anlaşılır hatayla reddedilir', async () => {
    const yanit = await post(koordinator, '/api/katalog', { kod: `Y${ek}`, ad: 'Yeni Ders', akts: 99, yariyil: 5, tur: 'ZORUNLU' });
    expect(yanit.status).toBe(400);
    expect(yanit.body.hata).toMatch(/AKTS/);
  });
});

describe('Katalog dışı ders talebi', () => {
  it('öğrenci talep gönderir; koordinatör kabul edince ders kataloğa ve öğrencinin planına girer', async () => {
    const kod = `K${ek}`;
    const talep = await post(ogrenci, '/api/ders-talepleri', { dersKodu: kod, dersAdi: 'Yaz Okulu Dersi', akts: 3, aciklama: 'Başka üniversitede aldım' });
    expect(talep.status).toBe(201);
    expect((await ogrenci.ajan.get('/api/ders-talepleri')).body.talepler).toHaveLength(1);

    const yanit = await post(koordinator, `/api/ders-talepleri/${talep.body.talep.id}/yanit`, {
      karar: 'KABUL', ders: { kod, ad: 'Yaz Okulu Dersi', akts: 3, yariyil: 6, tur: 'TEKNIK_SECMELI' },
    });
    expect(yanit.status).toBe(200);
    const satir = await planSatiri(kod);
    expect(satir).toMatchObject({ onayDurumu: 'ONAYLANDI', kaynak: 'KOORDINATOR' });
    expect(satir.eklemeGerekcesi).toMatch(/talebi/);
    expect((await post(koordinator, `/api/ders-talepleri/${talep.body.talep.id}/yanit`, { karar: 'RED', yanit: 'tekrar' })).status).toBe(409);
  });
});

describe('Koordinatörün ders ekleme ve çıkarması', () => {
  it('gerekçesiz ders eklenemez; gerekçeyle eklenen ders onaylı başlar', async () => {
    const ders = await dersBul('3301352');
    expect((await post(koordinator, `/api/ogrenciler/${ogrenciId}/plan`, { dersId: ders.id })).status).toBe(400);
    const yanit = await post(koordinator, `/api/ogrenciler/${ogrenciId}/plan`, { dersId: ders.id, gerekce: 'Bölüm ders listesi değişti' });
    expect(yanit.status).toBe(201);
    expect(yanit.body.plan.onayDurumu).toBe('ONAYLANDI');
    expect(yanit.body.plan.protokolSatiriId).not.toBeNull();
  });

  it('ders gerekçe ve tarihle listeden çıkarılır; satır arşivde kalır', async () => {
    const satir = await planSatiri('3301352');
    const yanit = await post(koordinator, `/api/plan/${satir.id}/cikar`, { gerekce: 'Protokolden kaldırıldı' });
    expect(yanit.body.plan).toMatchObject({ durum: 'CIKARILDI', cikarmaGerekcesi: 'Protokolden kaldırıldı' });
    expect(yanit.body.plan.cikarmaTarihi).toBeTruthy();
  });

  it('geçilmiş ders listeden çıkarılamaz', async () => {
    const mehmet = await prisma.ogrenci.findUnique({ where: { ogrenciNo: '214301002' } });
    const gecen = await prisma.planDersi.findFirst({ where: { ogrenciId: mehmet.id, durum: 'GECTI' } });
    const yanit = await post(koordinator, `/api/plan/${gecen.id}/cikar`, { gerekce: 'deneme' });
    expect(yanit.status).toBe(409);
  });

  it('seçmeli ders, protokoldeki boş seçmeli yuvasına yerleşir', async () => {
    const ders = await dersBul('3301561'); // Sinyal İşleme, 5. yarıyıl teknik seçmeli
    const yanit = await post(ogrenci, '/api/plan', { dersId: ders.id });
    const k = await kart();
    const yuva = k.protokol.satirlar.find((s) => s.id === yanit.body.plan.protokolSatiriId);
    expect(yuva.yuvaAdi).toMatch(/Seçmeli/i);
    expect(yuva.yariyil).toBe(5);
    expect(yuva.karsilayan.kod).toBe('3301561');
    expect(k.protokol.ozelSartlar).toHaveLength(8);
  });

  it('özel şartlı ders onaylı muafiyet formuyla muaf sayılır', async () => {
    const satir = await planSatiri('3301561');
    await post(koordinator, `/api/plan/${satir.id}/karar`, { karar: 'ONAYLA' });
    const form = await belgeYukle(ogrenci, 'MUAFIYET_FORMU');
    // Onaylanmamış formla muafiyet olmaz
    expect((await post(koordinator, `/api/plan/${satir.id}/muaf`, { belgeId: form.body.belge.id, gerekce: 'Özel şart 2' })).status).toBe(400);
    await post(koordinator, `/api/belgeler/${form.body.belge.id}/karar`, { karar: 'ONAYLA' });
    const yanit = await post(koordinator, `/api/plan/${satir.id}/muaf`, { belgeId: form.body.belge.id, gerekce: 'Özel şart 2: EEM Sayısal Sinyal İşleme' });
    expect(yanit.body.plan.durum).toBe('MUAF');
    expect((await kart()).akts.tamamlanan).toBe(4);
  });
});

describe('Dönem ders kaydı ve not girişi', () => {
  let satir;

  it('öğrenci onaylı dersi o dönem aldığını girer; koordinatör onaylayınca ders "alındı" olur', async () => {
    const ders = await dersBul('3301156');
    const plan = await post(ogrenci, '/api/plan', { dersId: ders.id });
    await post(koordinator, `/api/plan/${plan.body.plan.id}/karar`, { karar: 'ONAYLA' });

    const kayit = await post(ogrenci, '/api/denemeler', { planDersiId: plan.body.plan.id, donemId: donem.id });
    expect(kayit.status).toBe(201);
    expect(kayit.body.deneme.onayDurumu).toBe('ONAY_BEKLIYOR');
    const { denemeler } = (await koordinator.ajan.get('/api/onay-bekleyenler')).body;
    expect(denemeler.some((d) => d.id === kayit.body.deneme.id)).toBe(true);

    await post(koordinator, `/api/denemeler/${kayit.body.deneme.id}/karar`, { karar: 'ONAYLA' });
    satir = await planSatiri('3301156');
    expect(satir.durum).toBe('ALINDI');
  });

  it('transkript yüklenmeden not onaya gönderilemez (S2)', async () => {
    const yanit = await post(ogrenci, '/api/not-girisleri', { donemId: donem.id, notlar: [{ denemeId: satir.denemeler[0].id, harfNotu: 'BA' }] });
    expect(yanit.status).toBe(400);
    expect(yanit.body.hata).toMatch(/transkript/i);
  });

  it('transkriptle girilen not onaylanınca denemeye yazılır ve ders "geçti" olur', async () => {
    expect((await belgeYukle(ogrenci, 'CAP_YDP_TRANSKRIPTI')).status).toBe(400); // dönemsiz transkript olmaz
    expect((await belgeYukle(ogrenci, 'CAP_YDP_TRANSKRIPTI', donem.id)).status).toBe(201);
    expect((await post(ogrenci, '/api/not-girisleri', { donemId: donem.id, notlar: [{ denemeId: satir.denemeler[0].id, harfNotu: 'ZZ' }] })).status).toBe(400);

    const giris = await post(ogrenci, '/api/not-girisleri', { donemId: donem.id, notlar: [{ denemeId: satir.denemeler[0].id, harfNotu: 'BA' }] });
    expect(giris.status).toBe(201);
    expect((await post(ogrenci, `/api/not-girisleri/${giris.body.girisler[0].id}/karar`, { karar: 'ONAYLA' })).status).toBe(403);
    expect((await post(koordinator, `/api/not-girisleri/${giris.body.girisler[0].id}/karar`, { karar: 'ONAYLA' })).status).toBe(200);

    satir = await planSatiri('3301156');
    expect(satir.durum).toBe('GECTI');
    expect(satir.denemeler[0]).toMatchObject({ harfNotu: 'BA', sonuc: 'GECTI' });
    expect(satir.denemeler[0].gecilenDonem.akademikYil).toBe('2026-2027');
  });

  it('koordinatör notu gerekçeyle düzeltir; eski ve yeni değer kaydedilir', async () => {
    const id = satir.denemeler[0].id;
    expect((await post(koordinator, `/api/denemeler/${id}/duzelt`, { harfNotu: 'FF' })).status).toBe(400);
    const yanit = await post(koordinator, `/api/denemeler/${id}/duzelt`, { harfNotu: 'FF', gerekce: 'Transkriptte FF yazıyor' });
    expect(yanit.body.deneme).toMatchObject({ harfNotu: 'FF', sonuc: 'KALDI', gecilenDonemId: null });
    expect((await planSatiri('3301156')).durum).toBe('KALDI');
    const islem = await prisma.islemKaydi.findFirst({ where: { eylem: 'DENEME_DUZELTILDI', varlikId: id } });
    expect(islem.eskiDeger).toMatchObject({ harfNotu: 'BA', sonuc: 'GECTI' });
    expect(islem.yeniDeger).toMatchObject({ harfNotu: 'FF', sonuc: 'KALDI', gerekce: 'Transkriptte FF yazıyor' });
  });

  it('hatalı deneme gerekçeyle iptal edilir, arşivde kalır; ders yeniden planlanmış olur', async () => {
    const id = satir.denemeler[0].id;
    const yanit = await post(koordinator, `/api/denemeler/${id}/iptal`, { gerekce: 'Yanlış dönem girilmiş' });
    expect(yanit.body.deneme.onayDurumu).toBe('IPTAL');
    const guncel = await planSatiri('3301156');
    expect(guncel.durum).toBe('PLANLANDI');
    expect(guncel.denemeler[0].onayDurumu).toBe('IPTAL');
  });

  it('bölüm başkanı onay kuyruğunu görür ama karar veremez', async () => {
    expect((await baskan.ajan.get('/api/onay-bekleyenler')).status).toBe(200);
    const deneme = await prisma.dersDenemesi.findFirst({ where: { onayDurumu: 'ONAYLANDI' } });
    expect((await post(baskan, `/api/denemeler/${deneme.id}/iptal`, { gerekce: 'deneme' })).status).toBe(403);
  });
});

// Selçuk Üniversitesi Eğitim-Öğretim ve Sınav Yönetmeliği (2023) Md. 13 ve 15: DD ve FD yoktur;
// DC şartlı geçerdir (dönem ortalamasına bağlı), sonucu koordinatör transkripte bakarak seçer.
describe('Şartlı geçer notu (DC)', () => {
  let satir;

  it('harf notları yönetmelikle uyumlu: DD ve FD yok, DC şartlı', async () => {
    const { harfNotlari, sartliHarfler } = (await ogrenci.ajan.get('/api/donemler')).body;
    expect(harfNotlari).toEqual(expect.arrayContaining(['AA', 'BA', 'BB', 'CB', 'CC', 'DC', 'FF', 'F']));
    expect(harfNotlari).not.toContain('DD');
    expect(harfNotlari).not.toContain('FD');
    expect(sartliHarfler).toEqual(['DC']);
  });

  it('öğrencinin DC notu, koordinatör transkriptteki sonucu seçmeden onaylanamaz', async () => {
    const ders = await dersBul('3301353');
    const plan = await post(ogrenci, '/api/plan', { dersId: ders.id });
    await post(koordinator, `/api/plan/${plan.body.plan.id}/karar`, { karar: 'ONAYLA' });
    const kayit = await post(ogrenci, '/api/denemeler', { planDersiId: plan.body.plan.id, donemId: donem.id });
    await post(koordinator, `/api/denemeler/${kayit.body.deneme.id}/karar`, { karar: 'ONAYLA' });
    // Bu dönemin transkripti önceki bölümde yüklendi
    const giris = await post(ogrenci, '/api/not-girisleri', { donemId: donem.id, notlar: [{ denemeId: kayit.body.deneme.id, harfNotu: 'DC' }] });
    expect(giris.status).toBe(201);
    expect((await koordinator.ajan.get('/api/onay-bekleyenler')).body.sartliHarfler).toEqual(['DC']);
    const id = giris.body.girisler[0].id;
    const sonucsuz = await post(koordinator, `/api/not-girisleri/${id}/karar`, { karar: 'ONAYLA' });
    expect(sonucsuz.status).toBe(400);
    expect(sonucsuz.body.hata).toMatch(/şartlı/);
    expect((await post(koordinator, `/api/not-girisleri/${id}/karar`, { karar: 'ONAYLA', sartliSonuc: 'KALDI' })).status).toBe(200);

    satir = await planSatiri('3301353');
    expect(satir.durum).toBe('KALDI');
    expect(satir.denemeler[0]).toMatchObject({ harfNotu: 'DC', sonuc: 'KALDI' });
  });

  it('koordinatör DC notunu düzeltirken de sonucu seçer', async () => {
    const id = satir.denemeler[0].id;
    expect((await post(koordinator, `/api/denemeler/${id}/duzelt`, { harfNotu: 'DC', gerekce: 'YANO 2,50 üstü' })).status).toBe(400);
    const yanit = await post(koordinator, `/api/denemeler/${id}/duzelt`, { harfNotu: 'DC', sartliSonuc: 'GECTI', gerekce: 'YANO 2,50 üstü' });
    expect(yanit.body.deneme).toMatchObject({ harfNotu: 'DC', sonuc: 'GECTI' });
    expect((await planSatiri('3301353')).durum).toBe('GECTI');
  });
});
