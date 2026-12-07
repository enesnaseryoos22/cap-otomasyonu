import { useEffect, useState } from 'react';
import { Alert, Box, Button, Paper, Typography } from '@mui/material';
import UyariListesi from './UyariListesi.jsx';
import { useIslemDialog } from './IslemDialog.jsx';
import { api } from '../api.js';

// Panelde tüm öğrencilerin açık uyarıları. Koordinatör kuralları dönem sonunda hepsi için çalıştırabilir.
export default function AcikUyarilar({ koordinator, degisti }) {
  const [uyarilar, setUyarilar] = useState(null);
  const [hata, setHata] = useState('');
  const [mesaj, setMesaj] = useState('');
  const [calisiyor, setCalisiyor] = useState(false);
  const [islemAc, islemPenceresi] = useIslemDialog();

  const yukle = () => api('/uyarilar').then((v) => setUyarilar(v.uyarilar)).catch((e) => setHata(e.message));
  useEffect(() => { yukle(); }, []);
  const yenile = () => { yukle(); degisti?.(); };

  async function kontrolEt() {
    setHata('');
    setMesaj('');
    setCalisiyor(true);
    try {
      const s = await api('/kurallar/kontrol', { method: 'POST' });
      setMesaj(`${s.ogrenci} öğrenci kontrol edildi; ${s.yeniUyari} yeni uyarı.`);
      yukle(); // panelin geri kalanı değişmez; mesaj kaybolmasın diye yalnız liste yenilenir
    } catch (e) {
      setHata(e.message);
    } finally {
      setCalisiyor(false);
    }
  }

  return (
    <Paper>
      <Box sx={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', p: 2, pb: 0, gap: 1 }}>
        <Typography variant="h6" sx={{ flexGrow: 1 }}>Açık Uyarılar{uyarilar && ` (${uyarilar.length})`}</Typography>
        {koordinator && <Button variant="outlined" onClick={kontrolEt} disabled={calisiyor}>Kuralları Şimdi Kontrol Et</Button>}
      </Box>
      {hata && <Alert severity="error" sx={{ m: 2, mb: 0 }}>{hata}</Alert>}
      {mesaj && <Alert severity="success" sx={{ m: 2, mb: 0 }} onClose={() => setMesaj('')}>{mesaj}</Alert>}
      {uyarilar && (
        <UyariListesi uyarilar={uyarilar} koordinator={koordinator} islemAc={islemAc} yenile={yenile} ogrenciGoster bosMetin="Açık uyarı yok." />
      )}
      {islemPenceresi}
    </Paper>
  );
}
