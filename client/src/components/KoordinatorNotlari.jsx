import { useEffect, useState } from 'react';
import { Alert, Box, Button, List, ListItem, ListItemText, Paper, Typography } from '@mui/material';
import { api } from '../api.js';

// Koordinatörün öğrenci hakkındaki özel notları. Yalnız koordinatörler görür;
// öğrenci ve bölüm başkanı göremez (sunucu da vermez). Not silinmez, gerekçeyle iptal edilir.
export default function KoordinatorNotlari({ ogrenciId, islemAc }) {
  const [notlar, setNotlar] = useState([]);
  const [hata, setHata] = useState('');

  const yukle = () => api(`/ogrenciler/${ogrenciId}/notlar`).then((v) => setNotlar(v.notlar)).catch((e) => setHata(e.message));
  useEffect(() => { yukle(); }, [ogrenciId]);

  const notEkle = () => islemAc({
    baslik: 'Özel Not Ekle',
    aciklama: 'Not yalnız koordinatörlere görünür.',
    alanlar: [{ ad: 'metin', etiket: 'Not', tur: 'metin' }],
    gonder: async (d) => { await api(`/ogrenciler/${ogrenciId}/notlar`, { method: 'POST', govde: d }); yukle(); },
  });

  const iptal = (n) => islemAc({
    baslik: 'Notu İptal Et',
    aciklama: 'Not silinmez; iptal edildi olarak gerekçesiyle kalır.',
    alanlar: [{ ad: 'gerekce', etiket: 'Gerekçe', tur: 'metin' }],
    dugme: 'İptal Et', renk: 'error',
    gonder: async (d) => { await api(`/koordinator-notlari/${n.id}/iptal`, { method: 'POST', govde: d }); yukle(); },
  });

  return (
    <Paper sx={{ mt: 3, borderLeft: 4, borderColor: 'warning.main' }}>
      <Box sx={{ display: 'flex', alignItems: 'center', p: 2, pb: 0 }}>
        <Box sx={{ flexGrow: 1 }}>
          <Typography variant="h6">Özel Notlar</Typography>
          <Typography variant="caption" color="text.secondary">Yalnız koordinatörler görür.</Typography>
        </Box>
        <Button variant="outlined" onClick={notEkle}>Not Ekle</Button>
      </Box>
      {hata && <Alert severity="error" sx={{ m: 2 }}>{hata}</Alert>}
      {notlar.length === 0 ? (
        <Typography variant="body2" color="text.secondary" sx={{ p: 2 }}>Not yok.</Typography>
      ) : (
        <List dense>
          {notlar.map((n) => (
            <ListItem
              key={n.id}
              sx={n.iptal ? { opacity: 0.6 } : undefined}
              secondaryAction={!n.iptal && <Button size="small" onClick={() => iptal(n)}>İptal</Button>}
            >
              <ListItemText
                primary={<Typography sx={{ whiteSpace: 'pre-wrap', textDecoration: n.iptal ? 'line-through' : 'none' }}>{n.metin}</Typography>}
                secondary={`${n.yazan.eposta} · ${new Date(n.olusturma).toLocaleString('tr-TR')}${n.iptal ? ` · İptal: ${n.iptalGerekcesi}` : ''}`}
                slotProps={{ primary: { component: 'div' } }}
              />
            </ListItem>
          ))}
        </List>
      )}
    </Paper>
  );
}
