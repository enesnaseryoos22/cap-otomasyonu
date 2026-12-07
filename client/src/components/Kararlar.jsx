import { Alert, Box, Button, Chip, Paper, Stack, Typography } from '@mui/material';
import { api } from '../api.js';
import { KARAR_TURU, secenekler, tarihYaz } from '../etiketler.js';

const bugun = () => new Date().toLocaleDateString('en-CA');

// Karar penceresi: uyarıdan (önerilen türle) veya doğrudan açılır. Kararı koordinatör verir.
export function kararPenceresi(islemAc, ogrenciId, { tur = 'MEZUNIYET', uyari = null } = {}, yenile) {
  islemAc({
    baslik: 'Karar Ver',
    aciklama: uyari
      ? `Uyarı: ${uyari.mesaj} Karar verilince öğrencinin durumu değişir ve uyarı kapatılır.`
      : 'Karar verilince öğrencinin durumu değişir. Karar silinmez; gerekirse gerekçeyle iptal edilir.',
    alanlar: [
      { ad: 'tur', etiket: 'Karar türü', tur: 'secim', baslangic: tur, secenekler: secenekler(KARAR_TURU) },
      { ad: 'gerekce', etiket: 'Gerekçe (ör. yönetim kurulu kararı tarihi ve sayısı)', tur: 'metin' },
      { ad: 'kararTarihi', etiket: 'Karar tarihi', tur: 'tarih', baslangic: bugun() },
    ],
    dugme: 'Kararı Kaydet',
    gonder: async (d) => {
      await api(`/ogrenciler/${ogrenciId}/kararlar`, { method: 'POST', govde: { ...d, uyariId: uyari?.id ?? null } });
      yenile();
    },
  });
}

// Öğrencinin kararları (iptal edilenler de görünür)
export default function Kararlar({ kart, koordinator, islemAc, yenile }) {
  const iptal = (k) => islemAc({
    baslik: `Kararı iptal et: ${KARAR_TURU[k.tur]}`,
    aciklama: 'Karar silinmez, iptal olarak kalır. Öğrenci karardan önceki durumuna döner.',
    alanlar: [{ ad: 'gerekce', etiket: 'İptal gerekçesi', tur: 'metin' }],
    dugme: 'İptal Et',
    renk: 'error',
    gonder: async (d) => {
      await api(`/kararlar/${k.id}/iptal`, { method: 'POST', govde: d });
      yenile();
    },
  });

  return (
    <Paper sx={{ mt: 3 }}>
      <Box sx={{ display: 'flex', alignItems: 'center', p: 2, pb: 0 }}>
        <Typography variant="h6" sx={{ flexGrow: 1 }}>Kararlar</Typography>
        {koordinator && <Button variant="outlined" onClick={() => kararPenceresi(islemAc, kart.id, {}, yenile)}>Karar Ver</Button>}
      </Box>
      {kart.kararlar.length === 0 ? (
        <Alert severity="info" sx={{ m: 2 }}>Henüz karar verilmedi. Sistem uygun olduğunda uyarır; kararı koordinatör verir.</Alert>
      ) : (
        <Stack spacing={1} sx={{ p: 2 }}>
          {kart.kararlar.map((k) => (
            <Box key={k.id} sx={{ border: 1, borderColor: 'divider', borderRadius: 1, p: 1.5, opacity: k.iptal ? 0.6 : 1 }}>
              <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1} sx={{ alignItems: { sm: 'center' } }}>
                <Chip size="small" color={k.iptal ? 'default' : k.tur === 'KAYIT_SILME' ? 'error' : 'success'} label={KARAR_TURU[k.tur]} />
                {k.iptal && <Chip size="small" label="İptal edildi" />}
                <Typography variant="body2" sx={{ flexGrow: 1 }}>
                  {tarihYaz(k.kararTarihi)} · {k.gerekce}{k.uyari && ` (uyarı: ${k.uyari.kuralKodu})`}
                </Typography>
                {koordinator && !k.iptal && <Button size="small" color="error" onClick={() => iptal(k)}>İptal Et</Button>}
              </Stack>
              {k.iptal && <Typography variant="caption">İptal gerekçesi: {k.iptalGerekcesi}</Typography>}
            </Box>
          ))}
        </Stack>
      )}
    </Paper>
  );
}
