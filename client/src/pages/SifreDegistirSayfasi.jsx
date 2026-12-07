import { useEffect, useState } from 'react';
import { Navigate, useNavigate } from 'react-router';
import { Alert, Box, Button, Paper, TextField, Typography } from '@mui/material';
import { useOturum, ROL_SAYFASI } from '../auth/Oturum.jsx';
import { api } from '../api.js';

// Şifre değiştirme. Geçici şifreyle giren kullanıcı buraya yönlendirilir ve değiştirmeden devam edemez;
// diğer kullanıcılar üst çubuktaki "Şifre" düğmesiyle gelir. Kurallar sunucudan okunur ve sunucuda denetlenir.
export default function SifreDegistirSayfasi() {
  const { kullanici, yukleniyor, oturumuGuncelle, cikisYap } = useOturum();
  const navigate = useNavigate();
  const [mevcutSifre, setMevcutSifre] = useState('');
  const [yeniSifre, setYeniSifre] = useState('');
  const [tekrar, setTekrar] = useState('');
  const [kurallar, setKurallar] = useState([]);
  const [hata, setHata] = useState('');
  const [gonderiliyor, setGonderiliyor] = useState(false);

  useEffect(() => {
    api('/kimlik/sifre-kurallari').then((v) => setKurallar(v.kurallar)).catch((e) => setHata(e.message));
  }, []);

  if (yukleniyor) return null;
  if (!kullanici) return <Navigate to="/giris" replace />;
  const zorunlu = kullanici.sifreDegistirmeli;

  async function gonder(e) {
    e.preventDefault();
    setHata('');
    if (yeniSifre !== tekrar) return setHata('Yeni şifre ile tekrarı aynı değil.');
    setGonderiliyor(true);
    try {
      const v = await api('/kimlik/sifre', { method: 'POST', govde: { mevcutSifre, yeniSifre } });
      oturumuGuncelle(v.kullanici);
      navigate(ROL_SAYFASI[v.kullanici.rol], { replace: true, state: { mesaj: 'Şifreniz değiştirildi.' } });
    } catch (err) {
      setHata(err.message);
    } finally {
      setGonderiliyor(false);
    }
  }

  async function cikis() {
    await cikisYap();
    navigate('/giris', { replace: true });
  }

  return (
    <Box sx={{ minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center', bgcolor: 'primary.main', p: 2 }}>
      <Paper component="form" onSubmit={gonder} sx={{ p: { xs: 3, sm: 4 }, width: '100%', maxWidth: 420, borderTop: 4, borderTopColor: 'secondary.main' }}>
        <Typography variant="h5" gutterBottom>Şifre Değiştir</Typography>
        <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>{kullanici.eposta}</Typography>
        {zorunlu && (
          <Alert severity="warning" sx={{ mb: 2 }}>
            Hesabınız geçici şifreyle açıldı. Devam etmek için kendi şifrenizi belirleyin.
          </Alert>
        )}
        {hata && <Alert severity="error" sx={{ mb: 2 }}>{hata}</Alert>}
        <TextField
          label={zorunlu ? 'Geçici şifre' : 'Mevcut şifre'} type="password" fullWidth required autoFocus sx={{ mb: 2 }}
          autoComplete="current-password" value={mevcutSifre} onChange={(e) => setMevcutSifre(e.target.value)}
        />
        <TextField
          label="Yeni şifre" type="password" fullWidth required sx={{ mb: 2 }}
          autoComplete="new-password" value={yeniSifre} onChange={(e) => setYeniSifre(e.target.value)}
        />
        <TextField
          label="Yeni şifre (tekrar)" type="password" fullWidth required sx={{ mb: 2 }}
          autoComplete="new-password" value={tekrar} onChange={(e) => setTekrar(e.target.value)}
        />
        <Typography variant="body2" component="div" color="text.secondary" sx={{ mb: 3 }}>
          <ul style={{ margin: 0, paddingLeft: 20 }}>
            {kurallar.map((k) => <li key={k}>{k}</li>)}
          </ul>
        </Typography>
        <Button type="submit" variant="contained" fullWidth disabled={gonderiliyor}>Şifreyi Değiştir</Button>
        <Button fullWidth sx={{ mt: 1 }} onClick={zorunlu ? cikis : () => navigate(-1)}>{zorunlu ? 'Çıkış' : 'Vazgeç'}</Button>
      </Paper>
    </Box>
  );
}
