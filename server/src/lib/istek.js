import { z } from 'zod';

// İstek gövdesini Zod şemasıyla doğrular. Geçersizse 400 yanıtı gönderir ve null döner.
// Kullanım: const veri = dogrula(sema, req, res); if (!veri) return;
export function dogrula(sema, req, res) {
  const sonuc = sema.safeParse(req.body);
  if (!sonuc.success) {
    res.status(400).json({ hata: sonuc.error.issues[0].message });
    return null;
  }
  return sonuc.data;
}

export const gerekce = z.string({ required_error: 'Gerekçe yazın.' }).trim()
  .min(3, 'Gerekçe en az 3 karakter olmalı.').max(500, 'Gerekçe en çok 500 karakter olabilir.');

export const gerekceSemasi = z.object({ gerekce });

// Koordinatörün onay veya ret kararı (ret için gerekçe zorunlu)
export const kararSemasi = z.discriminatedUnion('karar', [
  z.object({ karar: z.literal('ONAYLA') }),
  z.object({ karar: z.literal('REDDET'), gerekce }),
], { errorMap: () => ({ message: 'Karar seçin.' }) });

export const kimlik = (ad) => z.string({ required_error: `${ad} seçin.` }).uuid(`${ad} seçin.`);

// Transaction içinden { durum, hata } döndürülürse uygun yanıtı gönderir.
export function hataVarsaGonder(res, sonuc) {
  if (sonuc?.hata) {
    res.status(sonuc.durum ?? 400).json({ hata: sonuc.hata });
    return true;
  }
  return false;
}
