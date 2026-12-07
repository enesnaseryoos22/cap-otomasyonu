import { Fragment, useEffect, useState } from 'react';
import { useNavigate } from 'react-router';
import {
  Alert, Box, Button, Chip, Collapse, Paper, Table, TableBody, TableCell, TableContainer, TableHead, TableRow, Typography,
} from '@mui/material';
import AnaDuzen from '../components/AnaDuzen.jsx';
import { useIslemDialog } from '../components/IslemDialog.jsx';
import { useOturum } from '../auth/Oturum.jsx';
import { api } from '../api.js';
import { ayarDegeriYaz, tarihYaz } from '../etiketler.js';

// Yönerge kuralları: sayısal değerler burada, sürümlü olarak tutulur.
// Koordinatör yeni sürüm ekler (dayanak maddesiyle); eski sürümler kalır ve geçmiş uyarılar
// hesaplandıkları sürümü saklar. Bölüm başkanı yalnız görür.
export default function KuralAyarlariSayfasi() {
  const { kullanici } = useOturum();
  const navigate = useNavigate();
  const koordinator = kullanici.rol === 'KOORDINATOR';
  const [veri, setVeri] = useState(null);
  const [acik, setAcik] = useState(null); // geçmişi açık olan anahtar
  const [hata, setHata] = useState('');
  const [islemAc, islemPenceresi] = useIslemDialog();

  const yukle = () => api('/kural-ayarlari').then(setVeri).catch((e) => setHata(e.message));
  useEffect(() => { yukle(); }, []);

  const yeniSurum = (a) => {
    const gecerli = a.surumler.find((s) => s.gecerli) ?? a.surumler[0];
    islemAc({
      baslik: `Yeni sürüm: ${a.aciklama}`,
      aciklama: 'Eski sürüm silinmez. Daha önce üretilen uyarılar eski değerle hesaplandıkları için değişmez; '
        + 'yeni değer, geçerlilik tarihinden sonraki kontrollerde kullanılır.',
      alanlar: [
        a.secenekler
          ? { ad: 'deger', etiket: 'Yeni değer', tur: 'secim', baslangic: gecerli.deger, secenekler: a.secenekler.map((s) => ({ deger: s, etiket: s })) }
          : { ad: 'deger', etiket: 'Yeni değer', tur: 'satir', baslangic: ayarDegeriYaz(gecerli.deger), yardim: yardim(gecerli.deger) },
        { ad: 'dayanak', etiket: 'Dayanak (yönerge maddesi)', tur: 'satir', baslangic: gecerli.dayanak ?? '' },
        { ad: 'gecerlilikBaslangic', etiket: 'Geçerlilik başlangıcı', tur: 'tarih', baslangic: veri.bugun, min: veri.bugun },
      ],
      dugme: 'Sürümü Kaydet',
      gonder: async (d) => {
        await api('/kural-ayarlari', { method: 'POST', govde: { anahtar: a.anahtar, ...d } });
        yukle();
      },
    });
  };

  return (
    <AnaDuzen baslik="Yönerge Kuralları">
      <Button sx={{ mb: 2 }} onClick={() => navigate(-1)}>← Geri</Button>
      {hata && <Alert severity="error" sx={{ mb: 2 }}>{hata}</Alert>}
      <Alert severity="info" sx={{ mb: 2 }}>
        Yönergedeki sayısal kurallar koda gömülmez, burada tutulur. Her değişiklik yeni bir sürüm olarak, dayanak maddesi ve
        geçerlilik tarihiyle saklanır. Uyarılar hesaplandıkları sürümü saklar; geçmiş kontroller yeni değerle yeniden yazılmaz.
      </Alert>
      {veri && (
        <TableContainer component={Paper}>
          <Box sx={{ overflowX: 'auto' }}>
            <Table size="small">
              <TableHead>
                <TableRow>
                  <TableCell>Kural</TableCell>
                  <TableCell>Geçerli değer</TableCell>
                  <TableCell>Dayanak</TableCell>
                  <TableCell>Geçerlilik</TableCell>
                  <TableCell />
                </TableRow>
              </TableHead>
              <TableBody>
                {veri.ayarlar.map((a) => {
                  const gecerli = a.surumler.find((s) => s.gecerli);
                  const ileride = a.surumler.filter((s) => s.ileride);
                  return (
                    <Fragment key={a.anahtar}>
                      <TableRow>
                        <TableCell>
                          {a.aciklama}
                          <Typography variant="caption" component="div" color="text.secondary">{a.anahtar}</Typography>
                        </TableCell>
                        <TableCell sx={{ fontWeight: 600 }}>
                          {gecerli ? ayarDegeriYaz(gecerli.deger) : '—'}
                          {ileride.length > 0 && <Chip size="small" color="warning" sx={{ ml: 1 }} label={`İleri tarihli: ${ileride.length}`} />}
                        </TableCell>
                        <TableCell>{gecerli?.dayanak}</TableCell>
                        <TableCell>{tarihYaz(gecerli?.gecerlilikBaslangic)}</TableCell>
                        <TableCell sx={{ whiteSpace: 'nowrap' }}>
                          <Button size="small" onClick={() => setAcik(acik === a.anahtar ? null : a.anahtar)}>
                            Sürümler ({a.surumler.length})
                          </Button>
                          {koordinator && <Button size="small" variant="outlined" onClick={() => yeniSurum(a)}>Yeni sürüm</Button>}
                        </TableCell>
                      </TableRow>
                      <TableRow>
                        <TableCell colSpan={5} sx={{ py: 0, borderBottom: acik === a.anahtar ? undefined : 'none' }}>
                          <Collapse in={acik === a.anahtar} unmountOnExit>
                            <Table size="small" sx={{ my: 1, bgcolor: 'grey.50' }}>
                              <TableHead>
                                <TableRow>
                                  <TableCell>Değer</TableCell>
                                  <TableCell>Dayanak</TableCell>
                                  <TableCell>Geçerlilik başlangıcı</TableCell>
                                  <TableCell>Giren</TableCell>
                                  <TableCell>Bu sürümle üretilen uyarı</TableCell>
                                  <TableCell />
                                </TableRow>
                              </TableHead>
                              <TableBody>
                                {a.surumler.map((s) => (
                                  <TableRow key={s.id}>
                                    <TableCell>{ayarDegeriYaz(s.deger)}</TableCell>
                                    <TableCell>{s.dayanak}</TableCell>
                                    <TableCell>{tarihYaz(s.gecerlilikBaslangic)}</TableCell>
                                    <TableCell>{s.giren.eposta}</TableCell>
                                    <TableCell>{s.uyariSayisi}</TableCell>
                                    <TableCell>
                                      {s.gecerli && <Chip size="small" color="success" label="Geçerli" />}
                                      {s.ileride && <Chip size="small" color="warning" label="İleri tarihli" />}
                                      {!s.gecerli && !s.ileride && <Chip size="small" label="Eski sürüm" />}
                                    </TableCell>
                                  </TableRow>
                                ))}
                              </TableBody>
                            </Table>
                          </Collapse>
                        </TableCell>
                      </TableRow>
                    </Fragment>
                  );
                })}
              </TableBody>
            </Table>
          </Box>
        </TableContainer>
      )}
      {islemPenceresi}
    </AnaDuzen>
  );
}

// Değerin nasıl yazılacağına dair kısa açıklama
function yardim(deger) {
  if (typeof deger === 'number') return 'Ondalık için virgül kullanılabilir (ör. 2,72).';
  if (Array.isArray(deger)) return 'Değerleri virgülle ayırın.';
  if (deger && typeof deger === 'object') return 'Harf=katsayı biçiminde, noktalı virgülle ayırın (ör. AA=4; BA=3,5).';
  return undefined;
}
