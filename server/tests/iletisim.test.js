import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import request from 'supertest';
import { app } from '../src/app.js';
import { prisma } from '../src/lib/prisma.js';

const SIFRE = process.env.DEMO_SIFRE || 'Demo.2026!';
const YENI_SIFRE = 'Yeni.Sifre-2026x';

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
// Dosyalı istek (multipart): alanlar + isteğe bağlı dosya
function dosyali(k, yol, alanlar, dosya) {
  let istek = k.ajan.post(yol).set('X-CSRF-Token', k.csrf);
  for (const [ad, deger] of Object.entries(alanlar)) istek = istek.field(ad, deger);
  return dosya ? istek.attach('dosya', dosya.icerik, dosya.ad) : istek;
}

const PDF = Buffer.from('%PDF-1.4\n1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj\n%%EOF\n');

let koordinator;
let baskan;
let ogrenci;
let baskaOgrenci;
let ogrenciId;

async function ogrenciEkle(ad) {
  const { bolumler, donemler } = (await koordinator.ajan.get('/api/secenekler')).body;
  const ek = String(Date.now()).slice(-7) + Math.floor(Math.random() * 10);
  const eklenen = await post(koordinator, '/api/ogrenciler', {
    ogrenciNo: `6${ek}`, adSoyad: ad, eposta: `iletisim${ek}@ornek.edu.tr`, programTuru: 'YDP',
    anadalBolumId: bolumler[0].id, kabulDonemId: donemler[0].id,
  });
  const hesap = await post(koordinator, `/api/ogrenciler/${eklenen.body.ogrenci.id}/hesap`);
  return { id: eklenen.body.ogrenci.id, oturum: await girisYapan(eklenen.body.ogrenci.eposta, hesap.body.geciciSifre) };
}

beforeAll(async () => {
  await prisma.kullanici.updateMany({ data: { hataliGirisSayisi: 0, kilitliBitis: null } });
  koordinator = await girisYapan('koordinator@ornek.edu.tr');
  baskan = await girisYapan('baskan@ornek.edu.tr');
  const birinci = await ogrenciEkle('Mesaj Deneme');
  ogrenciId = birinci.id;
  ogrenci = birinci.oturum;
  baskaOgrenci = (await ogrenciEkle('Başka Öğrenci')).oturum;
});
afterAll(() => prisma.$disconnect());

describe('Zararlı ve bozuk dosya kontrolü', () => {
  // Test imzası çalışma anında birleştirilir; kaynak dosya antivirüse takılmasın
  const eicar = ['EICAR', 'STANDARD', 'ANTIVIRUS', 'TEST', 'FILE'].join('-');

  it('EICAR test imzası içeren dosya reddedilir ve işlem kaydına yazılır', async () => {
    const zararli = Buffer.from(`%PDF-1.4\n% ${eicar}\n%%EOF\n`);
    const yanit = await dosyali(ogrenci, '/api/belgeler', { tur: 'EK_BELGE' }, { icerik: zararli, ad: 'ek.pdf' });
    expect(yanit.status).toBe(400);
    expect(yanit.body.hata).toMatch(/zararlı içerik/);
    const kayit = await prisma.islemKaydi.findFirst({ where: { eylem: 'BELGE_REDDEDILDI_GUVENLIK' }, orderBy: { zaman: 'desc' } });
    expect(kayit.yeniDeger.neden).toMatch(/EICAR/);
  });

  it('yarım yüklenmiş (sonu kesik) PDF bozuk olarak reddedilir', async () => {
    const yarim = PDF.subarray(0, 30);
    const yanit = await dosyali(ogrenci, '/api/belgeler', { tur: 'EK_BELGE' }, { icerik: yarim, ad: 'ek.pdf' });
    expect(yanit.status).toBe(400);
    expect(yanit.body.hata).toMatch(/bozuk/);
  });

  it('mesaj ekleri de aynı kontrolden geçer', async () => {
    const yanit = await dosyali(ogrenci, '/api/yazismalar', { konu: 'Ek', metin: 'Dosya ekte' }, { icerik: Buffer.from('MZ\0\0'), ad: 'ek.pdf' });
    expect(yanit.status).toBe(400);
    expect(await prisma.yazisma.count({ where: { ogrenciId, konu: 'Ek' } })).toBe(0);
  });
});

describe('Mesajlaşma ve bildirimler', () => {
  let yazismaId;

  it('öğrenci ekli mesajla yazışma başlatır; koordinatöre bildirim düşer', async () => {
    const yanit = await dosyali(ogrenci, '/api/yazismalar', { konu: 'Ders saydırma', metin: 'Transkriptim ekte.' }, { icerik: PDF, ad: 'transkript.pdf' });
    expect(yanit.status).toBe(201);
    yazismaId = yanit.body.yazisma.id;

    const { bildirimler, okunmamis } = (await koordinator.ajan.get('/api/bildirimler')).body;
    expect(okunmamis).toBeGreaterThan(0);
    expect(bildirimler.find((b) => b.varlikId === yazismaId)?.tur).toBe('YENI_MESAJ');
  });

  it('mesaj eki onay kuyruğuna ve öğrenci kartının belge listesine düşmez', async () => {
    const kuyruk = (await koordinator.ajan.get('/api/onay-bekleyen-belgeler')).body.belgeler;
    expect(kuyruk.some((b) => b.orijinalAd === 'transkript.pdf' && b.ogrenci.id === ogrenciId)).toBe(false);
    const kart = (await ogrenci.ajan.get('/api/kartim')).body.kart;
    expect(kart.belgeler.some((b) => b.tur === 'MESAJ_EKI')).toBe(false);
  });

  it('koordinatör yazışmayı açınca mesajlar ve ilgili bildirim okundu olur; yanıtı öğrenciye bildirilir', async () => {
    const acilan = (await koordinator.ajan.get(`/api/yazismalar/${yazismaId}`)).body;
    expect(acilan.mesajlar).toHaveLength(1);
    expect(acilan.mesajlar[0].ekBelge.orijinalAd).toBe('transkript.pdf');
    const mesaj = await prisma.mesaj.findFirst({ where: { yazismaId } });
    expect(mesaj.okunmaZamani).not.toBeNull();
    const bildirim = await prisma.bildirim.findFirst({ where: { varlikId: yazismaId, alici: { eposta: 'koordinator@ornek.edu.tr' } } });
    expect(bildirim.okunma).not.toBeNull();

    expect((await post(koordinator, `/api/yazismalar/${yazismaId}/mesajlar`, { metin: 'Aldım, inceliyorum.' })).status).toBe(201);
    const liste = (await ogrenci.ajan.get('/api/yazismalar')).body.yazismalar;
    expect(liste.find((y) => y.id === yazismaId).okunmamis).toBe(1);
    expect((await ogrenci.ajan.get('/api/bildirimler')).body.okunmamis).toBe(1);
  });

  it('öğrenci ekini indirebilir; başka öğrenci yazışmayı ve eki göremez', async () => {
    const { mesajlar } = (await ogrenci.ajan.get(`/api/yazismalar/${yazismaId}`)).body;
    const ekId = mesajlar[0].ekBelge.id;
    expect((await ogrenci.ajan.get(`/api/belgeler/${ekId}/dosya`)).status).toBe(200);
    expect((await baskaOgrenci.ajan.get(`/api/yazismalar/${yazismaId}`)).status).toBe(404);
    expect((await baskaOgrenci.ajan.get(`/api/belgeler/${ekId}/dosya`)).status).toBe(403);
    expect((await post(baskaOgrenci, `/api/yazismalar/${yazismaId}/mesajlar`, { metin: 'araya giriyorum' })).status).toBe(404);
    expect((await baskaOgrenci.ajan.get('/api/yazismalar')).body.yazismalar).toHaveLength(0);
  });

  it('bölüm başkanı yazışmayı okur ama yazamaz ve okuması "okundu" yapmaz', async () => {
    expect((await baskan.ajan.get(`/api/yazismalar?ogrenciId=${ogrenciId}`)).body.yazismalar).toHaveLength(1);
    await post(ogrenci, `/api/yazismalar/${yazismaId}/mesajlar`, { metin: 'Teşekkürler.' });
    await baskan.ajan.get(`/api/yazismalar/${yazismaId}`);
    const yanit = await prisma.mesaj.findFirst({ where: { yazismaId, metin: 'Teşekkürler.' } });
    expect(yanit.okunmaZamani).toBeNull();
    expect((await post(baskan, `/api/yazismalar/${yazismaId}/mesajlar`, { metin: 'deneme' })).status).toBe(403);
  });

  it('mesajlar kalıcıdır: veritabanı değiştirmeye izin vermez', async () => {
    const mesaj = await prisma.mesaj.findFirst({ where: { yazismaId } });
    await expect(prisma.mesaj.update({ where: { id: mesaj.id }, data: { metin: 'değişti' } })).rejects.toThrow();
  });

  it('boş mesaj gönderilemez; bildirimler okundu yapılabilir', async () => {
    expect((await post(ogrenci, `/api/yazismalar/${yazismaId}/mesajlar`, { metin: '   ' })).status).toBe(400);
    expect((await post(ogrenci, '/api/bildirimler/okundu')).status).toBe(200);
    expect((await ogrenci.ajan.get('/api/bildirimler')).body.okunmamis).toBe(0);
  });
});

describe('Ek belge talebi', () => {
  let talepId;

  it('koordinatör ek belge ister; öğrenciye bildirim gider ve kartta görünür', async () => {
    const yanit = await post(koordinator, `/api/ogrenciler/${ogrenciId}/belge-talepleri`, {
      aciklama: 'Muafiyet için ders içeriklerini yükleyin.', belgeTuru: 'MUAFIYET_FORMU', sonTarih: '2099-01-15',
    });
    expect(yanit.status).toBe(201);
    talepId = yanit.body.talep.id;
    expect((await ogrenci.ajan.get('/api/bildirimler')).body.bildirimler[0].tur).toBe('BELGE_TALEBI');
    const kart = (await ogrenci.ajan.get('/api/kartim')).body.kart;
    expect(kart.belgeTalepleri.find((t) => t.id === talepId).durum).toBe('BEKLIYOR');
  });

  it('öğrenci başka öğrencinin talebini yanıtlayamaz; boş yanıt geçersizdir', async () => {
    expect((await dosyali(baskaOgrenci, `/api/belge-talepleri/${talepId}/yanit`, { yanit: 'x' })).status).toBe(404);
    expect((await dosyali(ogrenci, `/api/belge-talepleri/${talepId}/yanit`, {})).status).toBe(400);
  });

  it('öğrenci dosyayla yanıtlar; ret gerekçesiyle geri döner, yeni sürümle yeniden yanıtlar, onayda kapanır', async () => {
    let yanit = await dosyali(ogrenci, `/api/belge-talepleri/${talepId}/yanit`, { yanit: 'Ekte.' }, { icerik: PDF, ad: 'icerikler.pdf' });
    expect(yanit.status).toBe(200);
    let talep = await prisma.belgeTalebi.findUnique({ where: { id: talepId }, include: { belgeler: true } });
    expect(talep.durum).toBe('YUKLENDI');
    expect(talep.belgeler[0].tur).toBe('MUAFIYET_FORMU');
    expect(talep.belgeler[0].onayDurumu).toBe('ONAY_BEKLIYOR');

    // Yanıt beklerken tekrar yanıt verilemez
    expect((await dosyali(ogrenci, `/api/belge-talepleri/${talepId}/yanit`, { yanit: 'tekrar' })).status).toBe(409);

    yanit = await post(koordinator, `/api/belge-talepleri/${talepId}/karar`, { karar: 'REDDET', gerekce: 'İmzasız, imzalı halini yükleyin.' });
    expect(yanit.status).toBe(200);
    talep = await prisma.belgeTalebi.findUnique({ where: { id: talepId }, include: { belgeler: true } });
    expect(talep.durum).toBe('BEKLIYOR');
    expect(talep.belgeler[0].onayDurumu).toBe('REDDEDILDI');

    await dosyali(ogrenci, `/api/belge-talepleri/${talepId}/yanit`, {}, { icerik: PDF, ad: 'icerikler-imzali.pdf' });
    const yeni = await prisma.belge.findFirst({ where: { belgeTalebiId: talepId, onayDurumu: 'ONAY_BEKLIYOR' } });
    expect(yeni.surumNo).toBe(2);

    // Belge onay kuyruğundan onaylanınca talep de kapanır
    expect((await post(koordinator, `/api/belgeler/${yeni.id}/karar`, { karar: 'ONAYLA' })).status).toBe(200);
    talep = await prisma.belgeTalebi.findUnique({ where: { id: talepId } });
    expect(talep.durum).toBe('ONAYLANDI');
    expect(talep.kapanis).not.toBeNull();
  });

  it('yalnız bilgi istenen talep açıklamayla yanıtlanır; koordinatör iptal edebilir', async () => {
    const { talep } = (await post(koordinator, `/api/ogrenciler/${ogrenciId}/belge-talepleri`, { aciklama: 'Anadal danışmanınızın adını yazın.' })).body;
    expect((await dosyali(ogrenci, `/api/belge-talepleri/${talep.id}/yanit`, { yanit: 'Dr. Örnek Danışman' })).status).toBe(200);
    expect((await prisma.belgeTalebi.findUnique({ where: { id: talep.id } })).yanit).toBe('Dr. Örnek Danışman');
    expect((await post(koordinator, `/api/belge-talepleri/${talep.id}/iptal`, { gerekce: 'Gerek kalmadı.' })).status).toBe(200);
    expect((await post(koordinator, `/api/belge-talepleri/${talep.id}/iptal`, { gerekce: 'Gerek kalmadı.' })).status).toBe(409);
  });

  it('öğrenci ve bölüm başkanı belge talebi oluşturamaz', async () => {
    expect((await post(ogrenci, `/api/ogrenciler/${ogrenciId}/belge-talepleri`, { aciklama: 'x' })).status).toBe(403);
    expect((await post(baskan, `/api/ogrenciler/${ogrenciId}/belge-talepleri`, { aciklama: 'x' })).status).toBe(403);
  });
});

describe('Koordinatör belge yüklemesi ve özel notlar', () => {
  it('koordinatörün yüklediği belge onaylı başlar ve kartta görünür', async () => {
    const yanit = await dosyali(koordinator, `/api/ogrenciler/${ogrenciId}/belgeler`, { tur: 'YONETIM_KURULU_YAZISI' }, { icerik: PDF, ad: 'yk-karari.pdf' });
    expect(yanit.status).toBe(201);
    expect(yanit.body.belge.onayDurumu).toBe('ONAYLANDI');
    const kart = (await ogrenci.ajan.get('/api/kartim')).body.kart;
    expect(kart.belgeler.find((b) => b.id === yanit.body.belge.id).kaynak).toBe('KOORDINATOR');
    expect((await dosyali(ogrenci, `/api/ogrenciler/${ogrenciId}/belgeler`, { tur: 'RESMI_YAZI' }, { icerik: PDF, ad: 'x.pdf' })).status).toBe(403);
  });

  it('özel notu yalnız koordinatör yazar ve görür; not metni işlem kaydına girmez', async () => {
    const yanit = await post(koordinator, `/api/ogrenciler/${ogrenciId}/notlar`, { metin: 'Gizli: aile durumu nedeniyle esneklik.' });
    expect(yanit.status).toBe(201);
    const notlar = (await koordinator.ajan.get(`/api/ogrenciler/${ogrenciId}/notlar`)).body.notlar;
    expect(notlar[0].metin).toMatch(/Gizli/);

    expect((await baskan.ajan.get(`/api/ogrenciler/${ogrenciId}/notlar`)).status).toBe(403);
    expect((await ogrenci.ajan.get(`/api/ogrenciler/${ogrenciId}/notlar`)).status).toBe(403);
    const kart = JSON.stringify((await ogrenci.ajan.get('/api/kartim')).body);
    expect(kart).not.toMatch(/Gizli/);
    const kayit = await prisma.islemKaydi.findFirst({ where: { varlikId: yanit.body.not.id } });
    expect(JSON.stringify(kayit)).not.toMatch(/Gizli/);
  });

  it('not silinmez, gerekçeyle iptal edilir', async () => {
    const { not } = (await post(koordinator, `/api/ogrenciler/${ogrenciId}/notlar`, { metin: 'Yanlış öğrenciye yazıldı.' })).body;
    expect((await post(koordinator, `/api/koordinator-notlari/${not.id}/iptal`, { gerekce: 'Yanlış kişi' })).status).toBe(200);
    const notlar = (await koordinator.ajan.get(`/api/ogrenciler/${ogrenciId}/notlar`)).body.notlar;
    expect(notlar.find((n) => n.id === not.id).iptal).toBe(true);
  });
});
