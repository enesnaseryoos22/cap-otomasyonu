import { useState } from 'react';
import {
  Alert, AppBar, Box, Button, Container, Divider, Drawer, IconButton, List, ListItemButton, ListItemText,
  SvgIcon, Toolbar, Typography,
} from '@mui/material';
import { Link as RouterLink, useLocation, useNavigate } from 'react-router';
import { useOturum } from '../auth/Oturum.jsx';
import { ROL } from '../etiketler.js';
import BildirimZili from './BildirimZili.jsx';

// Role göre menü: [adres, ad]
const MENU = {
  KOORDINATOR: [['/koordinator', 'Panel'], ['/katalog', 'Ders Kataloğu'], ['/kurallar', 'Yönerge Kuralları'], ['/aktarim', 'Veri Aktarımı']],
  BOLUM_BASKANI: [['/bolum-baskani', 'Panel'], ['/katalog', 'Ders Kataloğu'], ['/kurallar', 'Yönerge Kuralları']],
  OGRENCI: [['/ogrenci', 'Panelim']],
};

// Giriş sonrası tüm sayfaların ortak çerçevesi: üst çubuk, menü ve içerik alanı.
// Geniş ekranda menü üst çubuğun altında, telefonda soldan açılan çekmecededir.
export default function AnaDuzen({ baslik, children }) {
  const { kullanici, cikisYap } = useOturum();
  const navigate = useNavigate();
  const konum = useLocation();
  const [mesaj, setMesaj] = useState(konum.state?.mesaj ?? ''); // ör. "Şifreniz değiştirildi."
  const [cekmece, setCekmece] = useState(false);
  const menu = MENU[kullanici.rol] ?? [];
  const kisi = `${kullanici.ogrenci?.adSoyad ?? kullanici.eposta} · ${ROL[kullanici.rol]}`;
  const aktif = (adres) => konum.pathname.startsWith(adres);

  async function cikis() {
    await cikisYap();
    navigate('/giris', { replace: true });
  }

  return (
    <Box sx={{ minHeight: '100vh', bgcolor: 'background.default' }}>
      <AppBar position="static">
        <Toolbar>
          <IconButton color="inherit" edge="start" aria-label="Menü" onClick={() => setCekmece(true)} sx={{ mr: 1, display: { sm: 'none' } }}>
            <SvgIcon><path d="M3 18h18v-2H3v2zm0-5h18v-2H3v2zm0-7v2h18V6H3z" /></SvgIcon>
          </IconButton>
          <Box component="img" src="/favicon.svg" alt="" sx={{ width: 32, height: 32, mr: 1.5 }} />
          <Typography variant="h6" noWrap sx={{ flexGrow: 1 }}>
            <Box component="span" sx={{ display: { xs: 'none', sm: 'inline' } }}>ÇAP ve Yandal Takip Sistemi</Box>
            <Box component="span" sx={{ display: { sm: 'none' } }}>ÇAP Takip</Box>
          </Typography>
          <Typography variant="body2" noWrap sx={{ mr: 2, display: { xs: 'none', md: 'block' } }}>{kisi}</Typography>
          {kullanici.rol !== 'BOLUM_BASKANI' && <BildirimZili rol={kullanici.rol} />}
          <Box sx={{ display: { xs: 'none', sm: 'block' } }}>
            <Button color="inherit" onClick={() => navigate('/sifre-degistir')}>Şifre</Button>
            <Button color="inherit" onClick={cikis}>Çıkış</Button>
          </Box>
        </Toolbar>
        {menu.length > 1 && (
          <Toolbar variant="dense" sx={{ display: { xs: 'none', sm: 'flex' }, gap: 1, bgcolor: 'rgba(0,0,0,0.15)' }}>
            {menu.map(([adres, ad]) => (
              <Button
                key={adres} component={RouterLink} to={adres} color="inherit"
                sx={{ borderRadius: 0, borderBottom: 3, borderColor: aktif(adres) ? 'secondary.main' : 'transparent', opacity: aktif(adres) ? 1 : 0.8 }}
              >
                {ad}
              </Button>
            ))}
          </Toolbar>
        )}
      </AppBar>

      <Drawer open={cekmece} onClose={() => setCekmece(false)}>
        <Box sx={{ width: 260 }} onClick={() => setCekmece(false)}>
          <Box sx={{ p: 2, bgcolor: 'primary.main', color: 'primary.contrastText', borderBottom: 3, borderColor: 'secondary.main' }}>
            <Typography variant="subtitle1" sx={{ fontWeight: 600 }}>ÇAP ve Yandal Takip</Typography>
            <Typography variant="body2">{kisi}</Typography>
          </Box>
          <List>
            {menu.map(([adres, ad]) => (
              <ListItemButton key={adres} component={RouterLink} to={adres} selected={aktif(adres)}>
                <ListItemText primary={ad} />
              </ListItemButton>
            ))}
          </List>
          <Divider />
          <List>
            <ListItemButton onClick={() => navigate('/sifre-degistir')}><ListItemText primary="Şifre Değiştir" /></ListItemButton>
            <ListItemButton onClick={cikis}><ListItemText primary="Çıkış" /></ListItemButton>
          </List>
        </Box>
      </Drawer>

      <Container sx={{ py: { xs: 2, sm: 4 }, px: { xs: 1.5, sm: 3 } }}>
        {mesaj && <Alert severity="success" sx={{ mb: 2 }} onClose={() => setMesaj('')}>{mesaj}</Alert>}
        <Typography variant="h5" sx={{ mb: { xs: 2, sm: 3 } }}>{baslik}</Typography>
        {children}
      </Container>
    </Box>
  );
}
