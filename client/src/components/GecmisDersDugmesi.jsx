import { useState } from 'react';
import { Button, Typography } from '@mui/material';
import { api } from '../api.js';
import { DONEM, sartliSonucAlani } from '../etiketler.js';

// İçinde bulunulan akademik yıldan geriye dönemler (sistemde olmayan eski dönem aktarımda eklenir)
function donemListesi(yilSayisi = 10) {
  const bugun = new Date();
  const ilkYil = bugun.getMonth() >= 8 ? bugun.getFullYear() : bugun.getFullYear() - 1; // Güz eylülde başlar
  const liste = [];
  for (let y = ilkYil; y > ilkYil - yilSayisi; y -= 1) {
    for (const tur of ['YAZ', 'BAHAR', 'GUZ']) liste.push({ deger: `${y}-${y + 1} ${tur}`, etiket: `${y}-${y + 1} ${DONEM[tur]}` });
  }
  return liste;
}

// Koordinatör, mevcut öğrencinin geçmiş dönemde aldığı dersi notuyla girer.
// Ders planda yoksa eklenir; kayıt onaylı başlar ve "geçmiş aktarım" olarak işaretlenir.
export default function GecmisDersDugmesi({ ogrenciId, islemAc, yenile }) {
  const [hata, setHata] = useState('');
  async function ac() {
    const [{ dersler }, { harfNotlari, sartliHarfler }] = await Promise.all([api('/katalog'), api('/donemler')]);
    const donemler = donemListesi();
    islemAc({
      baslik: 'Geçmiş Ders Aktar',
      aciklama: 'Sisteme yeni alınan öğrencinin önceki dönemlerde aldığı ders. Kayıt onaylı girilir ve "geçmiş aktarım" olarak işaretlenir. Çok sayıda kayıt için Veri Aktarımı (CSV) sayfasını kullanın.',
      alanlar: [
        { ad: 'dersId', etiket: 'Ders', tur: 'secim', baslangic: dersler[0]?.id ?? '', secenekler: dersler.map((d) => ({ deger: d.id, etiket: `${d.kod} ${d.ad} (${d.yariyil}. yy)` })) },
        { ad: 'donem', etiket: 'Alındığı dönem', tur: 'secim', baslangic: donemler[4].deger, secenekler: donemler },
        {
          ad: 'harfNotu', etiket: 'Harf notu', tur: 'secim', zorunlu: false, baslangic: '',
          secenekler: [{ deger: '', etiket: 'Not yok (devam ediyor)' }, ...harfNotlari.map((h) => ({ deger: h, etiket: h })), { deger: 'MUAF', etiket: 'Muaf' }],
        },
        sartliSonucAlani(sartliHarfler),
      ],
      dugme: 'Aktar',
      gonder: async (d) => {
        await api(`/ogrenciler/${ogrenciId}/gecmis-ders`, { method: 'POST', govde: d });
        yenile();
      },
    });
  }

  return (
    <>
      <Button variant="outlined" onClick={() => { setHata(''); ac().catch((e) => setHata(e.message)); }}>Geçmiş Ders Aktar</Button>
      {hata && <Typography variant="caption" color="error">{hata}</Typography>}
    </>
  );
}
