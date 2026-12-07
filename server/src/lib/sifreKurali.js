// Şifre kuralları. Uzunluk asıl korumadır; yaygın şifreler ve kişisel bilgiler ayrıca reddedilir.
// (Şifreler argon2 ile özetlenir; düz metin hiçbir yerde saklanmaz.)

export const SIFRE_KURALLARI = [
  'En az 10 karakter',
  'En az bir harf ve bir rakam',
  'Yaygın şifreler (123456, qwerty, sifre…) kullanılamaz',
  'E-posta adınızı veya öğrenci numaranızı içeremez',
];

// En sık kullanılan şifreler ve Türkçe karşılıkları (küçük harfle, harf/rakam dışı karakterler atılmış)
const YAYGIN = new Set([
  '123456', '1234567', '12345678', '123456789', '1234567890', '12345678910', '0123456789', '111111', '000000', '123123',
  'password', 'password1', 'password123', 'passw0rd', 'qwerty', 'qwerty123', 'qwertyuiop', 'asdfgh', 'asdfghjkl', 'zxcvbnm',
  'abc123', 'abcd1234', 'abcdef', 'iloveyou', 'admin', 'admin123', 'welcome', 'welcome1', 'letmein', 'monkey', 'dragon',
  'sifre', 'sifre123', 'sifre1234', 'parola', 'parola123', 'parola1234', 'sifrem', 'sifrem123', 'merhaba', 'merhaba123',
  'galatasaray', 'galatasaray1905', 'fenerbahce', 'fenerbahce1907', 'besiktas', 'besiktas1903', 'trabzonspor', 'turkiye',
  'istanbul', 'ankara', 'konya', 'konya42', 'selcuk', 'selcuk123', 'selcukuniversitesi', 'universite', 'ogrenci', 'ogrenci123',
  'qwe123', 'q1w2e3r4', '1q2w3e4r', '1q2w3e4r5t', 'aa123456', 'a123456789', 'asd123', 'deneme', 'deneme123',
]);

const sade = (s) => s.toLocaleLowerCase('tr').normalize('NFD').replace(/\p{M}/gu, '').replace(/ı/g, 'i').replace(/[^a-z0-9]/g, '');

// Uygunsa null, değilse kullanıcıya gösterilecek ilk sorunu döndürür.
// kisisel: şifrede geçmemesi gereken bilgiler (e-postanın @ öncesi, öğrenci no)
export function sifreSorunu(sifre, kisisel = []) {
  if (typeof sifre !== 'string' || sifre.length < 10) return 'Şifre en az 10 karakter olmalı.';
  if (sifre.length > 128) return 'Şifre en çok 128 karakter olabilir.';
  if (!/\p{L}/u.test(sifre) || !/\d/.test(sifre)) return 'Şifre en az bir harf ve bir rakam içermeli.';
  if (new Set(sifre).size < 5) return 'Şifre çok fazla tekrar eden karakter içeriyor.';
  const s = sade(sifre);
  // Sondaki rakam ve işaretler atılınca yaygın bir şifre kalıyorsa (ör. "Galatasaray1905!") reddedilir
  if (YAYGIN.has(s) || YAYGIN.has(s.replace(/\d+$/, ''))) return 'Bu şifre çok yaygın; tahmin edilmesi kolay. Başka bir şifre seçin.';
  for (const bilgi of kisisel.map((k) => sade(String(k ?? ''))).filter((k) => k.length >= 4)) {
    if (s.includes(bilgi)) return 'Şifre e-posta adınızı veya öğrenci numaranızı içeremez.';
  }
  return null;
}
