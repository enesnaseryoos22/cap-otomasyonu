import {
  Box, Chip, Paper, Table, TableBody, TableCell, TableContainer, TableHead, TableRow, Typography,
} from '@mui/material';
import { DERS_DURUMU, ONAY_DURUMU } from '../etiketler.js';

const DURUM_RENGI = { GECTI: 'success', MUAF: 'success', ALINDI: 'info', KALDI: 'error', PLANLANDI: 'default' };

// Öğrencinin protokolü: her satır belirli bir ders ya da seçmeli yuvasıdır. Satırı karşılayan ders ve
// durumu görünür; dipnot numarası, alttaki özel şartlara (muafiyet) karşılık gelir.
export default function ProtokolTablosu({ protokol, protokolAdi }) {
  if (!protokol) return null;
  const bos = protokol.satirlar.filter((s) => !s.karsilayan).length;

  return (
    <TableContainer component={Paper} sx={{ mt: 3 }}>
      <Box sx={{ p: 2 }}>
        <Typography variant="h6">Protokol</Typography>
        <Typography variant="body2" color="text.secondary">
          {protokolAdi} · {protokol.satirlar.length} satır · {bos} satır henüz bir dersle karşılanmadı
        </Typography>
      </Box>
      <Table size="small">
        <TableHead>
          <TableRow>
            <TableCell>Sıra</TableCell>
            <TableCell>Protokoldeki ders / seçmeli yuvası</TableCell>
            <TableCell>Yarıyıl</TableCell>
            <TableCell>AKTS</TableCell>
            <TableCell>Karşılayan ders</TableCell>
            <TableCell>Durum</TableCell>
          </TableRow>
        </TableHead>
        <TableBody>
          {protokol.satirlar.map((s) => (
            <TableRow key={s.id}>
              <TableCell>{s.sira}</TableCell>
              <TableCell>
                {s.ders ? `${s.ders.kod} ${s.ders.ad}` : <i>{s.yuvaAdi}</i>}
                {s.ozelSartNo && <sup title="Özel şart (aşağıda)"> ({s.ozelSartNo})</sup>}
              </TableCell>
              <TableCell>{s.yariyil}</TableCell>
              <TableCell>{s.akts}</TableCell>
              <TableCell>{s.karsilayan ? `${s.karsilayan.kod} ${s.karsilayan.ad}` : '—'}</TableCell>
              <TableCell>
                {s.karsilayan && (s.karsilayan.onayDurumu === 'ONAY_BEKLIYOR'
                  ? <Chip size="small" label={ONAY_DURUMU.ONAY_BEKLIYOR.etiket} color="warning" variant="outlined" />
                  : <Chip size="small" label={DERS_DURUMU[s.karsilayan.durum]} color={DURUM_RENGI[s.karsilayan.durum]} />)}
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
      {protokol.ozelSartlar.length > 0 && (
        <Box sx={{ p: 2 }}>
          <Typography variant="subtitle2" gutterBottom>Özel şartlar (dipnotlar)</Typography>
          {protokol.ozelSartlar.map((o) => (
            <Typography key={o.no} variant="body2" color="text.secondary">
              ({o.no}) Anadalda {o.anadalDersKodu} {o.anadalDersAdi} dersini alan öğrenci, {o.bmDers.kod} {o.bmDers.ad} dersinden
              muaf sayılır (Özel Şartlı Derslerin Muafiyeti Formu ile).
            </Typography>
          ))}
        </Box>
      )}
    </TableContainer>
  );
}
