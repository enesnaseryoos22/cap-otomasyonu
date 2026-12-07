import { Box, Paper, Typography } from '@mui/material';

// Tek bir sayı kutusu (ör. "Toplam öğrenci: 12")
export default function OzetKarti({ etiket, deger }) {
  return (
    <Paper sx={{ p: 2, borderLeft: 4, borderLeftColor: 'secondary.main' }}>
      <Typography variant="body2" color="text.secondary">{etiket}</Typography>
      <Typography variant="h4" color="primary" sx={{ fontWeight: 600 }}>{deger}</Typography>
    </Paper>
  );
}

// Sayı kutularını yan yana dizer: telefonda iki sütun, geniş ekranda tek satır
export function OzetIzgarasi({ children }) {
  return (
    <Box sx={{ display: 'grid', gap: 2, mb: 3, gridTemplateColumns: { xs: '1fr 1fr', md: `repeat(${children.length}, 1fr)` } }}>
      {children}
    </Box>
  );
}
