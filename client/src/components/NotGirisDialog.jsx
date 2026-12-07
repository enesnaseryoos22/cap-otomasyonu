import { useEffect, useState } from 'react';
import {
  Alert, Button, Dialog, DialogActions, DialogContent, DialogTitle, MenuItem, Stack, Table, TableBody, TableCell,
  TableHead, TableRow, TextField, Typography,
} from '@mui/material';
import { api } from '../api.js';
import { ONAY_DURUMU, donemAdi } from '../etiketler.js';

// Dönem sonu not girişi. Önce o dönemin ÇAP/YDP transkripti yüklenir (S2), sonra notlar onaya gönderilir.
// Notu girilebilen dersler: o dönem alındığı onaylanmış, henüz notu olmayan ve bekleyen not girişi bulunmayan dersler.
export default function NotGirisDialog({ acik, kapat, kart, yenile }) {
  const [secenekler, setSecenekler] = useState({ donemler: [], harfNotlari: [] });
  const [donemId, setDonemId] = useState('');
  const [notlar, setNotlar] = useState({});
  const [dosya, setDosya] = useState(null);
  const [hata, setHata] = useState('');
  const [mesaj, setMesaj] = useState('');
  const [gonderiliyor, setGonderiliyor] = useState(false);

  // Notu girilebilecek denemeler (dönem dönem)
  const adaylar = kart.planDersleri.flatMap((p) => p.denemeler
    .filter((d) => d.onayDurumu === 'ONAYLANDI' && !d.harfNotu
      && !d.notGirisleri.some((n) => ['ONAY_BEKLIYOR', 'ONAYLANDI'].includes(n.onayDurumu)))
    .map((d) => ({ ...d, ders: p.ders })));
  const adayDonemler = secenekler.donemler.filter((d) => adaylar.some((a) => a.alinanDonem.id === d.id));
  const dersler = adaylar.filter((a) => a.alinanDonem.id === donemId);
  const transkript = kart.belgeler.find((b) => b.tur === 'CAP_YDP_TRANSKRIPTI' && b.donem?.id === donemId
    && ['ONAY_BEKLIYOR', 'ONAYLANDI'].includes(b.onayDurumu));

  useEffect(() => {
    if (!acik) return;
    setHata('');
    setMesaj('');
    setNotlar({});
    api('/donemler').then(setSecenekler).catch((e) => setHata(e.message));
  }, [acik]);
  // Seçili dönemde not girilecek ders kalmadıysa ilk uygun döneme geçilir
  const adayDonemIdleri = adayDonemler.map((d) => d.id).join();
  useEffect(() => {
    const idler = adayDonemIdleri.split(',').filter(Boolean);
    if (idler.length && !idler.includes(donemId)) setDonemId(idler[0]);
  }, [adayDonemIdleri, donemId]);

  async function transkriptYukle() {
    setHata('');
    if (!dosya) return setHata('Transkript dosyasını seçin.');
    const form = new FormData();
    form.append('tur', 'CAP_YDP_TRANSKRIPTI');
    form.append('donemId', donemId);
    form.append('dosya', dosya);
    setGonderiliyor(true);
    try {
      await api('/belgeler', { method: 'POST', govde: form });
      setDosya(null);
      await yenile();
    } catch (e) {
      setHata(e.message);
    } finally {
      setGonderiliyor(false);
    }
  }

  async function gonder() {
    setHata('');
    const girilen = Object.entries(notlar).filter(([, h]) => h).map(([denemeId, harfNotu]) => ({ denemeId, harfNotu }));
    if (!girilen.length) return setHata('En az bir dersin notunu seçin.');
    setGonderiliyor(true);
    try {
      await api('/not-girisleri', { method: 'POST', govde: { donemId, notlar: girilen } });
      setNotlar({});
      setMesaj(`${girilen.length} dersin notu onaya gönderildi.`);
      await yenile();
    } catch (e) {
      setHata(e.message);
    } finally {
      setGonderiliyor(false);
    }
  }

  return (
    <Dialog open={acik} onClose={kapat} fullWidth maxWidth="md">
      <DialogTitle>Dönem Sonu Not Girişi</DialogTitle>
      <DialogContent>
        <Stack spacing={2} sx={{ mt: 1 }}>
          {hata && <Alert severity="error">{hata}</Alert>}
          {mesaj && <Alert severity="success">{mesaj}</Alert>}
          {adayDonemler.length === 0 ? (
            <Alert severity="info">
              Notu girilecek ders yok. Not girebilmek için önce dersi "Bu dönem alıyorum" ile girmeniz ve koordinatörün onaylaması gerekir.
            </Alert>
          ) : (
            <>
              <TextField select label="Dönem" value={donemId} onChange={(e) => { setDonemId(e.target.value); setNotlar({}); }}>
                {adayDonemler.map((d) => <MenuItem key={d.id} value={d.id}>{donemAdi(d)}</MenuItem>)}
              </TextField>

              <Typography variant="subtitle1">1. ÇAP/YDP transkripti</Typography>
              {transkript ? (
                <Alert severity="success">
                  Bu dönemin transkripti yüklendi: {transkript.orijinalAd} ({ONAY_DURUMU[transkript.onayDurumu].etiket})
                </Alert>
              ) : (
                <>
                  <Alert severity="warning">Bu dönemin ÇAP/YDP transkripti yüklenmeden notlar onaya gönderilemez.</Alert>
                  <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2} sx={{ alignItems: 'center' }}>
                    <Button variant="outlined" component="label">
                      Transkript Seç
                      <input hidden type="file" accept=".pdf,.png,.jpg,.jpeg" onChange={(e) => setDosya(e.target.files[0] ?? null)} />
                    </Button>
                    {dosya && <Typography variant="body2">{dosya.name}</Typography>}
                    <Button variant="contained" onClick={transkriptYukle} disabled={gonderiliyor}>Transkripti Yükle</Button>
                  </Stack>
                </>
              )}

              <Typography variant="subtitle1">2. Notlar</Typography>
              <Table size="small">
                <TableHead>
                  <TableRow>
                    <TableCell>Ders</TableCell>
                    <TableCell>AKTS</TableCell>
                    <TableCell width={160}>Harf notu</TableCell>
                  </TableRow>
                </TableHead>
                <TableBody>
                  {dersler.map((d) => (
                    <TableRow key={d.id}>
                      <TableCell>{d.ders.kod} {d.ders.ad}</TableCell>
                      <TableCell>{d.ders.akts}</TableCell>
                      <TableCell>
                        <TextField
                          select size="small" fullWidth disabled={!transkript} value={notlar[d.id] ?? ''}
                          onChange={(e) => setNotlar((n) => ({ ...n, [d.id]: e.target.value }))}
                          label="Not"
                        >
                          <MenuItem value="">—</MenuItem>
                          {secenekler.harfNotlari.map((h) => <MenuItem key={h} value={h}>{h}</MenuItem>)}
                        </TextField>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </>
          )}
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button onClick={kapat}>Kapat</Button>
        <Button variant="contained" onClick={gonder} disabled={!transkript || gonderiliyor}>Notları Onaya Gönder</Button>
      </DialogActions>
    </Dialog>
  );
}
