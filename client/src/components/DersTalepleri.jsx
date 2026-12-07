import { useEffect, useState } from 'react';
import { Link as RouterLink } from 'react-router';
import {
  Alert, Box, Button, Chip, Link, Paper, Table, TableBody, TableCell, TableContainer, TableHead, TableRow, Typography,
} from '@mui/material';
import { api } from '../api.js';
import { useIslemDialog } from './IslemDialog.jsx';
import { DERS_TURU_SECENEKLERI, TALEP_DURUMU, tarihYaz } from '../etiketler.js';

// Katalog dışı ders talepleri (S3). Öğrenci talep gönderir ve kendi taleplerini görür;
// koordinatör kabul eder (ders kataloğa ve öğrencinin planına eklenir) veya gerekçeyle reddeder; bölüm başkanı görür.
export default function DersTalepleri({ rol, degisti = () => {} }) {
  const [talepler, setTalepler] = useState([]);
  const [hata, setHata] = useState('');
  const [islemAc, islemPenceresi] = useIslemDialog();
  const ogrenci = rol === 'OGRENCI';
  const koordinator = rol === 'KOORDINATOR';

  const yukle = () => api('/ders-talepleri').then((v) => setTalepler(v.talepler)).catch((e) => setHata(e.message));
  useEffect(() => { yukle(); }, []);
  const bitti = () => { yukle(); degisti(); };

  const talepGonder = () => islemAc({
    baslik: 'Katalog Dışı Ders Talebi',
    aciklama: 'Katalogda olmayan bir ders için koordinatöre talep gönderin. Kabul edilirse ders kataloğa ve ders planınıza eklenir.',
    alanlar: [
      { ad: 'dersKodu', etiket: 'Ders kodu (biliyorsanız)', tur: 'satir', zorunlu: false },
      { ad: 'dersAdi', etiket: 'Ders adı', tur: 'satir' },
      { ad: 'akts', etiket: 'AKTS (biliyorsanız)', tur: 'satir', zorunlu: false },
      { ad: 'aciklama', etiket: 'Açıklama (neden bu ders?)', tur: 'metin' },
    ],
    dugme: 'Gönder',
    gonder: async (d) => {
      await api('/ders-talepleri', { method: 'POST', govde: { ...d, akts: d.akts || null } });
      bitti();
    },
  });

  const kabulEt = (t) => islemAc({
    baslik: `Talebi kabul et: ${t.dersAdi}`,
    aciklama: 'Ders bu bilgilerle kataloğa eklenir (kod katalogda varsa mevcut ders kullanılır) ve öğrencinin ders planına onaylı olarak girer.',
    alanlar: [
      { ad: 'kod', etiket: 'Ders kodu', tur: 'satir', baslangic: t.dersKodu ?? '' },
      { ad: 'ad', etiket: 'Ders adı', tur: 'satir', baslangic: t.dersAdi },
      { ad: 'akts', etiket: 'AKTS', tur: 'satir', baslangic: t.akts ?? '' },
      { ad: 'yariyil', etiket: 'Yarıyıl', tur: 'satir' },
      { ad: 'tur', etiket: 'Ders türü', tur: 'secim', baslangic: 'TEKNIK_SECMELI', secenekler: DERS_TURU_SECENEKLERI },
      { ad: 'yanit', etiket: 'Öğrenciye not', tur: 'metin', zorunlu: false },
    ],
    dugme: 'Kabul et',
    gonder: async ({ yanit, ...ders }) => {
      await api(`/ders-talepleri/${t.id}/yanit`, { method: 'POST', govde: { karar: 'KABUL', yanit, ders } });
      bitti();
    },
  });

  const reddet = (t) => islemAc({
    baslik: `Talebi reddet: ${t.dersAdi}`,
    alanlar: [{ ad: 'yanit', etiket: 'Ret gerekçesi', tur: 'metin' }],
    dugme: 'Reddet', renk: 'error',
    gonder: async ({ yanit }) => {
      await api(`/ders-talepleri/${t.id}/yanit`, { method: 'POST', govde: { karar: 'RED', yanit } });
      bitti();
    },
  });

  return (
    <TableContainer component={Paper} sx={{ mt: 3 }}>
      <Box sx={{ display: 'flex', alignItems: 'center', p: 2 }}>
        <Typography variant="h6" sx={{ flexGrow: 1 }}>Katalog Dışı Ders Talepleri</Typography>
        {ogrenci && <Button variant="outlined" onClick={talepGonder}>Talep Gönder</Button>}
      </Box>
      {hata && <Alert severity="error" sx={{ mx: 2, mb: 2 }} onClose={() => setHata('')}>{hata}</Alert>}
      {talepler.length === 0 ? (
        <Alert severity="info" sx={{ m: 2 }}>Ders talebi yok.</Alert>
      ) : (
        <Box sx={{ overflowX: 'auto' }}>
          <Table size="small">
            <TableHead>
              <TableRow>
                <TableCell>Tarih</TableCell>
                {!ogrenci && <TableCell>Öğrenci</TableCell>}
                <TableCell>İstenen ders</TableCell>
                <TableCell>Açıklama</TableCell>
                <TableCell>Durum ve yanıt</TableCell>
                {koordinator && <TableCell />}
              </TableRow>
            </TableHead>
            <TableBody>
              {talepler.map((t) => (
                <TableRow key={t.id}>
                  <TableCell>{tarihYaz(t.olusturma)}</TableCell>
                  {!ogrenci && (
                    <TableCell>
                      <Link component={RouterLink} to={`/ogrenci-karti/${t.ogrenci.id}`}>{t.ogrenci.ogrenciNo} {t.ogrenci.adSoyad}</Link>
                    </TableCell>
                  )}
                  <TableCell>{t.dersKodu} {t.dersAdi}{t.akts && ` (${t.akts} AKTS)`}</TableCell>
                  <TableCell>{t.aciklama}</TableCell>
                  <TableCell>
                    <Chip size="small" label={TALEP_DURUMU[t.durum].etiket} color={TALEP_DURUMU[t.durum].renk} />
                    {t.yanit && <Typography variant="caption" sx={{ display: 'block' }}>{t.yanit}</Typography>}
                  </TableCell>
                  {koordinator && (
                    <TableCell sx={{ whiteSpace: 'nowrap' }}>
                      {t.durum === 'BEKLIYOR' && (
                        <>
                          <Button size="small" color="success" onClick={() => kabulEt(t)}>Kabul et</Button>
                          <Button size="small" color="error" onClick={() => reddet(t)}>Reddet</Button>
                        </>
                      )}
                    </TableCell>
                  )}
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </Box>
      )}
      {islemPenceresi}
    </TableContainer>
  );
}
