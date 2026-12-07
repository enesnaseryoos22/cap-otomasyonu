import { useEffect, useState } from 'react';
import { Alert, Button, LinearProgress, Stack } from '@mui/material';
import AnaDuzen from '../components/AnaDuzen.jsx';
import OgrenciKarti from '../components/OgrenciKarti.jsx';
import KatalogDialog from '../components/KatalogDialog.jsx';
import BelgeYukleDialog from '../components/BelgeYukleDialog.jsx';
import NotGirisDialog from '../components/NotGirisDialog.jsx';
import DersTalepleri from '../components/DersTalepleri.jsx';
import Mesajlar from '../components/Mesajlar.jsx';
import { api } from '../api.js';

// Öğrenci yalnız kendi kartını görür: katalogdan ders seçer, dönem derslerini ve notlarını girer, belge yükler.
export default function OgrenciPaneli() {
  const [kart, setKart] = useState(null);
  const [hata, setHata] = useState('');
  const [pencere, setPencere] = useState(null); // 'katalog' | 'belge' | 'not'

  const yukle = () => api('/kartim').then((v) => setKart(v.kart)).catch((e) => setHata(e.message));
  useEffect(() => { yukle(); }, []);

  if (hata) return <AnaDuzen baslik="Öğrenci Paneli"><Alert severity="error">{hata}</Alert></AnaDuzen>;
  if (!kart) return <AnaDuzen baslik="Öğrenci Paneli"><LinearProgress /></AnaDuzen>;

  // Etkin plan dersleri katalogda "Planda" görünür; reddedilen, iptal edilen ve çıkarılan dersler yeniden seçilebilir.
  const plandakiKodlar = new Set(kart.planDersleri
    .filter((p) => ['ONAY_BEKLIYOR', 'ONAYLANDI'].includes(p.onayDurumu) && p.durum !== 'CIKARILDI')
    .map((p) => p.ders.kod));
  const kapat = () => setPencere(null);

  async function dersSec(d) {
    await api('/plan', { method: 'POST', govde: { dersId: d.id } });
    yukle();
    return `${d.kod} ${d.ad} onaya gönderildi.`;
  }

  return (
    <AnaDuzen baslik="Öğrenci Paneli">
      <OgrenciKarti
        kart={kart}
        rol="OGRENCI"
        yenile={yukle}
        ustDugme={(
          <Stack direction="row" spacing={1}>
            <Button variant="contained" onClick={() => setPencere('katalog')}>Katalogdan Ders Seç</Button>
            <Button variant="outlined" onClick={() => setPencere('not')}>Dönem Sonu Not Girişi</Button>
          </Stack>
        )}
        belgeDugmesi={<Button variant="contained" onClick={() => setPencere('belge')}>Belge Yükle</Button>}
      />
      <DersTalepleri rol="OGRENCI" />
      <Mesajlar rol="OGRENCI" />

      <KatalogDialog
        acik={pencere === 'katalog'} kapat={kapat} sec={dersSec} plandakiKodlar={plandakiKodlar} protokolFiltresi
        bilgi='Seçtiğiniz ders koordinatör onaylayana kadar "Onay bekliyor" durumunda kalır. Katalogda olmayan bir ders için "Katalog Dışı Ders Talepleri" bölümünden talep gönderin.'
      />
      <BelgeYukleDialog acik={pencere === 'belge'} kapat={kapat} yuklendi={() => { kapat(); yukle(); }} />
      <NotGirisDialog acik={pencere === 'not'} kapat={kapat} kart={kart} yenile={yukle} />
    </AnaDuzen>
  );
}
