import { api } from './api.js';
import { sartliSonucAlani } from './etiketler.js';

// Koordinatörün onay/ret kararı. kaynak: '/plan', '/belgeler', '/denemeler' veya '/not-girisleri'.
// Ret gerekçesi işlem penceresinden (useIslemDialog) alınır.
// Kullanım: kararVer(islemAc, '/plan', id, 'REDDET', yenile)
// sartliHarf: onaylanan not şartlı bir harfse (ör. DC) transkriptteki sonuç pencereden seçilir.
export function kararVer(islemAc, kaynak, id, karar, tamam, sartliHarf) {
  if (karar === 'ONAYLA' && sartliHarf) {
    islemAc({
      baslik: `Notu onayla: ${sartliHarf}`,
      aciklama: 'Şartlı geçer notunun sonucu dönem ortalamasına bağlıdır. Transkriptte bu dersin sonucuna bakın.',
      alanlar: [{ ...sartliSonucAlani([sartliHarf]), goster: undefined }],
      dugme: 'Onayla',
      renk: 'success',
      gonder: async ({ sartliSonuc }) => {
        await api(`${kaynak}/${id}/karar`, { method: 'POST', govde: { karar, sartliSonuc } });
        tamam();
      },
    });
    return Promise.resolve();
  }
  if (karar === 'ONAYLA') {
    return api(`${kaynak}/${id}/karar`, { method: 'POST', govde: { karar } }).then(tamam);
  }
  islemAc({
    baslik: 'Reddet',
    aciklama: 'Reddedilen kayıt silinmez; gerekçesiyle arşivde kalır ve öğrenci gerekçeyi görür.',
    alanlar: [{ ad: 'gerekce', etiket: 'Ret gerekçesi', tur: 'metin' }],
    dugme: 'Reddet',
    renk: 'error',
    gonder: async ({ gerekce }) => {
      await api(`${kaynak}/${id}/karar`, { method: 'POST', govde: { karar, gerekce } });
      tamam();
    },
  });
  return Promise.resolve();
}
