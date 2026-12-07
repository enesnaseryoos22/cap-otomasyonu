import crypto from 'node:crypto';
import { tokenCoz } from '../services/kimlikServisi.js';
import { prisma } from '../lib/prisma.js';

export const OTURUM_CEREZI = 'oturum';
export const CSRF_CEREZI = 'csrf';

// Geçici şifreyle giren kullanıcının şifresini değiştirmeden kullanabileceği adresler
const SIFRE_DEGISMEDEN_ACIK = ['/api/kimlik/ben', '/api/kimlik/sifre'];

// Oturum çerezini doğrular ve req.kullanici'yi doldurur. Hesap her istekte veritabanından okunur:
//  - pasif yapılan hesabın açık oturumu hemen kapanır,
//  - şifre değişince (veya sıfırlanınca) ondan önce açılmış oturumlar geçersiz olur,
//  - rol değişikliği hemen geçerli olur,
//  - geçici şifreyle giren kullanıcı şifresini değiştirene kadar başka işlem yapamaz.
// Bölüm başkanı salt okunurdur: GET dışındaki her isteği sunucu reddeder.
export async function girisGerekli(req, res, next) {
  if (req.kullanici) return next(); // aynı istekte önceki bir yönlendiricide doğrulandı
  const token = req.cookies[OTURUM_CEREZI];
  if (!token) return res.status(401).json({ hata: 'Oturum açmanız gerekiyor.' });
  let icerik;
  try {
    icerik = tokenCoz(token);
  } catch {
    return res.status(401).json({ hata: 'Oturumunuzun süresi doldu, tekrar giriş yapın.' });
  }
  let hesap;
  try {
    hesap = await prisma.kullanici.findUnique({
      where: { id: icerik.sub }, select: { rol: true, aktif: true, sifreDegistirmeli: true, sifreDegisme: true },
    });
  } catch (e) {
    return next(e);
  }
  if (!hesap?.aktif || (hesap.sifreDegisme && icerik.iat * 1000 < hesap.sifreDegisme.getTime())) {
    return res.status(401).json({ hata: 'Oturumunuz kapandı, tekrar giriş yapın.' });
  }
  req.kullanici = { id: icerik.sub, rol: hesap.rol };
  if (hesap.sifreDegistirmeli && !SIFRE_DEGISMEDEN_ACIK.includes(req.originalUrl.split('?')[0])) {
    return res.status(403).json({ hata: 'Devam etmek için önce geçici şifrenizi değiştirin.', kod: 'SIFRE_DEGISTIRMELI' });
  }
  // (kendi şifresini değiştirmek hariç)
  if (req.kullanici.rol === 'BOLUM_BASKANI' && req.method !== 'GET' && req.originalUrl !== '/api/kimlik/sifre') {
    return res.status(403).json({ hata: 'Bölüm başkanı hesabı yalnız görüntüleme yapabilir.' });
  }
  next();
}

// Kullanım: rolGerekli('KOORDINATOR', 'BOLUM_BASKANI')
export function rolGerekli(...roller) {
  return (req, res, next) => {
    if (!roller.includes(req.kullanici?.rol)) {
      return res.status(403).json({ hata: 'Bu işlem için yetkiniz yok.' });
    }
    next();
  };
}

// CSRF koruması (double-submit): girişte rastgele bir değer, JavaScript'in okuyabildiği
// bir çereze yazılır. Arayüz her değiştirici istekte bu değeri X-CSRF-Token başlığında gönderir.
// Başka bir site çerezi okuyamadığı için başlığı da üretemez.
export function csrfJetonuUret() {
  return crypto.randomBytes(32).toString('hex');
}

export function csrfKontrol(req, res, next) {
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();
  const cerez = req.cookies[CSRF_CEREZI];
  const baslik = req.get('X-CSRF-Token');
  if (!cerez || !baslik || cerez.length !== baslik.length ||
      !crypto.timingSafeEqual(Buffer.from(cerez), Buffer.from(baslik))) {
    return res.status(403).json({ hata: 'Güvenlik doğrulaması başarısız (CSRF). Sayfayı yenileyin.' });
  }
  next();
}
