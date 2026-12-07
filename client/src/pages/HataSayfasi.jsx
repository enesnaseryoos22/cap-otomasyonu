import { Link as RouterLink } from 'react-router';
import { Box, Button, Paper, Typography } from '@mui/material';
import { useOturum, ROL_SAYFASI } from '../auth/Oturum.jsx';

const METIN = {
  403: { baslik: 'Erişim yok', aciklama: 'Bu sayfayı görüntüleme yetkiniz yok. Yetkiniz olduğunu düşünüyorsanız koordinatörle iletişime geçin.' },
  404: { baslik: 'Sayfa bulunamadı', aciklama: 'Aradığınız sayfa yok veya taşınmış olabilir. Adresi kontrol edin.' },
};

// "Erişim yok" (403) ve "Sayfa bulunamadı" (404) sayfası
export default function HataSayfasi({ kod }) {
  const { kullanici } = useOturum();
  const { baslik, aciklama } = METIN[kod];
  return (
    <Box sx={{ minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center', bgcolor: 'primary.main', p: 2 }}>
      <Paper sx={{ p: 4, maxWidth: 460, textAlign: 'center', borderTop: 4, borderTopColor: 'secondary.main' }}>
        <Typography variant="h2" color="primary" sx={{ fontWeight: 700 }}>{kod}</Typography>
        <Typography variant="h5" gutterBottom>{baslik}</Typography>
        <Typography color="text.secondary" sx={{ mb: 3 }}>{aciklama}</Typography>
        <Button variant="contained" component={RouterLink} to={kullanici ? ROL_SAYFASI[kullanici.rol] : '/giris'}>
          Ana sayfama dön
        </Button>
      </Paper>
    </Box>
  );
}
