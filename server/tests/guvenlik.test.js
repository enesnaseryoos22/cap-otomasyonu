// Sızma testleri (otomatik). Her test bir saldırıyı dener ve sistemin engellediğini doğrular.
// Sonuçlar docs/GUVENLIK-TESTLERI.md raporunda özetlenir.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import request from 'supertest';
import jwt from 'jsonwebtoken';
import { app } from '../src/app.js';
import { prisma } from '../src/lib/prisma.js';

const SIFRE = process.env.DEMO_SIFRE || 'Demo.2026!';
const YENI_SIFRE = 'Kestane.Kebap-42';

async function giris(eposta, sifre = SIFRE) {
  const ajan = request.agent(app);
  const yanit = await ajan.post('/api/kimlik/giris').send({ eposta, sifre });
  const csrf = yanit.headers['set-cookie']?.find((c) => c.startsWith('csrf='))?.split(';')[0].slice(5);
  return { ajan, csrf, yanit };
}
const post = (k, yol, govde = {}) => k.ajan.post(yol).set('X-CSRF-Token', k.csrf).send(govde);

let koordinator;
let ogrenciA; // { id, eposta, gecici, oturum }
let ogrenciB;

async function yeniOgrenci(ad) {
  const { bolumler, donemler } = (await koordinator.ajan.get('/api/secenekler')).body;
  const ek = String(Date.now()).slice(-7) + Math.floor(Math.random() * 10);
  const o = (await post(koordinator, '/api/ogrenciler', {
    ogrenciNo: `4${ek}`, adSoyad: ad, eposta: `guvenlik${ek}@ornek.edu.tr`, programTuru: 'CAP',
    anadalBolumId: bolumler[0].id, kabulDonemId: donemler[0].id,
  })).body.ogrenci;
  const hesap = (await post(koordinator, `/api/ogrenciler/${o.id}/hesap`)).body;
  return { id: o.id, ogrenciNo: o.ogrenciNo, eposta: o.eposta, gecici: hesap.geciciSifre };
}

beforeAll(async () => {
  await prisma.kullanici.updateMany({ data: { hataliGirisSayisi: 0, kilitliBitis: null } });
  koordinator = await giris('koordinator@ornek.edu.tr');
  ogrenciA = await yeniOgrenci('Güvenlik A');
  ogrenciB = await yeniOgrenci('Güvenlik B');
});
afterAll(() => prisma.$disconnect());

describe('Geçici şifre ve şifre kuralları', () => {
  it('geçici şifreyle giren öğrenci şifresini değiştirmeden hiçbir veriye ulaşamaz', async () => {
    const o = await giris(ogrenciA.eposta, ogrenciA.gecici);
    expect(o.yanit.body.kullanici.sifreDegistirmeli).toBe(true);
    const kart = await o.ajan.get('/api/kartim');
    expect(kart.status).toBe(403);
    expect(kart.body.kod).toBe('SIFRE_DEGISTIRMELI');
    expect((await post(o, '/api/yazismalar', { konu: 'x', metin: 'y' })).status).toBe(403);
    expect((await o.ajan.get('/api/kimlik/ben')).status).toBe(200);
    ogrenciA.oturum = o;
  });

  it('zayıf, yaygın ve kişisel bilgi içeren şifreler reddedilir', async () => {
    const dene = (yeniSifre) => post(ogrenciA.oturum, '/api/kimlik/sifre', { mevcutSifre: ogrenciA.gecici, yeniSifre });
    expect((await dene('Kisa1')).body.hata).toMatch(/en az 10/);
    expect((await dene('sadeceharfler')).body.hata).toMatch(/harf ve bir rakam/);
    expect((await dene('Galatasaray1905!')).body.hata).toMatch(/yaygın/);
    expect((await dene('qwerty123456')).body.hata).toMatch(/yaygın/);
    expect((await dene(`Benim${ogrenciA.ogrenciNo}x`)).body.hata).toMatch(/öğrenci numaranızı/);
    expect((await dene(`${ogrenciA.eposta.split('@')[0]}Ab1`)).body.hata).toMatch(/e-posta adınızı/);
  });

  it('mevcut şifre yanlışsa değiştirilemez', async () => {
    const yanit = await post(ogrenciA.oturum, '/api/kimlik/sifre', { mevcutSifre: 'yanlis-sifre-1', yeniSifre: YENI_SIFRE });
    expect(yanit.status).toBe(400);
    expect(yanit.body.hata).toMatch(/Mevcut şifre hatalı/);
  });

  it('şifre değişince bu oturum devam eder, başka cihazdaki eski oturum kapanır, eski şifre geçmez', async () => {
    const baskaCihaz = await giris(ogrenciA.eposta, ogrenciA.gecici);
    await new Promise((r) => { setTimeout(r, 1100); }); // token zamanı saniye cinsinden
    const yanit = await post(ogrenciA.oturum, '/api/kimlik/sifre', { mevcutSifre: ogrenciA.gecici, yeniSifre: YENI_SIFRE });
    expect(yanit.status).toBe(200);
    expect(yanit.body.kullanici.sifreDegistirmeli).toBe(false);
    expect((await ogrenciA.oturum.ajan.get('/api/kartim')).status).toBe(200);
    expect((await baskaCihaz.ajan.get('/api/kimlik/ben')).status).toBe(401);
    expect((await giris(ogrenciA.eposta, ogrenciA.gecici)).yanit.status).toBe(401);
    expect((await giris(ogrenciA.eposta, YENI_SIFRE)).yanit.status).toBe(200);
    expect((await post(ogrenciA.oturum, '/api/kimlik/sifre', { mevcutSifre: YENI_SIFRE, yeniSifre: YENI_SIFRE })).body.hata).toMatch(/aynı olamaz/);
  });

  it('koordinatör şifre sıfırlar: açık oturum kapanır, yeni geçici şifre değiştirilmeden kullanılamaz', async () => {
    await new Promise((r) => { setTimeout(r, 1100); });
    const yanit = await post(koordinator, `/api/ogrenciler/${ogrenciA.id}/sifre-sifirla`);
    expect(yanit.status).toBe(200);
    expect((await ogrenciA.oturum.ajan.get('/api/kartim')).status).toBe(401);
    const o = await giris(ogrenciA.eposta, yanit.body.geciciSifre);
    expect(o.yanit.body.kullanici.sifreDegistirmeli).toBe(true);
    expect((await post(o, '/api/kimlik/sifre', { mevcutSifre: yanit.body.geciciSifre, yeniSifre: YENI_SIFRE })).status).toBe(200);
    ogrenciA.oturum = o;
    const baskan = await giris('baskan@ornek.edu.tr');
    expect((await post(baskan, `/api/ogrenciler/${ogrenciA.id}/sifre-sifirla`)).status).toBe(403);
    expect((await post(o, `/api/ogrenciler/${ogrenciB.id}/sifre-sifirla`)).status).toBe(403);
  });
});

describe('Oturum ve token saldırıları', () => {
  const tokenCerezi = (token) => `oturum=${token}; csrf=abc`;

  it('"alg: none" ile imzasız token ve başka anahtarla imzalanmış token reddedilir (rol yükseltme)', async () => {
    const k = await prisma.kullanici.findUnique({ where: { eposta: 'koordinator@ornek.edu.tr' } });
    const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
    const imzasiz = `${b64({ alg: 'none', typ: 'JWT' })}.${b64({ sub: k.id, rol: 'KOORDINATOR', iat: Math.floor(Date.now() / 1000) })}.`;
    expect((await request(app).get('/api/ogrenciler').set('Cookie', tokenCerezi(imzasiz))).status).toBe(401);
    const sahte = jwt.sign({ sub: k.id, rol: 'KOORDINATOR' }, 'tahmin-edilen-anahtar');
    expect((await request(app).get('/api/ogrenciler').set('Cookie', tokenCerezi(sahte))).status).toBe(401);
  });

  it('pasif yapılan hesabın açık oturumu hemen kapanır', async () => {
    const o = await giris(ogrenciB.eposta, ogrenciB.gecici);
    expect((await o.ajan.get('/api/kimlik/ben')).status).toBe(200);
    const ogrenci = await prisma.ogrenci.findUnique({ where: { id: ogrenciB.id } });
    await prisma.kullanici.update({ where: { id: ogrenci.kullaniciId }, data: { aktif: false } });
    expect((await o.ajan.get('/api/kimlik/ben')).status).toBe(401);
    expect((await giris(ogrenciB.eposta, ogrenciB.gecici)).yanit.status).toBe(401);
    await prisma.kullanici.update({ where: { id: ogrenci.kullaniciId }, data: { aktif: true } });
  });

  it('oturum çerezi HttpOnly ve SameSite=Strict; CSRF jetonu yanlışsa istek reddedilir', async () => {
    const { yanit } = await giris('koordinator@ornek.edu.tr');
    const cerez = yanit.headers['set-cookie'].find((c) => c.startsWith('oturum='));
    expect(cerez).toMatch(/HttpOnly/);
    expect(cerez).toMatch(/SameSite=Strict/);
    expect((await koordinator.ajan.post('/api/kurallar/kontrol').set('X-CSRF-Token', 'yanlis')).status).toBe(403);
  });
});

describe('Yetki atlatma (IDOR) ve rol yükseltme', () => {
  it('öğrenci başka öğrencinin kartını, belgesini, yazışmasını göremez; koordinatör işlemlerini yapamaz', async () => {
    const a = ogrenciA.oturum;
    expect((await a.ajan.get(`/api/ogrenciler/${ogrenciB.id}/kart`)).status).toBe(403);
    expect((await a.ajan.get(`/api/ogrenciler/${ogrenciB.id}/notlar`)).status).toBe(403);
    expect((await a.ajan.get('/api/ogrenciler')).status).toBe(403);
    expect((await a.ajan.get('/api/islem-kaydi')).status).toBe(403);
    expect((await post(a, `/api/ogrenciler/${ogrenciA.id}/gano`, { deger: 4, kaynak: 'TRANSKRIPT' })).status).toBe(403);
    expect((await post(a, '/api/kural-ayarlari', { anahtar: 'cap.anadal_gano_esik', deger: '0', dayanak: 'saldırı' })).status).toBe(403);

    // B'nin belgesi: A indiremez
    const ogrenci = await prisma.ogrenci.findUnique({ where: { id: ogrenciB.id } });
    const belge = await prisma.belge.create({
      data: {
        ogrenciId: ogrenciB.id, tur: 'EK_BELGE', orijinalAd: 'gizli.pdf', depoAdi: crypto.randomUUID(), mimeTuru: 'application/pdf',
        boyut: 10, sha256: '0'.repeat(64), kaynak: 'OGRENCI', yukleyenId: ogrenci.kullaniciId, icerik: { create: { icerik: Buffer.from('%PDF-1.4 %%EOF') } },
      },
    });
    expect((await a.ajan.get(`/api/belgeler/${belge.id}/dosya`)).status).toBe(403);
  });

  it('istek gövdesine eklenen fazladan alanlar yok sayılır (mass assignment)', async () => {
    const { bolumler, donemler } = (await koordinator.ajan.get('/api/secenekler')).body;
    const ek = String(Date.now()).slice(-8);
    const k = await prisma.kullanici.findUnique({ where: { eposta: 'koordinator@ornek.edu.tr' } });
    const yanit = await post(koordinator, '/api/ogrenciler', {
      ogrenciNo: `3${ek}`, adSoyad: 'Fazla Alan', eposta: `fazla${ek}@ornek.edu.tr`, programTuru: 'CAP',
      anadalBolumId: bolumler[0].id, kabulDonemId: donemler[0].id,
      durum: 'MEZUN', kaynak: 'GECMIS_AKTARIM', kullaniciId: k.id, id: '00000000-0000-0000-0000-000000000000',
    });
    expect(yanit.status).toBe(201);
    expect(yanit.body.ogrenci).toMatchObject({ durum: 'AKTIF', kaynak: 'KOORDINATOR', kullaniciId: null });
    expect(yanit.body.ogrenci.id).not.toBe('00000000-0000-0000-0000-000000000000');
  });
});

describe('Enjeksiyon ve bozuk girdi', () => {
  it('SQL enjeksiyonu denemeleri sonuç vermez ve sunucu hatası oluşturmaz', async () => {
    expect((await request(app).post('/api/kimlik/giris').send({ eposta: "' OR 1=1 --@x.com", sifre: 'x' })).status).toBe(400);
    expect((await request(app).post('/api/kimlik/giris').send({ eposta: 'koordinator@ornek.edu.tr', sifre: "' OR '1'='1" })).status).toBe(401);
    const k = koordinator;
    expect((await k.ajan.get("/api/ogrenciler/1' OR '1'='1/kart")).status).toBe(404);
    expect((await k.ajan.get("/api/yazismalar?ogrenciId=' OR 1=1 --")).body.yazismalar).toEqual([]);
    expect((await post(k, "/api/plan/1;DROP TABLE ogrenci/karar", { karar: 'ONAYLA' })).status).toBe(404);
    expect(await prisma.ogrenci.count()).toBeGreaterThan(0);
  });

  it('betik içeren mesaj düz metin olarak saklanır ve JSON olarak döner (XSS)', async () => {
    const betik = '<script>alert(document.cookie)</script><img src=x onerror=alert(1)>';
    const yanit = await post(ogrenciA.oturum, '/api/yazismalar', { konu: 'XSS denemesi', metin: betik });
    expect(yanit.status).toBe(201);
    const okunan = await koordinator.ajan.get(`/api/yazismalar/${yanit.body.yazisma.id}`);
    expect(okunan.headers['content-type']).toMatch(/application\/json/);
    expect(okunan.body.mesajlar[0].metin).toBe(betik); // arayüz (React) metni kaçışlayarak gösterir
  });

  it('bozuk JSON 400, çok büyük gövde 413 alır; hata ayrıntısı sızmaz', async () => {
    const bozuk = await koordinator.ajan.post('/api/ogrenciler').set('X-CSRF-Token', koordinator.csrf).set('Content-Type', 'application/json').send('{"ogrenciNo": ');
    expect(bozuk.status).toBe(400);
    expect(JSON.stringify(bozuk.body)).not.toMatch(/at |node_modules|Error/);
    const buyuk = await post(koordinator, '/api/ogrenciler', { adSoyad: 'x'.repeat(200_000) });
    expect(buyuk.status).toBe(413);
  });

  it('dizin aşma (path traversal) ile sunucu dosyaları okunamaz', async () => {
    for (const yol of ['/../server/.env', '/%2e%2e/%2e%2e/server/.env', '/..%2f..%2fserver%2f.env', '/api/belgeler/..%2f..%2f.env/dosya']) {
      const yanit = await request(app).get(yol);
      expect(yanit.text ?? '').not.toMatch(/JWT_SECRET|DATABASE_URL/);
    }
  });
});

describe('Kaba kuvvet (brute force)', () => {
  it('aynı IP\'den çok sayıda giriş denemesi 429 ile durdurulur', async () => {
    let son;
    for (let i = 0; i < 25; i += 1) {
      son = await request(app).post('/api/kimlik/giris').send({ eposta: 'yok@ornek.edu.tr', sifre: `deneme${i}` });
      if (son.status === 429) break;
    }
    expect(son.status).toBe(429);
  });
});

describe('Güvenlik başlıkları', () => {
  it('sayfa ve dosya yanıtlarında güvenlik başlıkları bulunur', async () => {
    const yanit = await request(app).get('/api/kimlik/sifre-kurallari');
    expect(yanit.headers['x-content-type-options']).toBe('nosniff');
    expect(yanit.headers['content-security-policy']).toMatch(/default-src 'self'/);
    expect(yanit.headers['x-frame-options']).toBe('SAMEORIGIN');
    expect(yanit.headers['strict-transport-security']).toBeDefined();
    expect(yanit.headers['x-powered-by']).toBeUndefined();
  });
});
