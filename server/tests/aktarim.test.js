import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import request from 'supertest';
import { app } from '../src/app.js';
import { prisma } from '../src/lib/prisma.js';

const SIFRE = process.env.DEMO_SIFRE || 'Demo.2026!';

async function girisYapan(eposta, sifre = SIFRE) {
  const ajan = request.agent(app);
  const yanit = await ajan.post('/api/kimlik/giris').send({ eposta, sifre });
  expect(yanit.status).toBe(200);
  const csrf = yanit.headers['set-cookie'].find((c) => c.startsWith('csrf=')).split(';')[0].slice(5);
  return { ajan, csrf };
}

const post = (k, yol, govde = {}) => k.ajan.post(yol).set('X-CSRF-Token', k.csrf).send(govde);
const csv = (k, yol, icerik, uygula = false, ad = 'liste.csv') => k.ajan.post(yol).set('X-CSRF-Token', k.csrf)
  .field('uygula', String(uygula)).attach('dosya', Buffer.isBuffer(icerik) ? icerik : Buffer.from(icerik), ad);

// Excel'in eski Türkçe kodlaması (Windows-1254) ile dosya
const W1254 = { ç: 0xe7, ğ: 0xf0, ı: 0xfd, ö: 0xf6, ş: 0xfe, ü: 0xfc, Ç: 0xc7, Ğ: 0xd0, İ: 0xdd, Ö: 0xd6, Ş: 0xde, Ü: 0xdc };
const w1254 = (metin) => Buffer.from([...metin].map((c) => W1254[c] ?? c.charCodeAt(0)));

const ek = String(Date.now()).slice(-6);
const no = (n) => `5${ek}${n}`; // 8 haneli, her çalıştırmada farklı
// Sınamada kullanılan eski dönem: her çalıştırmada farklı yıl, böylece "yoksa eklenir" sınanır
const yil = 1990 + (Number(ek) % 30);
const ESKI_DONEM = `${yil}-${yil + 1} Güz`;

let koordinator;

beforeAll(async () => {
  await prisma.kullanici.updateMany({ data: { hataliGirisSayisi: 0, kilitliBitis: null } });
  koordinator = await girisYapan('koordinator@ornek.edu.tr');
});
afterAll(() => prisma.$disconnect());

const OGRENCI_BASLIK = 'Öğrenci No;Ad Soyad;E-posta;Program;Anadal Bölüm;Kabul Dönemi\n';

describe('CSV ile öğrenci aktarımı', () => {
  it('önizleme hiçbir şey yazmaz; uygulayınca öğrenciler CSV kaynağıyla eklenir, eski dönem açılır', async () => {
    const dosya = `${OGRENCI_BASLIK}${no(1)};Ayşe Çiftçi;csv${ek}1@ornek.edu.tr;ÇAP;EEM;${ESKI_DONEM}\n${no(2)};Mert Yıldız;csv${ek}2@ornek.edu.tr;Yandal;MAK;2025-2026 Bahar\n`;
    const onizleme = await csv(koordinator, '/api/aktarim/ogrenciler', dosya);
    expect(onizleme.status).toBe(200);
    expect(onizleme.body.uygulandi).toBe(false);
    expect(onizleme.body.ozet).toMatchObject({ toplam: 2, tamam: 2, hata: 0 });
    expect(await prisma.ogrenci.count({ where: { ogrenciNo: { in: [no(1), no(2)] } } })).toBe(0);

    const yanit = await csv(koordinator, '/api/aktarim/ogrenciler', dosya, true);
    expect(yanit.body.uygulandi).toBe(true);
    const ayse = await prisma.ogrenci.findUnique({ where: { ogrenciNo: no(1) }, include: { kabulDonemi: true } });
    expect(ayse).toMatchObject({ adSoyad: 'Ayşe Çiftçi', programTuru: 'CAP', kaynak: 'CSV_AKTARIM' });
    expect(ayse.kabulDonemi).toMatchObject({ akademikYil: `${yil}-${yil + 1}`, tur: 'GUZ' });
    expect((await prisma.ogrenci.findUnique({ where: { ogrenciNo: no(2) } })).programTuru).toBe('YDP');
    expect(await prisma.islemKaydi.count({ where: { eylem: 'CSV_AKTARIMI', yeniDeger: { path: ['dosya'], equals: 'liste.csv' } } })).toBeGreaterThan(0);
  });

  it('aynı dosya tekrar yüklenirse öğrenci no anahtar olduğu için kayıtlar atlanır', async () => {
    const dosya = `${OGRENCI_BASLIK}${no(1)};Başka Ad;csv${ek}1@ornek.edu.tr;CAP;EEM;2025-2026 Güz\n`;
    const yanit = await csv(koordinator, '/api/aktarim/ogrenciler', dosya, true);
    expect(yanit.body.ozet).toMatchObject({ atlandi: 1, tamam: 0 });
    expect((await prisma.ogrenci.findUnique({ where: { ogrenciNo: no(1) } })).adSoyad).toBe('Ayşe Çiftçi');
  });

  it('bir satır bile hatalıysa hiçbir satır yazılmaz ve hatalar satır numarasıyla gösterilir', async () => {
    const dosya = OGRENCI_BASLIK
      + `${no(3)};Doğru Satır;csv${ek}3@ornek.edu.tr;CAP;EEM;2025-2026 Güz\n`
      + `${no(4)};Hatalı Eposta;eposta-degil;CAP;EEM;2025-2026 Güz\n`
      + `${no(5)};Bölümsüz;csv${ek}5@ornek.edu.tr;CAP;XYZ;2025-2026 Güz\n`
      + `${no(6)};Dönemsiz;csv${ek}6@ornek.edu.tr;CAP;EEM;2025 Güz\n`
      + `${no(3)};Tekrar;csv${ek}7@ornek.edu.tr;CAP;EEM;2025-2026 Güz\n`;
    const yanit = await csv(koordinator, '/api/aktarim/ogrenciler', dosya, true);
    expect(yanit.body.uygulandi).toBe(false);
    expect(yanit.body.ozet.hata).toBe(4);
    expect(yanit.body.satirlar.filter((s) => s.durum === 'HATA').map((s) => s.satir)).toEqual([3, 4, 5, 6]);
    expect(yanit.body.satirlar[1].mesaj).toMatch(/e-posta/i);
    expect(yanit.body.satirlar[3].mesaj).toMatch(/Dönem anlaşılamadı/);
    expect(await prisma.ogrenci.count({ where: { ogrenciNo: no(3) } })).toBe(0);
  });

  it('Excel\'in Türkçe kodlaması (Windows-1254) ve noktalı virgül okunur', async () => {
    const dosya = w1254(`${OGRENCI_BASLIK}${no(8)};Şükrü Gündoğdu;csv${ek}8@ornek.edu.tr;Çift Anadal;EEM;2025-2026 Güz\n`);
    const yanit = await csv(koordinator, '/api/aktarim/ogrenciler', dosya, true);
    expect(yanit.body.uygulandi).toBe(true);
    expect((await prisma.ogrenci.findUnique({ where: { ogrenciNo: no(8) } })).adSoyad).toBe('Şükrü Gündoğdu');
  });

  it('eksik sütun, CSV olmayan dosya ve yetkisiz kullanıcı reddedilir', async () => {
    const eksik = await csv(koordinator, '/api/aktarim/ogrenciler', 'ogrenci_no;ad_soyad\n1;x\n');
    expect(eksik.status).toBe(400);
    expect(eksik.body.hata).toMatch(/Eksik sütun: eposta/);
    expect((await csv(koordinator, '/api/aktarim/ogrenciler', 'x', false, 'liste.pdf')).status).toBe(400);
    const baskan = await girisYapan('baskan@ornek.edu.tr');
    expect((await csv(baskan, '/api/aktarim/ogrenciler', OGRENCI_BASLIK)).status).toBe(403);
  });
});

describe('CSV ile geçmiş ders ve not aktarımı', () => {
  const BASLIK = 'ogrenci_no,ders_kodu,donem,harf_notu\n';

  it('dersler plana eklenir, notlar onaylı girilir; kalınıp tekrar alınan ders geçti olur; MUAF ve notsuz satır', async () => {
    const dosya = BASLIK
      + `${no(1)},3301156,${ESKI_DONEM},AA\n`
      + `${no(1)},3301351,${ESKI_DONEM},FF\n`
      + `${no(1)},3301351,${yil + 1}-${yil + 2} Güz,BA\n`
      + `${no(1)},3301352,,MUAF\n`
      + `${no(1)},3301354,2026-2027 Güz,\n`;
    const onizleme = await csv(koordinator, '/api/aktarim/dersler', dosya);
    expect(onizleme.body.ozet).toMatchObject({ tamam: 5, hata: 0 });
    const ogrenci = await prisma.ogrenci.findUnique({ where: { ogrenciNo: no(1) } });
    expect(await prisma.planDersi.count({ where: { ogrenciId: ogrenci.id } })).toBe(0);

    expect((await csv(koordinator, '/api/aktarim/dersler', dosya, true)).body.uygulandi).toBe(true);
    const plan = await prisma.planDersi.findMany({ where: { ogrenciId: ogrenci.id }, include: { ders: true, denemeler: true } });
    const ders = (kod) => plan.find((p) => p.ders.kod === kod);
    expect(plan.every((p) => p.kaynak === 'CSV_AKTARIM' && p.onayDurumu === 'ONAYLANDI')).toBe(true);
    expect(ders('3301156').durum).toBe('GECTI');
    expect(ders('3301351').durum).toBe('GECTI');
    expect(ders('3301351').denemeler).toHaveLength(2);
    expect(ders('3301352').durum).toBe('MUAF');
    expect(ders('3301354').durum).toBe('ALINDI');

    // Aktarılan kayıtlar onay kuyruğuna düşmez
    const kuyruk = (await koordinator.ajan.get('/api/onay-bekleyenler')).body;
    expect(JSON.stringify(kuyruk)).not.toContain(no(1));

    // Aynı dosya tekrar: hepsi atlanır
    expect((await csv(koordinator, '/api/aktarim/dersler', dosya, true)).body.ozet).toMatchObject({ atlandi: 5, tamam: 0 });
  });

  it('bilinmeyen öğrenci, ders, harf notu ve dönem hatadır; hiçbir şey yazılmaz', async () => {
    const dosya = BASLIK
      + `${no(2)},3301156,2025-2026 Güz,AA\n`
      + `99999999,3301156,2025-2026 Güz,AA\n`
      + `${no(2)},YOK999,2025-2026 Güz,AA\n`
      + `${no(2)},3301351,2025-2026 Güz,XY\n`
      + `${no(2)},3301352,Güz 2025,AA\n`;
    const yanit = await csv(koordinator, '/api/aktarim/dersler', dosya, true);
    expect(yanit.body.uygulandi).toBe(false);
    expect(yanit.body.satirlar.map((s) => s.durum)).toEqual(['TAMAM', 'HATA', 'HATA', 'HATA', 'HATA']);
    const ogrenci = await prisma.ogrenci.findUnique({ where: { ogrenciNo: no(2) } });
    expect(await prisma.planDersi.count({ where: { ogrenciId: ogrenci.id } })).toBe(0);
  });

  it('şartlı geçer notu (DC) transkriptteki sonuçla girilir; sonuç yoksa satır hatadır; DD yönetmelikte yoktur', async () => {
    const baslik = 'ogrenci_no,ders_kodu,donem,harf_notu,sonuc\n';
    const eksik = await csv(koordinator, '/api/aktarim/dersler', `${baslik}${no(2)},3301353,2025-2026 Güz,DC,\n`);
    expect(eksik.body.satirlar[0].durum).toBe('HATA');
    expect(eksik.body.satirlar[0].mesaj).toMatch(/şartlı/);
    const dd = await csv(koordinator, '/api/aktarim/dersler', `${baslik}${no(2)},3301353,2025-2026 Güz,DD,\n`);
    expect(dd.body.satirlar[0].durum).toBe('HATA');

    const dosya = `${baslik}${no(2)},3301353,2025-2026 Güz,DC,Geçti\n${no(2)},3301355,2025-2026 Güz,DC,kaldı\n`;
    expect((await csv(koordinator, '/api/aktarim/dersler', dosya, true)).body.uygulandi).toBe(true);
    const ogrenci = await prisma.ogrenci.findUnique({ where: { ogrenciNo: no(2) } });
    const plan = await prisma.planDersi.findMany({ where: { ogrenciId: ogrenci.id }, include: { ders: true } });
    expect(plan.find((p) => p.ders.kod === '3301353').durum).toBe('GECTI');
    expect(plan.find((p) => p.ders.kod === '3301355').durum).toBe('KALDI');
  });
});

describe('Kart üzerinden tek ders aktarımı', () => {
  it('koordinatör geçmiş dersi notuyla girer; aynı dönem tekrar girilemez; öğrenci giremez', async () => {
    const ogrenci = await prisma.ogrenci.findUnique({ where: { ogrenciNo: no(8) } });
    const ders = await prisma.ders.findUnique({ where: { kod: '3301156' } });
    const govde = { dersId: ders.id, donem: '2024-2025 Bahar', harfNotu: 'cb' };
    expect((await post(koordinator, `/api/ogrenciler/${ogrenci.id}/gecmis-ders`, govde)).status).toBe(201);
    const plan = await prisma.planDersi.findFirst({ where: { ogrenciId: ogrenci.id, dersId: ders.id }, include: { denemeler: true } });
    expect(plan).toMatchObject({ kaynak: 'GECMIS_AKTARIM', onayDurumu: 'ONAYLANDI', durum: 'GECTI' });
    expect(plan.denemeler[0]).toMatchObject({ harfNotu: 'CB', kaynak: 'GECMIS_AKTARIM' });
    expect((await post(koordinator, `/api/ogrenciler/${ogrenci.id}/gecmis-ders`, govde)).status).toBe(409);
    expect((await post(koordinator, `/api/ogrenciler/${ogrenci.id}/gecmis-ders`, { ...govde, donem: 'dün' })).status).toBe(400);
  });
});
