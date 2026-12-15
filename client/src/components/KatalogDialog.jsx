import { useEffect, useState } from 'react';
import {
  Alert, Box, Button, Chip, Dialog, DialogActions, DialogContent, DialogTitle, FormControlLabel, Stack, Switch,
  Table, TableBody, TableCell, TableHead, TableRow, TextField,
} from '@mui/material';
import { api } from '../api.js';
import { DERS_TURU } from '../etiketler.js';

// Ders kataloğundan ders seçme penceresi. Katalog dışı ders girilemez.
// sec(ders): seçim işlemi (öğrenci: onaya gönderir; koordinatör: gerekçeyle ekler). Mesaj dönerse gösterilir.
// protokolFiltresi: öğrencide "yalnız protokoldeki dersler" anahtarı. Protokolü olmayan öğrencide
// (Yandal) anahtar gösterilmez ve bütün katalog listelenir.
export default function KatalogDialog({ acik, kapat, sec, plandakiKodlar, baslik = 'Ders Kataloğu', bilgi, protokolFiltresi = false }) {
  const [dersler, setDersler] = useState([]);
  const [arama, setArama] = useState('');
  const [yalnizProtokol, setYalnizProtokol] = useState(protokolFiltresi);
  const [hata, setHata] = useState('');
  const [mesaj, setMesaj] = useState('');

  useEffect(() => {
    if (acik) api('/katalog').then((v) => setDersler(v.dersler)).catch((e) => setHata(e.message));
  }, [acik]);

  const protokolVar = protokolFiltresi && dersler.some((d) => d.protokolde);
  const aranan = arama.trim().toLocaleLowerCase('tr-TR');
  const liste = dersler.filter((d) =>
    (!protokolVar || !yalnizProtokol || d.protokolde)
    && (d.kod.toLocaleLowerCase('tr-TR').includes(aranan) || d.ad.toLocaleLowerCase('tr-TR').includes(aranan)));

  async function secildi(d) {
    setHata('');
    setMesaj('');
    try {
      const sonuc = await sec(d);
      if (sonuc) setMesaj(sonuc);
    } catch (e) {
      setHata(e.message);
    }
  }

  return (
    <Dialog open={acik} onClose={kapat} fullWidth maxWidth="md">
      <DialogTitle>{baslik}</DialogTitle>
      <DialogContent>
        <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2} sx={{ my: 1, alignItems: 'center' }}>
          <TextField label="Ders kodu veya adı" size="small" fullWidth value={arama} onChange={(e) => setArama(e.target.value)} />
          {protokolVar && (
            <FormControlLabel
              control={<Switch checked={yalnizProtokol} onChange={(e) => setYalnizProtokol(e.target.checked)} />}
              label="Yalnız protokoldeki dersler"
              sx={{ whiteSpace: 'nowrap' }}
            />
          )}
        </Stack>
        {hata && <Alert severity="error" sx={{ mb: 1 }}>{hata}</Alert>}
        {mesaj && <Alert severity="success" sx={{ mb: 1 }}>{mesaj}</Alert>}
        {bilgi && <Alert severity="info" sx={{ mb: 1 }}>{bilgi}</Alert>}
        {liste.length === 0 ? (
          <Alert severity="info">Aramaya uyan ders yok.</Alert>
        ) : (
          <Box sx={{ overflowX: 'auto' }}>
            <Table size="small">
              <TableHead>
                <TableRow>
                  <TableCell>Kod</TableCell>
                  <TableCell>Ders</TableCell>
                  <TableCell>Yarıyıl</TableCell>
                  <TableCell>AKTS</TableCell>
                  <TableCell>Tür</TableCell>
                  <TableCell />
                </TableRow>
              </TableHead>
              <TableBody>
                {liste.map((d) => (
                  <TableRow key={d.id}>
                    <TableCell>{d.kod}</TableCell>
                    <TableCell>
                      {d.ad} {d.protokolde && <Chip size="small" label="Protokolde" variant="outlined" sx={{ ml: 1 }} />}
                    </TableCell>
                    <TableCell>{d.yariyil}</TableCell>
                    <TableCell>{d.akts}</TableCell>
                    <TableCell>{DERS_TURU[d.tur]}</TableCell>
                    <TableCell>
                      {plandakiKodlar.has(d.kod)
                        ? <Chip size="small" label="Planda" />
                        : <Button size="small" onClick={() => secildi(d)}>Seç</Button>}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </Box>
        )}
      </DialogContent>
      <DialogActions>
        <Button onClick={kapat}>Kapat</Button>
      </DialogActions>
    </Dialog>
  );
}
