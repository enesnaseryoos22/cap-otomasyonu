import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { girisSemasi } from '../validation/kimlik.js';
import argon2 from 'argon2';
import { z } from 'zod';
import { prisma } from '../lib/prisma.js';
import { SIFRE_KURALLARI, sifreSorunu } from '../lib/sifreKurali.js';
import { girisYap, GirisHatasi, kullaniciBilgisi, tokenCoz, tokenUret } from '../services/kimlikServisi.js';
import { girisGerekli, csrfJetonuUret, OTURUM_CEREZI, CSRF_CEREZI } from '../middleware/kimlik.js';
import { islemKaydet } from '../lib/islemKaydi.js';
import { ayarlar } from '../ayarlar.js';

const router = Router();

// Aynı IP'den 15 dakikada en çok 20 giriş denemesi
const girisSiniri = rateLimit({
  windowMs: 15 * 60_000,
  limit: 20,
  standardHeaders: true,
  legacyHeaders: false,
  message: { hata: 'Çok fazla giriş denemesi. Lütfen biraz sonra tekrar deneyin.' },
});

// Şifre değiştirmede mevcut şifre tahminine karşı ayrı sınır
const sifreSiniri = rateLimit({
  windowMs: 15 * 60_000,
  limit: 20,
  standardHeaders: true,
  legacyHeaders: false,
  message: { hata: 'Çok fazla deneme. Lütfen biraz sonra tekrar deneyin.' },
});

const cerezAyari = {
  sameSite: 'strict',
  secure: ayarlar.uretimde,
  maxAge: ayarlar.oturumSuresiSaat * 3600_000,
  path: '/',
};

router.post('/giris', girisSiniri, async (req, res, next) => {
  const sonuc = girisSemasi.safeParse(req.body);
  if (!sonuc.success) return res.status(400).json({ hata: sonuc.error.issues[0].message });

  try {
    const { token, kullanici } = await girisYap(sonuc.data.eposta, sonuc.data.sifre, req.ip);
    res.cookie(OTURUM_CEREZI, token, { ...cerezAyari, httpOnly: true });
    res.cookie(CSRF_CEREZI, csrfJetonuUret(), { ...cerezAyari, httpOnly: false });
    res.json({ kullanici });
  } catch (e) {
    if (e instanceof GirisHatasi) return res.status(401).json({ hata: e.message });
    next(e);
  }
});

router.post('/cikis', async (req, res) => {
  try {
    const { sub } = tokenCoz(req.cookies[OTURUM_CEREZI]);
    await islemKaydet({ kullaniciId: sub, eylem: 'CIKIS', varlik: 'Kullanici', varlikId: sub, ipAdresi: req.ip });
  } catch {
    // Oturum zaten geçersizse yalnız çerezler temizlenir.
  }
  res.clearCookie(OTURUM_CEREZI, { path: '/' });
  res.clearCookie(CSRF_CEREZI, { path: '/' });
  res.json({ tamam: true });
});

// Şifre değiştirme (geçici şifreyle ilk girişte zorunlu). Yeni şifre kurallara uymalı ve eskisinden farklı olmalı.
// Şifre değişince diğer cihazlardaki açık oturumlar kapanır; bu oturuma yeni çerez verilir.
router.post('/sifre', sifreSiniri, girisGerekli, async (req, res, next) => {
  const veri = z.object({ mevcutSifre: z.string().max(200), yeniSifre: z.string().max(200) }).safeParse(req.body);
  if (!veri.success) return res.status(400).json({ hata: 'Mevcut ve yeni şifreyi yazın.' });
  try {
    const kullanici = await prisma.kullanici.findUnique({ where: { id: req.kullanici.id }, include: { ogrenci: true } });
    if (!(await argon2.verify(kullanici.sifreHash, veri.data.mevcutSifre))) {
      await islemKaydet({ kullaniciId: kullanici.id, eylem: 'SIFRE_DEGISTIRME_BASARISIZ', varlik: 'Kullanici', varlikId: kullanici.id, ipAdresi: req.ip });
      return res.status(400).json({ hata: 'Mevcut şifre hatalı.' });
    }
    const sorun = sifreSorunu(veri.data.yeniSifre, [kullanici.eposta.split('@')[0], kullanici.ogrenci?.ogrenciNo, kullanici.ogrenci?.capOgrenciNo]);
    if (sorun) return res.status(400).json({ hata: sorun });
    if (await argon2.verify(kullanici.sifreHash, veri.data.yeniSifre)) return res.status(400).json({ hata: 'Yeni şifre eskisiyle aynı olamaz.' });

    // Saniyeye yuvarlanır: token zamanı (iat) saniye cinsindendir
    const sifreDegisme = new Date(Math.floor(Date.now() / 1000) * 1000);
    await prisma.kullanici.update({
      where: { id: kullanici.id },
      data: { sifreHash: await argon2.hash(veri.data.yeniSifre), sifreDegistirmeli: false, sifreDegisme },
    });
    await islemKaydet({ kullaniciId: kullanici.id, eylem: 'SIFRE_DEGISTIRILDI', varlik: 'Kullanici', varlikId: kullanici.id, ipAdresi: req.ip });
    res.cookie(OTURUM_CEREZI, tokenUret(kullanici), { ...cerezAyari, httpOnly: true });
    res.json({ kullanici: await kullaniciBilgisi(kullanici.id) });
  } catch (e) {
    next(e);
  }
});

// Şifre kuralları (şifre değiştirme sayfasında gösterilir)
router.get('/sifre-kurallari', (req, res) => res.json({ kurallar: SIFRE_KURALLARI }));

router.get('/ben', girisGerekli, async (req, res) => {
  const kullanici = await kullaniciBilgisi(req.kullanici.id);
  if (!kullanici) return res.status(401).json({ hata: 'Oturum açmanız gerekiyor.' });
  res.json({ kullanici });
});

export default router;
