import {
  Alert, Box, Button, Chip, Grid, Paper, Stack, Table, TableBody, TableCell, TableHead, TableRow, Typography,
} from '@mui/material';
import { api } from '../api.js';
import {
  GANO_KAYNAGI, IZIN_TURU, OGRENCI_DURUMU, donemAdi, donemSecenekleri, secenekler, tarihYaz,
} from '../etiketler.js';

const sayi = (n) => n.toLocaleString('tr-TR', { minimumFractionDigits: 2 });

// Kuralların girdileri: anadal GANO (kaynağıyla), izinli dönemler, anadal mezuniyeti ve öğrenci durumu.
// Hepsini yalnız koordinatör girer; kayıtlar silinmez, gerekçeyle iptal edilir.
export default function AkademikDurum({ kart, koordinator, donemler, islemAc, yenile }) {
  const gonder = (yol) => async (d) => {
    await api(yol, { method: 'POST', govde: d });
    yenile();
  };
  const iptal = (yol, baslik) => islemAc({
    baslik, alanlar: [{ ad: 'gerekce', etiket: 'İptal gerekçesi', tur: 'metin' }], dugme: 'İptal Et', renk: 'error',
    aciklama: 'Kayıt silinmez, iptal olarak kalır.', gonder: gonder(yol),
  });
  const donemSecimi = { ad: 'donemId', etiket: 'Dönem', tur: 'secim', secenekler: donemSecenekleri(donemler) };

  const ganoGir = () => islemAc({
    baslik: 'Anadal GANO Gir',
    aciklama: 'Anadal GANO\'su eşik kurallarında kullanılır (ÇAP Md. 9/1-e, YDP Md. 7/5). Kaynağını belirtin.',
    alanlar: [
      donemSecimi,
      { ad: 'deger', etiket: 'GANO (ör. 2,85)', tur: 'satir' },
      { ad: 'kaynak', etiket: 'Kaynak', tur: 'secim', baslangic: 'TRANSKRIPT', secenekler: secenekler(GANO_KAYNAGI) },
      { ad: 'kaynakAciklama', etiket: 'Kaynak açıklaması', tur: 'satir', zorunlu: false, yardim: 'Kaynak "Diğer" ise zorunlu.' },
    ],
    gonder: gonder(`/ogrenciler/${kart.id}/gano`),
  });
  const izinEkle = () => islemAc({
    baslik: 'İzinli Dönem Ekle',
    aciklama: 'İzinli dönemler "ders almama" hesabına girmez; kayıt dondurulan dönemler azami süreye de sayılmaz.',
    alanlar: [
      donemSecimi,
      { ad: 'tur', etiket: 'Tür', tur: 'secim', baslangic: 'MAZERET', secenekler: secenekler(IZIN_TURU) },
      { ad: 'aciklama', etiket: 'Açıklama (ör. yönetim kurulu kararı)', tur: 'metin' },
    ],
    gonder: gonder(`/ogrenciler/${kart.id}/izinler`),
  });
  const mezuniyet = () => islemAc({
    baslik: 'Anadal Mezuniyeti',
    aciklama: 'Anadaldan mezun olduğu dönem. Mezuniyet ve sertifika kuralları ile yandal ek süresi bunu kullanır.',
    alanlar: [
      { ...donemSecimi, etiket: 'Mezuniyet dönemi', baslangic: kart.anadalMezuniyetDonemi?.id ?? 'YOK',
        secenekler: [{ deger: 'YOK', etiket: 'Mezun değil' }, ...donemSecenekleri(donemler)] },
      { ad: 'gerekce', etiket: 'Gerekçe / kaynak', tur: 'metin' },
    ],
    gonder: (d) => gonder(`/ogrenciler/${kart.id}/anadal-mezuniyeti`)({ ...d, donemId: d.donemId === 'YOK' ? null : d.donemId }),
  });
  const durumDegistir = () => islemAc({
    baslik: 'Öğrenci Durumu',
    aciklama: 'Kaydı dondurulan öğrencide ders alma ve süre kontrolleri durur (Ç4). Mezun, sertifika ve kayıt silme durumları yalnız kararla değişir.',
    alanlar: [
      { ad: 'durum', etiket: 'Yeni durum', tur: 'secim', baslangic: kart.durum,
        secenekler: ['AKTIF', 'DONDURULMUS', 'AYRILDI'].map((d) => ({ deger: d, etiket: OGRENCI_DURUMU[d] })) },
      { ad: 'gerekce', etiket: 'Gerekçe', tur: 'metin' },
    ],
    gonder: gonder(`/ogrenciler/${kart.id}/durum`),
  });

  return (
    <Paper sx={{ mt: 3, p: 2 }}>
      <Stack direction={{ xs: 'column', md: 'row' }} spacing={1} sx={{ alignItems: { md: 'center' }, mb: 2 }}>
        <Typography variant="h6" sx={{ flexGrow: 1 }}>Akademik Durum</Typography>
        {koordinator && (
          <>
            <Button size="small" variant="outlined" onClick={ganoGir}>GANO Gir</Button>
            <Button size="small" variant="outlined" onClick={izinEkle}>İzinli Dönem</Button>
            <Button size="small" variant="outlined" onClick={mezuniyet}>Anadal Mezuniyeti</Button>
            <Button size="small" variant="outlined" onClick={durumDegistir}>Durumu Değiştir</Button>
          </>
        )}
      </Stack>
      <Stack direction={{ xs: 'column', sm: 'row' }} spacing={3} sx={{ mb: 2 }}>
        <Typography component="div">Durum: <Chip size="small" label={OGRENCI_DURUMU[kart.durum]} color={kart.durum === 'AKTIF' ? 'success' : 'default'} /></Typography>
        <Typography>Anadal mezuniyeti: <b>{kart.anadalMezuniyetDonemi ? donemAdi(kart.anadalMezuniyetDonemi) : 'Yok'}</b></Typography>
      </Stack>
      <Grid container spacing={3}>
        <Grid size={{ xs: 12, md: 7 }}>
          <Typography variant="subtitle1">Anadal GANO geçmişi</Typography>
          {kart.ganoKayitlari.length === 0 ? (
            <Alert severity="info">Anadal GANO girilmedi.</Alert>
          ) : (
            <Box sx={{ overflowX: 'auto' }}>
              <Table size="small">
                <TableHead>
                  <TableRow>
                    <TableCell>Dönem</TableCell>
                    <TableCell>GANO</TableCell>
                    <TableCell>Kaynak</TableCell>
                    <TableCell>Giriş</TableCell>
                    {koordinator && <TableCell />}
                  </TableRow>
                </TableHead>
                <TableBody>
                  {kart.ganoKayitlari.map((g) => (
                    <TableRow key={g.id} sx={g.iptal ? { opacity: 0.55 } : undefined}>
                      <TableCell>{donemAdi(g.donem)}</TableCell>
                      <TableCell sx={{ fontWeight: 600 }}>{sayi(g.deger)}</TableCell>
                      <TableCell>
                        {GANO_KAYNAGI[g.kaynak]}{g.kaynakAciklama && `: ${g.kaynakAciklama}`}
                        {g.iptal && <Typography variant="caption" component="div">İptal: {g.iptalGerekcesi}</Typography>}
                      </TableCell>
                      <TableCell>{tarihYaz(g.olusturma)}</TableCell>
                      {koordinator && (
                        <TableCell>
                          {!g.iptal && <Button size="small" color="error" onClick={() => iptal(`/gano/${g.id}/iptal`, 'GANO kaydını iptal et')}>İptal</Button>}
                        </TableCell>
                      )}
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </Box>
          )}
        </Grid>
        <Grid size={{ xs: 12, md: 5 }}>
          <Typography variant="subtitle1">İzinli dönemler</Typography>
          {kart.izinliDonemler.length === 0 ? (
            <Alert severity="info">İzinli dönem yok.</Alert>
          ) : (
            <Stack spacing={1}>
              {kart.izinliDonemler.map((i) => (
                <Box key={i.id} sx={{ display: 'flex', alignItems: 'center', gap: 1, opacity: i.iptal ? 0.55 : 1 }}>
                  <Chip size="small" label={IZIN_TURU[i.tur]} />
                  <Typography variant="body2" sx={{ flexGrow: 1 }}>
                    {donemAdi(i.donem)} · {i.aciklama}{i.iptal && ` (iptal: ${i.iptalGerekcesi})`}
                  </Typography>
                  {koordinator && !i.iptal && (
                    <Button size="small" color="error" onClick={() => iptal(`/izinler/${i.id}/iptal`, 'İzinli dönemi iptal et')}>İptal</Button>
                  )}
                </Box>
              ))}
            </Stack>
          )}
        </Grid>
      </Grid>
    </Paper>
  );
}
