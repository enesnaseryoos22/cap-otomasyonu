import { islemKaydet } from './islemKaydi.js';
import { bildir } from './bildirim.js';

// Ek belge talebinin sonucu: talep ve ona bağlı bekleyen belge birlikte güncellenir.
// Onay: talep kapanır, belge onaylanır. Ret: belge reddedilir, talep yeniden öğrenciden yanıt bekler.
// Hem talep ekranından hem belge onay kuyruğundan aynı yolla çağrılır.
export async function talepSonucu(tx, req, talep, onay, gerekceMetni) {
  const bekleyen = await tx.belge.findFirst({ where: { belgeTalebiId: talep.id, onayDurumu: 'ONAY_BEKLIYOR' } });
  if (bekleyen) {
    await tx.belge.update({
      where: { id: bekleyen.id },
      data: onay
        ? { onayDurumu: 'ONAYLANDI', onaylayanId: req.kullanici.id, onayTarihi: new Date() }
        : { onayDurumu: 'REDDEDILDI', onaylayanId: req.kullanici.id, redGerekcesi: gerekceMetni },
    });
  }
  await tx.belgeTalebi.update({
    where: { id: talep.id },
    data: onay ? { durum: 'ONAYLANDI', kapanis: new Date() } : { durum: 'BEKLIYOR' },
  });
  await islemKaydet({
    kullaniciId: req.kullanici.id, eylem: onay ? 'BELGE_TALEBI_KABUL_EDILDI' : 'BELGE_TALEBI_GERI_CEVRILDI',
    varlik: 'BelgeTalebi', varlikId: talep.id,
    eskiDeger: { durum: talep.durum },
    yeniDeger: { durum: onay ? 'ONAYLANDI' : 'BEKLIYOR', gerekce: gerekceMetni, belge: bekleyen?.orijinalAd },
    ipAdresi: req.ip,
  }, tx);
  const ogrenci = await tx.ogrenci.findUnique({ where: { id: talep.ogrenciId } });
  await bildir(tx, {
    alicilar: [ogrenci.kullaniciId], tur: 'BELGE_TALEBI',
    baslik: onay ? 'Belge talebi yanıtınız kabul edildi' : 'Belge talebi yanıtınız geri çevrildi',
    metin: onay ? talep.aciklama : gerekceMetni, varlik: 'BelgeTalebi', varlikId: talep.id,
  });
}
