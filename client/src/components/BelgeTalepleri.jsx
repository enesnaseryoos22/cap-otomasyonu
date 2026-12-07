import { useState } from 'react';
import {
  Alert, Box, Button, Chip, Link, Paper, Table, TableBody, TableCell, TableHead, TableRow, Typography,
} from '@mui/material';
import { api, formVerisi } from '../api.js';
import { kararVer } from '../planKarari.js';
import { BELGE_TALEBI_DURUMU, BELGE_TURU, ONAY_DURUMU, TALEP_BELGE_TURLERI } from '../etiketler.js';

// Koordinatörün öğrenciden istediği ek belge veya bilgiler.
// Koordinatör ister; öğrenci dosya ve/veya açıklamayla yanıtlar; koordinatör kabul eder ya da gerekçeyle geri çevirir.
export default function BelgeTalepleri({ kart, rol, islemAc, yenile }) {
  const koordinator = rol === 'KOORDINATOR';
  const talepler = kart.belgeTalepleri;
  const [hata, setHata] = useState('');
  const karar = (t, k) => { setHata(''); kararVer(islemAc, '/belge-talepleri', t.id, k, yenile).catch((e) => setHata(e.message)); };

  const talepEt = () => islemAc({
    baslik: 'Belge / Bilgi İste',
    aciklama: 'Öğrenciye bildirim gider; öğrenci dosya yükleyerek veya açıklama yazarak yanıtlar.',
    alanlar: [
      { ad: 'aciklama', etiket: 'İstenen belge veya bilgi', tur: 'metin' },
      {
        ad: 'belgeTuru', etiket: 'Belge türü', tur: 'secim', baslangic: 'EK_BELGE', zorunlu: false,
        secenekler: [{ deger: 'YOK', etiket: 'Yalnız bilgi (dosya gerekmez)' }, ...TALEP_BELGE_TURLERI.map((t) => ({ deger: t, etiket: BELGE_TURU[t] }))],
      },
      { ad: 'sonTarih', etiket: 'Son tarih (isteğe bağlı)', tur: 'tarih', zorunlu: false },
    ],
    dugme: 'İste',
    gonder: async ({ aciklama, belgeTuru, sonTarih }) => {
      await api(`/ogrenciler/${kart.id}/belge-talepleri`, {
        method: 'POST', govde: { aciklama, belgeTuru: belgeTuru === 'YOK' ? null : belgeTuru, sonTarih: sonTarih || null },
      });
      yenile();
    },
  });

  const yanitla = (t) => islemAc({
    baslik: 'Talebi Yanıtla',
    aciklama: t.aciklama,
    alanlar: [
      { ad: 'yanit', etiket: 'Açıklama', tur: 'metin', zorunlu: false },
      { ad: 'dosya', etiket: 'Dosya Seç', tur: 'dosya', zorunlu: false, yardim: t.belgeTuru ? `İstenen: ${BELGE_TURU[t.belgeTuru]}` : 'İsteğe bağlı' },
    ],
    dugme: 'Gönder',
    gonder: async (d) => {
      if (!d.yanit.trim() && !d.dosya) throw new Error('Dosya yükleyin veya açıklama yazın.');
      await api(`/belge-talepleri/${t.id}/yanit`, { method: 'POST', govde: formVerisi(d) });
      yenile();
    },
  });

  const iptal = (t) => islemAc({
    baslik: 'Talebi İptal Et',
    alanlar: [{ ad: 'gerekce', etiket: 'Gerekçe', tur: 'metin' }],
    dugme: 'İptal Et', renk: 'error',
    gonder: async (d) => { await api(`/belge-talepleri/${t.id}/iptal`, { method: 'POST', govde: d }); yenile(); },
  });

  if (!koordinator && talepler.length === 0) return null;
  return (
    <Paper sx={{ mt: 3 }}>
      <Box sx={{ display: 'flex', alignItems: 'center', p: 2 }}>
        <Typography variant="h6" sx={{ flexGrow: 1 }}>İstenen Belge ve Bilgiler</Typography>
        {koordinator && <Button variant="outlined" onClick={talepEt}>Belge / Bilgi İste</Button>}
      </Box>
      {hata && <Alert severity="error" sx={{ mx: 2, mb: 2 }} onClose={() => setHata('')}>{hata}</Alert>}
      {talepler.length === 0 ? (
        <Alert severity="info" sx={{ m: 2, mt: 0 }}>Öğrenciden istenen belge yok.</Alert>
      ) : (
        <Box sx={{ overflowX: 'auto' }}>
          <Table size="small">
            <TableHead>
              <TableRow>
                <TableCell>İstenen</TableCell>
                <TableCell>Son tarih</TableCell>
                <TableCell>Yanıt</TableCell>
                <TableCell>Durum</TableCell>
                <TableCell />
              </TableRow>
            </TableHead>
            <TableBody>
              {talepler.map((t) => (
                <TableRow key={t.id} sx={['IPTAL', 'ONAYLANDI'].includes(t.durum) ? { opacity: 0.7 } : undefined}>
                  <TableCell>
                    {t.aciklama}
                    <Typography variant="caption" sx={{ display: 'block' }} color="text.secondary">
                      {t.belgeTuru ? BELGE_TURU[t.belgeTuru] : 'Yalnız bilgi'} · {new Date(t.olusturma).toLocaleDateString('tr-TR')}
                    </Typography>
                  </TableCell>
                  <TableCell>{t.sonTarih ? new Date(t.sonTarih).toLocaleDateString('tr-TR', { timeZone: 'UTC' }) : '—'}</TableCell>
                  <TableCell>
                    {t.yanit && <Typography variant="body2">{t.yanit}</Typography>}
                    {t.belgeler.map((b) => (
                      <Typography key={b.id} variant="body2">
                        <Link href={`/api/belgeler/${b.id}/dosya`}>{b.orijinalAd}</Link> (sürüm {b.surumNo}, {ONAY_DURUMU[b.onayDurumu].etiket.toLocaleLowerCase('tr')})
                        {b.redGerekcesi && <Typography component="span" variant="caption" sx={{ display: 'block' }}>Geri çevirme: {b.redGerekcesi}</Typography>}
                      </Typography>
                    ))}
                  </TableCell>
                  <TableCell><Chip size="small" label={BELGE_TALEBI_DURUMU[t.durum].etiket} color={BELGE_TALEBI_DURUMU[t.durum].renk} /></TableCell>
                  <TableCell sx={{ whiteSpace: 'nowrap' }}>
                    {rol === 'OGRENCI' && t.durum === 'BEKLIYOR' && <Button size="small" variant="contained" onClick={() => yanitla(t)}>Yanıtla</Button>}
                    {koordinator && t.durum === 'YUKLENDI' && (
                      <>
                        <Button size="small" color="success" onClick={() => karar(t, 'ONAYLA')}>Kabul Et</Button>
                        <Button size="small" color="error" onClick={() => karar(t, 'REDDET')}>Geri Çevir</Button>
                      </>
                    )}
                    {koordinator && ['BEKLIYOR', 'YUKLENDI'].includes(t.durum) && <Button size="small" onClick={() => iptal(t)}>İptal</Button>}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </Box>
      )}
    </Paper>
  );
}
