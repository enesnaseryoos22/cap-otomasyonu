import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router';
import { CssBaseline, ThemeProvider, createTheme } from '@mui/material';
import { BilinmeyenSayfa, OturumSaglayici, RolKorumasi } from './auth/Oturum.jsx';
import SifreDegistirSayfasi from './pages/SifreDegistirSayfasi.jsx';
import GirisSayfasi from './pages/GirisSayfasi.jsx';
import YonetimPaneli from './pages/YonetimPaneli.jsx';
import OgrenciPaneli from './pages/OgrenciPaneli.jsx';
import KartSayfasi from './pages/KartSayfasi.jsx';
import KatalogSayfasi from './pages/KatalogSayfasi.jsx';
import KuralAyarlariSayfasi from './pages/KuralAyarlariSayfasi.jsx';
import FormSayfasi from './pages/FormSayfasi.jsx';
import AktarimSayfasi from './pages/AktarimSayfasi.jsx';

// Kurumsal renkler: lacivert (ana renk) ve sarı (vurgu)
const tema = createTheme({
  palette: {
    primary: { main: '#1a3d6d' },
    secondary: { main: '#f2b705', contrastText: '#1a3d6d' },
    background: { default: '#f3f5f9' },
  },
  shape: { borderRadius: 8 },
  typography: {
    h5: { fontWeight: 600, color: '#1a3d6d' },
    h6: { fontWeight: 600 },
    button: { textTransform: 'none', fontWeight: 600 },
  },
  components: {
    MuiPaper: { defaultProps: { elevation: 0 }, styleOverrides: { root: { border: '1px solid #e1e6ef' } } },
    MuiAppBar: { styleOverrides: { root: { border: 0, borderBottom: '3px solid #f2b705' } } },
    MuiTableCell: { styleOverrides: { head: { fontWeight: 600, backgroundColor: '#f7f9fc' } } },
  },
});

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <ThemeProvider theme={tema}>
      <CssBaseline />
      <BrowserRouter>
        <OturumSaglayici>
          <Routes>
            <Route path="/giris" element={<GirisSayfasi />} />
            <Route path="/koordinator" element={
              <RolKorumasi rol="KOORDINATOR"><YonetimPaneli baslik="Koordinatör Paneli" /></RolKorumasi>
            } />
            <Route path="/ogrenci" element={
              <RolKorumasi rol="OGRENCI"><OgrenciPaneli /></RolKorumasi>
            } />
            <Route path="/bolum-baskani" element={
              <RolKorumasi rol="BOLUM_BASKANI"><YonetimPaneli baslik="Bölüm Başkanı Paneli" saltOkunur /></RolKorumasi>
            } />
            <Route path="/ogrenci-karti/:id" element={
              <RolKorumasi rol={['KOORDINATOR', 'BOLUM_BASKANI']}><KartSayfasi /></RolKorumasi>
            } />
            <Route path="/katalog" element={
              <RolKorumasi rol={['KOORDINATOR', 'BOLUM_BASKANI']}><KatalogSayfasi /></RolKorumasi>
            } />
            <Route path="/kurallar" element={
              <RolKorumasi rol={['KOORDINATOR', 'BOLUM_BASKANI']}><KuralAyarlariSayfasi /></RolKorumasi>
            } />
            <Route path="/aktarim" element={
              <RolKorumasi rol="KOORDINATOR"><AktarimSayfasi /></RolKorumasi>
            } />
            <Route path="/formlar/:form" element={
              <RolKorumasi rol={['KOORDINATOR', 'BOLUM_BASKANI', 'OGRENCI']}><FormSayfasi /></RolKorumasi>
            } />
            <Route path="/sifre-degistir" element={<SifreDegistirSayfasi />} />
            <Route path="/" element={<Navigate to="/giris" replace />} />
            <Route path="*" element={<BilinmeyenSayfa />} />
          </Routes>
        </OturumSaglayici>
      </BrowserRouter>
    </ThemeProvider>
  </StrictMode>,
);
