import { useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router';
import {
  Alert, Box, Button, Chip, Dialog, DialogActions, DialogContent, DialogTitle, Link, List, ListItemButton,
  ListItemText, Paper, Stack, TextField, Typography,
} from '@mui/material';
import { useIslemDialog } from './IslemDialog.jsx';
import { api, formVerisi } from '../api.js';
import { boyutYaz } from '../etiketler.js';

const zaman = (t) => new Date(t).toLocaleString('tr-TR', { dateStyle: 'short', timeStyle: 'short' });

// Öğrenci–koordinatör yazışmaları. Mesajlar kalıcıdır (silinmez, değiştirilmez); dosya eklenebilir.
// ogrenciId verilirse yalnız o öğrencinin yazışmaları (öğrenci kartı), verilmezse tümü (koordinatör paneli).
// Öğrenci her zaman yalnız kendi yazışmalarını görür. Bölüm başkanı okur, yazamaz.
// Adreste ?yazisma=<id> varsa (bildirimden gelinmiş) o yazışma açılır.
export default function Mesajlar({ rol, ogrenciId, ogrenciGoster = false }) {
  const [yazismalar, setYazismalar] = useState(null);
  const [acikId, setAcikId] = useState(null);
  const [hata, setHata] = useState('');
  const [islemAc, islemPenceresi] = useIslemDialog();
  const [adres, setAdres] = useSearchParams();
  const yazabilir = rol !== 'BOLUM_BASKANI';

  const yukle = () => api(`/yazismalar${ogrenciId ? `?ogrenciId=${ogrenciId}` : ''}`)
    .then((v) => setYazismalar(v.yazismalar)).catch((e) => setHata(e.message));
  useEffect(() => { yukle(); }, [ogrenciId]);

  // Bildirimden gelinmişse yazışmayı aç
  useEffect(() => {
    const id = adres.get('yazisma');
    if (id) {
      setAcikId(id);
      adres.delete('yazisma');
      setAdres(adres, { replace: true });
    }
  }, [adres]);

  // Yeni yazışma: öğrenci kendi adına, koordinatör kartını açtığı öğrenciye yazar
  const yeniMesaj = () => islemAc({
    baslik: 'Yeni Mesaj',
    aciklama: rol === 'OGRENCI' ? 'Mesajınız koordinatörlere iletilir.' : 'Mesaj öğrenciye iletilir; öğrenci sisteme girdiğinde bildirim görür.',
    alanlar: [
      { ad: 'konu', etiket: 'Konu', tur: 'satir' },
      { ad: 'metin', etiket: 'Mesaj', tur: 'metin' },
      { ad: 'dosya', etiket: 'Dosya Ekle', tur: 'dosya', zorunlu: false, yardim: 'İsteğe bağlı (PDF, JPG, PNG)' },
    ],
    dugme: 'Gönder',
    gonder: async (d) => {
      const yanit = await api('/yazismalar', { method: 'POST', govde: formVerisi({ ...d, ogrenciId }) });
      await yukle();
      setAcikId(yanit.yazisma.id);
    },
  });

  return (
    <Paper sx={{ mt: 3 }}>
      <Box sx={{ display: 'flex', alignItems: 'center', p: 2, pb: 1 }}>
        <Typography variant="h6" sx={{ flexGrow: 1 }}>Mesajlar</Typography>
        {yazabilir && (rol === 'OGRENCI' || ogrenciId) && <Button variant="contained" onClick={yeniMesaj}>Yeni Mesaj</Button>}
        {rol === 'KOORDINATOR' && !ogrenciId && <Typography variant="caption" color="text.secondary">Yeni mesaj için öğrencinin kartını açın.</Typography>}
      </Box>
      {hata && <Alert severity="error" sx={{ mx: 2, mb: 2 }}>{hata}</Alert>}
      {yazismalar?.length === 0 && <Alert severity="info" sx={{ m: 2, mt: 0 }}>Henüz mesaj yok.</Alert>}
      {yazismalar?.length > 0 && (
        <List dense sx={{ maxHeight: 360, overflowY: 'auto' }}>
          {yazismalar.map((y) => (
            <ListItemButton key={y.id} onClick={() => setAcikId(y.id)}>
              <ListItemText
                primary={(
                  <Stack direction="row" spacing={1} sx={{ alignItems: 'center' }}>
                    <Typography component="span" sx={{ fontWeight: y.okunmamis ? 700 : 400 }}>
                      {ogrenciGoster && `${y.ogrenci.adSoyad} (${y.ogrenci.ogrenciNo}) · `}{y.konu}
                    </Typography>
                    {y.okunmamis > 0 && <Chip size="small" color="primary" label={`${y.okunmamis} yeni`} />}
                  </Stack>
                )}
                secondary={y.sonMesaj && `${zaman(y.sonMesaj.olusturma)} · ${y.sonMesaj.gonderen.rol === 'OGRENCI' ? 'Öğrenci' : 'Koordinatör'}: ${y.sonMesaj.metin.slice(0, 90)}`}
                slotProps={{ primary: { component: 'div' } }}
              />
            </ListItemButton>
          ))}
        </List>
      )}
      {acikId && <YazismaPenceresi id={acikId} yazabilir={yazabilir} kapat={() => { setAcikId(null); yukle(); }} />}
      {islemPenceresi}
    </Paper>
  );
}

// Bir yazışmanın mesajları ve yanıt kutusu
function YazismaPenceresi({ id, yazabilir, kapat }) {
  const [veri, setVeri] = useState(null);
  const [metin, setMetin] = useState('');
  const [dosya, setDosya] = useState(null);
  const [hata, setHata] = useState('');
  const [gonderiliyor, setGonderiliyor] = useState(false);
  const son = useRef(null);

  const yukle = () => api(`/yazismalar/${id}`).then(setVeri).catch((e) => setHata(e.message));
  useEffect(() => { yukle(); }, [id]);
  useEffect(() => { son.current?.scrollIntoView(); }, [veri]);

  async function gonder(e) {
    e.preventDefault();
    setHata('');
    if (!metin.trim()) return setHata('Mesaj yazın.');
    setGonderiliyor(true);
    try {
      await api(`/yazismalar/${id}/mesajlar`, { method: 'POST', govde: formVerisi({ metin, dosya }) });
      setMetin('');
      setDosya(null);
      await yukle();
    } catch (err) {
      setHata(err.message);
    } finally {
      setGonderiliyor(false);
    }
  }

  return (
    <Dialog open onClose={kapat} fullWidth maxWidth="md">
      <DialogTitle>
        {veri ? veri.yazisma.konu : 'Mesajlar'}
        {veri && <Typography variant="body2" color="text.secondary">{veri.yazisma.ogrenci.adSoyad} ({veri.yazisma.ogrenci.ogrenciNo})</Typography>}
      </DialogTitle>
      <DialogContent dividers sx={{ bgcolor: 'grey.50' }}>
        {veri?.mesajlar.map((m) => {
          const ogrenciden = m.gonderen.rol === 'OGRENCI';
          return (
            <Box key={m.id} sx={{ display: 'flex', justifyContent: ogrenciden ? 'flex-start' : 'flex-end', mb: 1.5 }}>
              <Paper variant="outlined" sx={{ p: 1.5, maxWidth: '80%', bgcolor: ogrenciden ? 'background.paper' : '#e8eef7' }}>
                <Typography variant="caption" color="text.secondary">
                  {ogrenciden ? 'Öğrenci' : `Koordinatör (${m.gonderen.eposta})`} · {zaman(m.olusturma)}
                  {!ogrenciden || m.okunmaZamani ? '' : ' · okunmadı'}
                </Typography>
                <Typography sx={{ whiteSpace: 'pre-wrap' }}>{m.metin}</Typography>
                {m.ekBelge && (
                  <Typography variant="body2" sx={{ mt: 0.5 }}>
                    Ek: <Link href={`/api/belgeler/${m.ekBelge.id}/dosya`}>{m.ekBelge.orijinalAd}</Link> ({boyutYaz(m.ekBelge.boyut)})
                  </Typography>
                )}
              </Paper>
            </Box>
          );
        })}
        <div ref={son} />
      </DialogContent>
      {yazabilir && (
        <Box component="form" onSubmit={gonder} sx={{ p: 2, pb: 0 }}>
          {hata && <Alert severity="error" sx={{ mb: 1 }}>{hata}</Alert>}
          <TextField label="Yanıt" multiline minRows={2} fullWidth value={metin} onChange={(e) => setMetin(e.target.value)} />
          <Stack direction="row" spacing={1} sx={{ mt: 1, alignItems: 'center' }}>
            <Button size="small" variant="outlined" component="label">
              Dosya Ekle
              <input hidden type="file" onChange={(e) => setDosya(e.target.files[0] ?? null)} />
            </Button>
            <Typography variant="body2" color="text.secondary" sx={{ flexGrow: 1 }}>{dosya?.name}</Typography>
            <Button type="submit" variant="contained" disabled={gonderiliyor}>Gönder</Button>
          </Stack>
        </Box>
      )}
      {!yazabilir && hata && <Alert severity="error" sx={{ m: 2 }}>{hata}</Alert>}
      <DialogActions>
        <Typography variant="caption" color="text.secondary" sx={{ flexGrow: 1, pl: 1 }}>Mesajlar silinmez ve değiştirilemez.</Typography>
        <Button onClick={kapat}>Kapat</Button>
      </DialogActions>
    </Dialog>
  );
}
