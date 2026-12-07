import { Link as RouterLink } from 'react-router';
import { Alert, Box, Button, Chip, Link, Stack, Typography } from '@mui/material';
import { api } from '../api.js';
import { KURAL_ADI, UYARI_SEVIYESI, ayarDegeriYaz, tarihYaz } from '../etiketler.js';
import { kararPenceresi } from './Kararlar.jsx';

// Kural uyarıları. Her uyarı hesaplandığı kural sürümünü (değer ve dayanak) gösterir.
// Koordinatör uyarıyı açıklamasıyla kapatır veya uyarıdan karara geçer. Uyarı karar değildir.
// ogrenciGoster: panelde öğrenci adı da yazılır (ve karta bağlantı verilir).
export default function UyariListesi({ uyarilar, koordinator, islemAc, yenile, ogrenciId, ogrenciGoster = false, bosMetin = 'Uyarı yok.' }) {
  if (!uyarilar.length) return <Alert severity="success" sx={{ m: 2 }}>{bosMetin}</Alert>;

  const kapat = (u) => islemAc({
    baslik: `Uyarıyı kapat: ${u.kuralKodu}`,
    aciklama: 'Uyarının içeriği değişmez ve silinmez; kapatma açıklamanızla birlikte kayıtta kalır.',
    alanlar: [{ ad: 'aciklama', etiket: 'Açıklama', tur: 'metin' }],
    dugme: 'Kapat',
    gonder: async (d) => {
      await api(`/uyarilar/${u.id}/kapat`, { method: 'POST', govde: d });
      yenile();
    },
  });

  return (
    <Stack spacing={1} sx={{ p: 2 }}>
      {uyarilar.map((u) => {
        const seviye = UYARI_SEVIYESI[u.hesaplananDeger?.seviye] ?? UYARI_SEVIYESI.UYARI;
        const acik = u.durum === 'ACIK';
        return (
          <Box key={u.id} sx={{ border: 1, borderColor: 'divider', borderRadius: 1, p: 1.5, opacity: acik ? 1 : 0.65 }}>
            <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1} sx={{ alignItems: { sm: 'center' }, mb: 0.5 }}>
              <Chip size="small" label={`${u.kuralKodu} · ${KURAL_ADI[u.kuralKodu] ?? ''}`} variant="outlined" />
              <Chip size="small" label={seviye.etiket} color={seviye.renk} />
              {!acik && <Chip size="small" label="Kapatıldı" />}
              {u.guncel === false && <Chip size="small" label="Güncel kontrolde çıkmıyor" variant="outlined" color="info" />}
              {ogrenciGoster && (
                <Link component={RouterLink} to={`/ogrenci-karti/${u.ogrenci.id}`}>{u.ogrenci.adSoyad} ({u.ogrenci.ogrenciNo})</Link>
              )}
              <Typography variant="caption" color="text.secondary" sx={{ flexGrow: 1 }}>{tarihYaz(u.olusturma)}</Typography>
              {koordinator && acik && (
                <Stack direction="row" spacing={1}>
                  {seviye.karar && (
                    <Button size="small" variant="contained" color={seviye.renk}
                      onClick={() => kararPenceresi(islemAc, ogrenciGoster ? u.ogrenci.id : ogrenciId, { tur: seviye.karar, uyari: u }, yenile)}>
                      Karar Ver
                    </Button>
                  )}
                  <Button size="small" onClick={() => kapat(u)}>Kapat</Button>
                </Stack>
              )}
            </Stack>
            <Typography variant="body2">{u.mesaj}</Typography>
            {u.ayarlar.length > 0 && (
              <Typography variant="caption" color="text.secondary" component="div">
                Hesaplandığı kural sürümü:{' '}
                {u.ayarlar.map(({ kuralAyari: a }) => `${a.anahtar} = ${ayarDegeriYaz(a.deger)} (${a.dayanak}, ${tarihYaz(a.gecerlilikBaslangic)})`).join(' · ')}
              </Typography>
            )}
            {!acik && u.kapatmaAciklamasi && (
              <Typography variant="caption" component="div">Kapatma: {u.kapatmaAciklamasi} ({tarihYaz(u.kapanis)})</Typography>
            )}
          </Box>
        );
      })}
    </Stack>
  );
}
