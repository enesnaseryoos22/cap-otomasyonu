// CSV dosyasını satırlara çevirir. Excel'in Türkçe kaydettiği dosyalar da okunur:
// ayırıcı ";" veya ",", kodlama UTF-8 veya Windows-1254, tırnaklı alanlar.

export class CsvHatasi extends Error {}

function metneCevir(tampon) {
  if (tampon.includes(0)) throw new CsvHatasi('Dosya metin (CSV) dosyası değil.');
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(tampon);
  } catch {
    return new TextDecoder('windows-1254').decode(tampon); // Excel'in eski Türkçe kodlaması
  }
}

// Tek satırı alanlara böler (tırnak içindeki ayırıcı ve "" kaçışı desteklenir)
function satirBol(satir, ayirici) {
  const alanlar = [];
  let alan = '';
  let tirnakta = false;
  for (let i = 0; i < satir.length; i += 1) {
    const c = satir[i];
    if (tirnakta) {
      if (c === '"' && satir[i + 1] === '"') { alan += '"'; i += 1; } else if (c === '"') tirnakta = false; else alan += c;
    } else if (c === '"') tirnakta = true;
    else if (c === ayirici) { alanlar.push(alan); alan = ''; } else alan += c;
  }
  alanlar.push(alan);
  return alanlar.map((a) => a.trim());
}

// Başlık adları sadeleştirilir: "Öğrenci No" → "ogrenci_no", "E-posta" → "eposta"
const TR = { ç: 'c', ğ: 'g', ı: 'i', ö: 'o', ş: 's', ü: 'u' };
export const baslikAdi = (b) => b.trim().toLocaleLowerCase('tr').replace(/[çğıöşü]/g, (c) => TR[c]).replace(/-/g, '').replace(/\s+/g, '_');

// zorunlu: bulunması gereken sütunlar. Dönüş: [{ no: dosyadaki satır numarası, alanlar: { sutun: deger } }]
export function csvCoz(tampon, zorunlu, enCokSatir = 2000) {
  const metin = metneCevir(tampon).replace(/^﻿/, '');
  const satirlar = metin.split(/\r?\n/);
  const ayirici = satirlar[0].includes(';') ? ';' : ',';
  const basliklar = satirBol(satirlar[0], ayirici).map(baslikAdi);
  const eksik = zorunlu.filter((z) => !basliklar.includes(z));
  if (eksik.length) throw new CsvHatasi(`Eksik sütun: ${eksik.join(', ')}. Örnek dosyadaki başlıkları kullanın.`);

  const sonuc = [];
  satirlar.slice(1).forEach((s, i) => {
    if (!s.trim()) return; // boş satır
    const degerler = satirBol(s, ayirici);
    sonuc.push({ no: i + 2, alanlar: Object.fromEntries(basliklar.map((b, j) => [b, degerler[j] ?? ''])) });
  });
  if (!sonuc.length) throw new CsvHatasi('Dosyada veri satırı yok.');
  if (sonuc.length > enCokSatir) throw new CsvHatasi(`Bir dosyada en çok ${enCokSatir} satır olabilir.`);
  return sonuc;
}
