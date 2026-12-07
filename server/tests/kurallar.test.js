import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import request from 'supertest';
import { app } from '../src/app.js';
import { prisma } from '../src/lib/prisma.js';
import { ayar } from '../src/lib/kuralAyarlari.js';

// Sürümlü kural ayarları. Test veritabanındaki bugünkü değerler değişmesin diye
// yeni sürümler ileri bir tarihe (her çalıştırmada farklı) eklenir.

const SIFRE = process.env.DEMO_SIFRE || 'Demo.2026!';

async function girisYapan(eposta) {
  const ajan = request.agent(app);
  const yanit = await ajan.post('/api/kimlik/giris').send({ eposta, sifre: SIFRE });
  expect(yanit.status).toBe(200);
  const csrf = yanit.headers['set-cookie'].find((c) => c.startsWith('csrf=')).split(';')[0].slice(5);
  return { ajan, csrf };
}
const post = (k, yol, govde = {}) => k.ajan.post(yol).set('X-CSRF-Token', k.csrf).send(govde);

// Tarihteki değerden farklı bir değer (önceki test çalıştırmalarının ileri tarihli sürümleri kalır)
const tarihte = (anahtar, tarih) => ayar(anahtar, new Date(`${tarih}T12:00:00+03:00`));

// 2100 ile 2900 yılları arasında rastgele bir gün: her çalıştırmada farklı, hep gelecekte
const ileriTarih = () => {
  const gun = new Date(Date.UTC(2100 + Math.floor(Math.random() * 800), Math.floor(Math.random() * 12), 1 + Math.floor(Math.random() * 28)));
  return gun.toISOString().slice(0, 10);
};

let koordinator;
let baskan;

beforeAll(async () => {
  await prisma.kullanici.updateMany({ data: { hataliGirisSayisi: 0, kilitliBitis: null } });
  koordinator = await girisYapan('koordinator@ornek.edu.tr');
  baskan = await girisYapan('baskan@ornek.edu.tr');
});
afterAll(() => prisma.$disconnect());

describe('Sürümlü kural ayarları', () => {
  it('ayarlar dayanak maddesi ve geçerli sürümüyle listelenir; bölüm başkanı da görür', async () => {
    const yanit = await baskan.ajan.get('/api/kural-ayarlari');
    expect(yanit.status).toBe(200);
    const esik = yanit.body.ayarlar.find((a) => a.anahtar === 'cap.anadal_gano_esik');
    const gecerli = esik.surumler.find((s) => s.gecerli);
    expect(gecerli.dayanak).toMatch(/Md\. 9\/1-e/);
    expect(esik.surumler.filter((s) => s.gecerli)).toHaveLength(1);
  });

  it('koordinatör yeni sürüm ekler; eski sürüm kalır, değer o tarihten itibaren geçerli olur', async () => {
    const tarih = ileriTarih();
    const once = await ayar('cap.anadal_gano_esik');
    const oTarihte = await tarihte('cap.anadal_gano_esik', tarih);
    const yeni = oTarihte === 3 ? 3.1 : 3;
    const yanit = await post(koordinator, '/api/kural-ayarlari', {
      anahtar: 'cap.anadal_gano_esik', deger: String(yeni).replace('.', ','), dayanak: 'ÇAP Yön. Md. 9/1-e (test değişikliği)', gecerlilikBaslangic: tarih,
    });
    expect(yanit.status).toBe(201);
    expect(yanit.body.surum.deger).toBe(yeni);

    // Bugünkü değer değişmedi; yeni değer yalnız o tarihten sonra geçerli
    expect(await ayar('cap.anadal_gano_esik')).toBe(once);
    expect(await tarihte('cap.anadal_gano_esik', tarih)).toBe(yeni);

    const liste = (await koordinator.ajan.get('/api/kural-ayarlari')).body.ayarlar.find((a) => a.anahtar === 'cap.anadal_gano_esik');
    expect(liste.surumler.find((s) => s.id === yanit.body.surum.id).ileride).toBe(true);

    const kayit = await prisma.islemKaydi.findFirst({ where: { varlik: 'KuralAyari', varlikId: yanit.body.surum.id } });
    expect(kayit.eylem).toBe('KURAL_AYARI_SURUMU_EKLENDI');
    expect(kayit.eskiDeger.deger).toBe(oTarihte); // o tarihte geçerli olan değer
    expect(kayit.yeniDeger.deger).toBe(yeni);
  });

  it('geçmiş tarihli sürüm, dayanaksız sürüm ve hatalı değer reddedilir', async () => {
    const temel = { anahtar: 'cap.anadal_gano_esik', deger: '2,80', dayanak: 'ÇAP Yön. Md. 9/1-e' };
    expect((await post(koordinator, '/api/kural-ayarlari', { ...temel, gecerlilikBaslangic: '2020-01-01' })).status).toBe(400);
    expect((await post(koordinator, '/api/kural-ayarlari', { ...temel, dayanak: '', gecerlilikBaslangic: ileriTarih() })).status).toBe(400);
    expect((await post(koordinator, '/api/kural-ayarlari', { ...temel, deger: '5', gecerlilikBaslangic: ileriTarih() })).status).toBe(400);
    expect((await post(koordinator, '/api/kural-ayarlari', { ...temel, deger: 'abc', gecerlilikBaslangic: ileriTarih() })).status).toBe(400);
  });

  it('liste ve harf katsayısı biçimindeki ayarlar metinden çözülür', async () => {
    const t1 = ileriTarih();
    const liste = (await tarihte('not.basarisiz_harfler', t1)).length === 3 ? ['FD', 'FF'] : ['FD', 'FF', 'F'];
    const harfler = await post(koordinator, '/api/kural-ayarlari', {
      anahtar: 'not.basarisiz_harfler', deger: liste.join(', '), dayanak: 'Sınav Yönetmeliği (test)', gecerlilikBaslangic: t1,
    });
    expect(harfler.status).toBe(201);
    expect(harfler.body.surum.deger).toEqual(liste);

    const t2 = ileriTarih();
    const bb = (await tarihte('not.harf_katsayilari', t2)).BB === 3 ? 2.9 : 3;
    const katsayi = await post(koordinator, '/api/kural-ayarlari', {
      anahtar: 'not.harf_katsayilari', deger: `AA=4; BA=3,5; BB=${String(bb).replace('.', ',')}`, dayanak: 'Sınav Yönetmeliği (test)', gecerlilikBaslangic: t2,
    });
    expect(katsayi.status).toBe(201);
    expect(katsayi.body.surum.deger).toEqual({ AA: 4, BA: 3.5, BB: bb });

    const tur = await post(koordinator, '/api/kural-ayarlari', {
      anahtar: 'dosya.izinli_turler', deger: 'application/zip', dayanak: 'Tasarım kararı', gecerlilikBaslangic: ileriTarih(),
    });
    expect(tur.status).toBe(400);
  });

  it('bölüm başkanı ve öğrenci ayar değiştiremez', async () => {
    const govde = { anahtar: 'cap.anadal_gano_esik', deger: '2,9', dayanak: 'Md. 9/1-e', gecerlilikBaslangic: ileriTarih() };
    expect((await post(baskan, '/api/kural-ayarlari', govde)).status).toBe(403);
    const ogrenci = await girisYapan('ogrenci2@ornek.edu.tr');
    expect((await post(ogrenci, '/api/kural-ayarlari', govde)).status).toBe(403);
    expect((await ogrenci.ajan.get('/api/kural-ayarlari')).status).toBe(403);
  });
});
