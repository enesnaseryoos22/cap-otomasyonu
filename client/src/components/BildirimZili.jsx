import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router';
import { Badge, Box, Button, IconButton, ListItemText, Menu, MenuItem, SvgIcon, Typography } from '@mui/material';
import { api } from '../api.js';

// Uygulama içi bildirimler (yeni mesaj, belge talebi). Bir dakikada bir yenilenir.
// Bildirime tıklanınca okundu olur ve ilgili sayfa açılır.
export default function BildirimZili({ rol }) {
  const [veri, setVeri] = useState({ bildirimler: [], okunmamis: 0 });
  const [capa, setCapa] = useState(null);
  const navigate = useNavigate();
  const panel = rol === 'OGRENCI' ? '/ogrenci' : '/koordinator';

  const yukle = () => api('/bildirimler').then(setVeri).catch(() => {}); // zil yüklenemezse sayfa yine çalışır
  useEffect(() => {
    yukle();
    const zamanlayici = setInterval(yukle, 60_000);
    return () => clearInterval(zamanlayici);
  }, []);

  // Okundu işareti yazılamazsa bildirim okunmamış görünmeye devam eder; kullanıcıya ayrıca hata gösterilmez
  async function ac(b) {
    setCapa(null);
    if (!b.okunma) await api('/bildirimler/okundu', { method: 'POST', govde: { id: b.id } }).catch(() => {});
    yukle();
    if (b.varlik === 'Yazisma') navigate(`${panel}?yazisma=${b.varlikId}`);
    else if (b.varlik === 'Ogrenci') navigate(`/ogrenci-karti/${b.varlikId}`);
    else navigate(panel);
  }

  async function hepsiOkundu() {
    await api('/bildirimler/okundu', { method: 'POST' }).catch(() => {});
    yukle();
  }

  return (
    <>
      <IconButton color="inherit" aria-label="Bildirimler" onClick={(e) => { setCapa(e.currentTarget); yukle(); }} sx={{ mr: 1 }}>
        <Badge badgeContent={veri.okunmamis} color="error">
          <SvgIcon><path d="M12 22c1.1 0 2-.9 2-2h-4a2 2 0 0 0 2 2zm6-6v-5c0-3.07-1.64-5.64-4.5-6.32V4a1.5 1.5 0 0 0-3 0v.68C7.63 5.36 6 7.92 6 11v5l-2 2v1h16v-1l-2-2z" /></SvgIcon>
        </Badge>
      </IconButton>
      <Menu anchorEl={capa} open={Boolean(capa)} onClose={() => setCapa(null)} slotProps={{ paper: { sx: { width: 360, maxHeight: 480 } } }}>
        <Box sx={{ display: 'flex', alignItems: 'center', px: 2, py: 1 }}>
          <Typography variant="subtitle1" sx={{ flexGrow: 1 }}>Bildirimler</Typography>
          {veri.okunmamis > 0 && <Button size="small" onClick={hepsiOkundu}>Tümü okundu</Button>}
        </Box>
        {veri.bildirimler.length === 0 && <MenuItem disabled>Bildirim yok.</MenuItem>}
        {veri.bildirimler.map((b) => (
          <MenuItem key={b.id} onClick={() => ac(b)} sx={{ whiteSpace: 'normal', bgcolor: b.okunma ? undefined : 'action.hover' }}>
            <ListItemText
              primary={b.baslik}
              secondary={`${b.metin} · ${new Date(b.olusturma).toLocaleString('tr-TR', { dateStyle: 'short', timeStyle: 'short' })}`}
              slotProps={{ primary: { sx: { fontWeight: b.okunma ? 400 : 700 } } }}
            />
          </MenuItem>
        ))}
      </Menu>
    </>
  );
}
