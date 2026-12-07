import { api } from './api.js';

// Koordinatörün onay/ret kararı. kaynak: '/plan', '/belgeler', '/denemeler' veya '/not-girisleri'.
// Ret gerekçesi işlem penceresinden (useIslemDialog) alınır.
// Kullanım: kararVer(islemAc, '/plan', id, 'REDDET', yenile)
export function kararVer(islemAc, kaynak, id, karar, tamam) {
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
