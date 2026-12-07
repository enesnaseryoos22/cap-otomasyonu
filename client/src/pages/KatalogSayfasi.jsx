import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router';
import {
  Alert, Box, Button, Chip, FormControlLabel, Paper, Stack, Switch, Table, TableBody, TableCell, TableContainer,
  TableHead, TableRow, TextField, Typography,
} from '@mui/material';
import AnaDuzen from '../components/AnaDuzen.jsx';
import DersTalepleri from '../components/DersTalepleri.jsx';
import { useIslemDialog } from '../components/IslemDialog.jsx';
import { useOturum } from '../auth/Oturum.jsx';
import { api } from '../api.js';
import { DERS_TURU, DERS_TURU_SECENEKLERI } from '../etiketler.js';

const dersAlanlari = (d = {}) => [
  { ad: 'ad', etiket: 'Ders adı', tur: 'satir', baslangic: d.ad ?? '' },
  { ad: 'akts', etiket: 'AKTS', tur: 'satir', baslangic: d.akts ?? '' },
  { ad: 'yariyil', etiket: 'Yarıyıl (1–8)', tur: 'satir', baslangic: d.yariyil ?? '' },
  { ad: 'tur', etiket: 'Ders türü', tur: 'secim', baslangic: d.tur ?? 'ZORUNLU', secenekler: DERS_TURU_SECENEKLERI },
];

// Ders kataloğu: koordinatör ders ekler, günceller, pasife alır (silinmez). Bölüm başkanı yalnız görür.
export default function KatalogSayfasi() {
  const { kullanici } = useOturum();
  const navigate = useNavigate();
  const koordinator = kullanici.rol === 'KOORDINATOR';
  const [dersler, setDersler] = useState([]);
  const [arama, setArama] = useState('');
  const [pasifler, setPasifler] = useState(false);
  const [hata, setHata] = useState('');
  const [islemAc, islemPenceresi] = useIslemDialog();

  const yukle = () => api('/katalog?tumu=1').then((v) => setDersler(v.dersler)).catch((e) => setHata(e.message));
  useEffect(() => { yukle(); }, []);

  const aranan = arama.trim().toLocaleLowerCase('tr-TR');
  const liste = dersler.filter((d) => (pasifler || d.aktif)
    && (d.kod.toLocaleLowerCase('tr-TR').includes(aranan) || d.ad.toLocaleLowerCase('tr-TR').includes(aranan)));

  const ekle = () => islemAc({
    baslik: 'Kataloğa Ders Ekle',
    alanlar: [{ ad: 'kod', etiket: 'Ders kodu', tur: 'satir' }, ...dersAlanlari()],
    gonder: async (d) => { await api('/katalog', { method: 'POST', govde: d }); yukle(); },
  });
  const duzenle = (d) => islemAc({
    baslik: `Dersi düzenle: ${d.kod}`,
    aciklama: 'Ders kodu değiştirilemez. Değişiklik eski ve yeni değeriyle işlem kaydına yazılır; geçilmiş dersler etkilenmez.',
    alanlar: dersAlanlari(d),
    gonder: async (v) => { await api(`/katalog/${d.id}`, { method: 'PUT', govde: v }); yukle(); },
  });
  async function aktiflik(d) {
    setHata('');
    try {
      await api(`/katalog/${d.id}`, { method: 'PUT', govde: { aktif: !d.aktif } });
      yukle();
    } catch (e) {
      setHata(e.message);
    }
  }

  return (
    <AnaDuzen baslik="Ders Kataloğu">
      <Button sx={{ mb: 2 }} onClick={() => navigate(-1)}>← Geri</Button>
      <TableContainer component={Paper}>
        <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2} sx={{ p: 2, alignItems: 'center' }}>
          <Typography variant="h6" sx={{ flexGrow: 1 }}>Dersler ({liste.length})</Typography>
          <TextField size="small" label="Ders kodu veya adı" value={arama} onChange={(e) => setArama(e.target.value)} />
          <FormControlLabel control={<Switch checked={pasifler} onChange={(e) => setPasifler(e.target.checked)} />} label="Pasif dersler" />
          {koordinator && <Button variant="contained" onClick={ekle}>Ders Ekle</Button>}
        </Stack>
        {hata && <Alert severity="error" sx={{ mx: 2, mb: 2 }} onClose={() => setHata('')}>{hata}</Alert>}
        {liste.length === 0 ? (
          <Alert severity="info" sx={{ m: 2 }}>Aramaya uyan ders yok.</Alert>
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
                  <TableCell>Durum</TableCell>
                  {koordinator && <TableCell />}
                </TableRow>
              </TableHead>
              <TableBody>
                {liste.map((d) => (
                  <TableRow key={d.id} sx={d.aktif ? undefined : { opacity: 0.6 }}>
                    <TableCell>{d.kod}</TableCell>
                    <TableCell>{d.ad}</TableCell>
                    <TableCell>{d.yariyil}</TableCell>
                    <TableCell>{d.akts}</TableCell>
                    <TableCell>{DERS_TURU[d.tur]}</TableCell>
                    <TableCell>{d.aktif ? <Chip size="small" label="Aktif" color="success" /> : <Chip size="small" label="Pasif" />}</TableCell>
                    {koordinator && (
                      <TableCell sx={{ whiteSpace: 'nowrap' }}>
                        <Button size="small" onClick={() => duzenle(d)}>Düzenle</Button>
                        <Button size="small" color={d.aktif ? 'warning' : 'success'} onClick={() => aktiflik(d)}>
                          {d.aktif ? 'Pasife al' : 'Aktif et'}
                        </Button>
                      </TableCell>
                    )}
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </Box>
        )}
      </TableContainer>
      <DersTalepleri rol={kullanici.rol} degisti={yukle} />
      {islemPenceresi}
    </AnaDuzen>
  );
}
