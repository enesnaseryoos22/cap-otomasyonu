import { useEffect, useState } from 'react';
import {
  Alert, Button, Dialog, DialogActions, DialogContent, DialogTitle, MenuItem, Stack, TextField, Typography,
} from '@mui/material';
import { api } from '../api.js';
import { BELGE_TURU, DONEMLI_BELGELER, KOORDINATOR_BELGE_TURLERI, OGRENCI_BELGE_TURLERI, donemAdi } from '../etiketler.js';

// Belge yükleme penceresi. Asıl tür ve güvenlik kontrolü sunucudadır.
// Öğrenci kendi kartına yükler (onay bekler); transkriptlerde hangi döneme ait olduğu seçilir.
// Koordinatör kullanımı: ogrenciId verilir; belge öğrencinin kartına onaylı olarak eklenir.
export default function BelgeYukleDialog({ acik, kapat, yuklendi, ogrenciId }) {
  const turler = ogrenciId ? KOORDINATOR_BELGE_TURLERI : OGRENCI_BELGE_TURLERI;
  const [tur, setTur] = useState(turler[0]);
  const [donemler, setDonemler] = useState([]);
  const [donemId, setDonemId] = useState('');
  const [kurallar, setKurallar] = useState(null); // dosya boyutu ve türü (kural ayarlarından)
  const [dosya, setDosya] = useState(null);
  const [hata, setHata] = useState('');
  const [gonderiliyor, setGonderiliyor] = useState(false);
  const donemli = DONEMLI_BELGELER.includes(tur);

  useEffect(() => {
    if (!acik) return;
    api('/donemler').then((v) => setDonemler(v.donemler)).catch((e) => setHata(e.message));
    api('/dosya-kurallari').then(setKurallar).catch((e) => setHata(e.message));
  }, [acik]);

  async function gonder(e) {
    e.preventDefault();
    setHata('');
    if (donemli && !donemId) return setHata('Transkriptin ait olduğu dönemi seçin.');
    if (!dosya) return setHata('Dosya seçin.');
    const form = new FormData();
    form.append('tur', tur);
    if (donemli) form.append('donemId', donemId);
    form.append('dosya', dosya);
    setGonderiliyor(true);
    try {
      await api(ogrenciId ? `/ogrenciler/${ogrenciId}/belgeler` : '/belgeler', { method: 'POST', govde: form });
      setDosya(null);
      yuklendi();
    } catch (err) {
      setHata(err.message);
    } finally {
      setGonderiliyor(false);
    }
  }

  return (
    <Dialog open={acik} onClose={kapat} fullWidth maxWidth="sm">
      <DialogTitle>Belge Yükle</DialogTitle>
      <DialogContent>
        <Stack component="form" id="belge-yukle" onSubmit={gonder} spacing={2} sx={{ mt: 1 }}>
          {hata && <Alert severity="error">{hata}</Alert>}
          <TextField select label="Belge türü" value={tur} onChange={(e) => setTur(e.target.value)}>
            {turler.map((t) => <MenuItem key={t} value={t}>{BELGE_TURU[t]}</MenuItem>)}
          </TextField>
          {donemli && (
            <TextField select label="Dönem" value={donemId} onChange={(e) => setDonemId(e.target.value)}>
              {donemler.map((d) => <MenuItem key={d.id} value={d.id}>{donemAdi(d)}</MenuItem>)}
            </TextField>
          )}
          <Button variant="outlined" component="label">
            Dosya Seç
            <input hidden type="file" accept={kurallar?.uzantilar.map((u) => `.${u}`).join(',')} onChange={(e) => setDosya(e.target.files[0] ?? null)} />
          </Button>
          {dosya && <Typography variant="body2">Seçilen: {dosya.name}</Typography>}
          <Alert severity="info">
            {kurallar && `${kurallar.turler}; en çok ${kurallar.maxMb} MB. `}
            {ogrenciId ? 'Koordinatörün yüklediği belge onaylı olarak kaydedilir; öğrenci kartında görür.' : 'Belge koordinatör onaylayana kadar "Onay bekliyor" durumunda kalır.'}
            Yüklenen belgeler silinemez; düzeltme için yeni sürüm yüklenir.
            {tur === 'CAP_YDP_TRANSKRIPTI' && ' Dönem sonu notları, o dönemin ÇAP/YDP transkripti yüklenmeden onaya gönderilemez.'}
          </Alert>
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button onClick={kapat}>Vazgeç</Button>
        <Button type="submit" form="belge-yukle" variant="contained" disabled={gonderiliyor}>Yükle</Button>
      </DialogActions>
    </Dialog>
  );
}
