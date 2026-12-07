import { useEffect, useState } from 'react';
import { Link as RouterLink } from 'react-router';
import { Alert, Button, Stack } from '@mui/material';
import AnaDuzen from '../components/AnaDuzen.jsx';
import OzetKarti from '../components/OzetKarti.jsx';
import OgrenciTablosu from '../components/OgrenciTablosu.jsx';
import IslemKaydiTablosu from '../components/IslemKaydiTablosu.jsx';
import OnayBekleyenler from '../components/OnayBekleyenler.jsx';
import AcikUyarilar from '../components/AcikUyarilar.jsx';
import Mesajlar from '../components/Mesajlar.jsx';
import { api } from '../api.js';

// Koordinatör ve bölüm başkanının ana paneli. Bölüm başkanı aynı bilgileri görür ama değiştiremez.
export default function YonetimPaneli({ baslik, saltOkunur = false }) {
  const [ozet, setOzet] = useState(null);
  const [surum, setSurum] = useState(0); // bir kayıt değişince özet ve işlem kaydı yenilenir
  const [hata, setHata] = useState('');

  useEffect(() => {
    api('/panel').then((v) => { setOzet(v); setHata(''); }).catch((e) => setHata(`Özet yüklenemedi: ${e.message}`));
  }, [surum]);

  return (
    <AnaDuzen baslik={baslik}>
      {saltOkunur && (
        <Alert severity="info" sx={{ mb: 3 }}>
          Bu hesap yalnız görüntüleme yetkisine sahiptir; kayıtlarda değişiklik yapılamaz.
        </Alert>
      )}
      {hata && <Alert severity="error" sx={{ mb: 3 }}>{hata}</Alert>}
      {ozet && (
        <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2} sx={{ mb: 3 }}>
          <OzetKarti etiket="Toplam öğrenci" deger={ozet.ogrenciSayisi.toplam} />
          <OzetKarti etiket="Çift Anadal" deger={ozet.ogrenciSayisi.cap} />
          <OzetKarti etiket="Yandal" deger={ozet.ogrenciSayisi.ydp} />
          <OzetKarti etiket="Onay bekleyen" deger={ozet.onayBekleyen} />
        </Stack>
      )}
      <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2} sx={{ mb: 3 }}>
        <Button variant="outlined" component={RouterLink} to="/katalog">Ders Kataloğu ve Ders Talepleri</Button>
        <Button variant="outlined" component={RouterLink} to="/kurallar">Yönerge Kuralları</Button>
        {!saltOkunur && <Button variant="outlined" component={RouterLink} to="/aktarim">Veri Aktarımı (CSV)</Button>}
      </Stack>
      <Stack spacing={3}>
        <OnayBekleyenler key={`onay-${surum}`} onaylayabilir={!saltOkunur} degisti={() => setSurum((s) => s + 1)} />
        <AcikUyarilar key={`uyari-${surum}`} koordinator={!saltOkunur} degisti={() => setSurum((s) => s + 1)} />
        <Mesajlar rol={saltOkunur ? 'BOLUM_BASKANI' : 'KOORDINATOR'} ogrenciGoster />
        <OgrenciTablosu yonetebilir={!saltOkunur} degisti={() => setSurum((s) => s + 1)} />
        <IslemKaydiTablosu key={surum} />
      </Stack>
    </AnaDuzen>
  );
}
