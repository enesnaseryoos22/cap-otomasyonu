import { useEffect, useState } from 'react';
import {
  Alert, Box, Button, Chip, FormControlLabel, LinearProgress, Link, Paper, Switch, Table, TableBody, TableCell,
  TableContainer, TableHead, TableRow, Typography,
} from '@mui/material';
import OzetKarti, { OzetIzgarasi } from './OzetKarti.jsx';
import DersPlaniTablosu from './DersPlaniTablosu.jsx';
import ProtokolTablosu from './ProtokolTablosu.jsx';
import AkademikDurum from './AkademikDurum.jsx';
import UyariListesi from './UyariListesi.jsx';
import Kararlar from './Kararlar.jsx';
import BelgeTalepleri from './BelgeTalepleri.jsx';
import { useIslemDialog } from './IslemDialog.jsx';
import { api } from '../api.js';
import { kararVer } from '../planKarari.js';
import { PROGRAM, OGRENCI_DURUMU, ONAY_DURUMU, BELGE_TURU, boyutYaz, donemAdi, donemSecenekleri } from '../etiketler.js';

// Programa göre yazdırılabilecek resmî formlar (pages/FormSayfasi.jsx)
const FORMLAR = {
  CAP: [{ deger: 'form01', etiket: 'FORM01 – Çift Anadal Ders Kayıt Formu' }],
  YDP: [
    { deger: 'yandal-protokol', etiket: 'Yan Dal Kabul ve Ders Protokol Formu' },
    { deger: 'yandal-kayit', etiket: 'Yan Dal Ders Kayıt Formu' },
  ],
};

// Öğrenci kartı: kimlik, kural uyarıları, AKTS özeti, ders planı ve takibi, protokol, akademik durum
// (GANO, izinli dönemler), kararlar ve belge arşivi.
// Üç rol aynı kartı görür. rol: KOORDINATOR işlem yapar, OGRENCI kendi kayıtlarını girer, BOLUM_BASKANI yalnız görür.
export default function OgrenciKarti({ kart, rol, yenile, ustDugme, belgeDugmesi }) {
  const [islemAc, islemPenceresi] = useIslemDialog();
  const [secenekler, setSecenekler] = useState({ donemler: [], harfNotlari: [] });
  const [hata, setHata] = useState('');
  const [kapaliUyarilar, setKapaliUyarilar] = useState(false);
  const uyarilar = kart.uyarilar.filter((u) => kapaliUyarilar || u.durum === 'ACIK');
  const { akts } = kart;
  const yuzde = akts.gerekli ? Math.min(Math.round((akts.tamamlanan / akts.gerekli) * 100), 100) : 0;
  const koordinator = rol === 'KOORDINATOR';

  useEffect(() => {
    api('/donemler').then(setSecenekler).catch((e) => setHata(e.message));
  }, []);

  // Form seçilir; dönemlik formlarda o dönem alınan dersler yazılır. Form yeni sekmede açılır.
  const formYazdir = () => {
    const sonDonem = kart.planDersleri.flatMap((p) => p.denemeler).map((d) => d.alinanDonem)
      .sort((a, b) => `${b.akademikYil}${b.tur}`.localeCompare(`${a.akademikYil}${a.tur}`))[0];
    islemAc({
      baslik: 'Form Yazdır',
      aciklama: 'Form sistemdeki bilgilerle doldurulur. Yazdırılıp imzalanan form "Belge Yükle" ile sisteme yüklenir.',
      alanlar: [
        { ad: 'form', etiket: 'Form', tur: 'secim', baslangic: FORMLAR[kart.programTuru][0].deger, secenekler: FORMLAR[kart.programTuru] },
        { ad: 'donem', etiket: 'Dönem (ders kayıt formu için)', tur: 'secim', baslangic: sonDonem?.id ?? secenekler.donemler[0]?.id ?? '', secenekler: donemSecenekleri(secenekler.donemler) },
      ],
      dugme: 'Formu Aç',
      gonder: async ({ form, donem }) => {
        window.open(`/formlar/${form}?ogrenci=${kart.id}&donem=${donem}`, '_blank', 'noopener');
      },
    });
  };

  async function belgeKarari(id, tur) {
    setHata('');
    try {
      await kararVer(islemAc, '/belgeler', id, tur, yenile);
    } catch (e) {
      setHata(e.message);
    }
  }

  return (
    <>
      <Paper sx={{ p: 3, mb: 3 }}>
        <Typography variant="h6">{kart.adSoyad}</Typography>
        <Typography color="text.secondary">
          {kart.ogrenciNo} · {PROGRAM[kart.programTuru]} · Anadal: {kart.anadalBolum.ad}
          {kart.capOgrenciNo && ` · ÇAP no: ${kart.capOgrenciNo}`}
        </Typography>
        <Typography color="text.secondary">
          Kabul dönemi: {donemAdi(kart.kabulDonemi)} · Durum: {OGRENCI_DURUMU[kart.durum]}
        </Typography>
        <Button size="small" variant="outlined" sx={{ mt: 1 }} onClick={formYazdir}>Form Yazdır</Button>
      </Paper>

      <Paper sx={{ mb: 3 }}>
        <Box sx={{ display: 'flex', alignItems: 'center', p: 2, pb: 0 }}>
          <Typography variant="h6" sx={{ flexGrow: 1 }}>Yönerge Uyarıları</Typography>
          <FormControlLabel
            control={<Switch size="small" checked={kapaliUyarilar} onChange={(e) => setKapaliUyarilar(e.target.checked)} />}
            label="Kapatılanlar"
          />
        </Box>
        <UyariListesi
          uyarilar={uyarilar} koordinator={koordinator} islemAc={islemAc} yenile={yenile} ogrenciId={kart.id}
          bosMetin="Açık uyarı yok."
        />
      </Paper>

      <OzetIzgarasi>
        <OzetKarti etiket="Gerekli AKTS (protokol)" deger={akts.gerekli ?? '—'} />
        <OzetKarti etiket="Tamamlanan AKTS" deger={akts.tamamlanan} />
        <OzetKarti etiket="Kalan AKTS" deger={akts.kalan ?? '—'} />
        <OzetKarti etiket="Bu dönem alınan" deger={akts.devamEden} />
        <OzetKarti etiket="Alınacak (planlı)" deger={akts.planlanan} />
      </OzetIzgarasi>
      {akts.gerekli > 0 && (
        <Paper sx={{ p: 2, mb: 3 }}>
          <Typography variant="body2" gutterBottom>
            İlerleme: %{yuzde} {akts.onayBekleyen > 0 && `· onay bekleyen ders seçimi: ${akts.onayBekleyen} AKTS`}
          </Typography>
          <LinearProgress variant="determinate" value={yuzde} sx={{ height: 10, borderRadius: 5 }} />
        </Paper>
      )}

      <DersPlaniTablosu
        kart={kart} rol={rol} donemler={secenekler.donemler} harfNotlari={secenekler.harfNotlari}
        sartliHarfler={secenekler.sartliHarfler}
        yenile={yenile} islemAc={islemAc} ustDugme={ustDugme}
      />

      <ProtokolTablosu protokol={kart.protokol} protokolAdi={kart.protokolAdi} />

      <AkademikDurum kart={kart} koordinator={koordinator} donemler={secenekler.donemler} islemAc={islemAc} yenile={yenile} />
      <Kararlar kart={kart} koordinator={koordinator} islemAc={islemAc} yenile={yenile} />
      <BelgeTalepleri kart={kart} rol={rol} islemAc={islemAc} yenile={yenile} />

      <TableContainer component={Paper} sx={{ mt: 3 }}>
        <Box sx={{ display: 'flex', alignItems: 'center', p: 2 }}>
          <Typography variant="h6" sx={{ flexGrow: 1 }}>Belgeler</Typography>
          {belgeDugmesi}
        </Box>
        {hata && <Alert severity="error" sx={{ mx: 2, mb: 2 }} onClose={() => setHata('')}>{hata}</Alert>}
        {kart.belgeler.length === 0 ? (
          <Alert severity="info" sx={{ m: 2 }}>Henüz belge yüklenmedi.</Alert>
        ) : (
          <Box sx={{ overflowX: 'auto' }}>
            <Table size="small">
              <TableHead>
                <TableRow>
                  <TableCell>Tür</TableCell>
                  <TableCell>Dosya</TableCell>
                  <TableCell>Sürüm</TableCell>
                  <TableCell>Yükleme</TableCell>
                  <TableCell>Onay</TableCell>
                  {koordinator && <TableCell />}
                </TableRow>
              </TableHead>
              <TableBody>
                {kart.belgeler.map((b) => (
                  <TableRow key={b.id} sx={b.onayDurumu === 'REDDEDILDI' ? { opacity: 0.6 } : undefined}>
                    <TableCell>{BELGE_TURU[b.tur]}{b.donem && ` (${donemAdi(b.donem)})`}</TableCell>
                    <TableCell>
                      <Link href={`/api/belgeler/${b.id}/dosya`}>{b.orijinalAd}</Link> ({boyutYaz(b.boyut)})
                    </TableCell>
                    <TableCell>{b.surumNo}</TableCell>
                    <TableCell>
                      {new Date(b.olusturma).toLocaleString('tr-TR')}
                      {b.kaynak === 'KOORDINATOR' && <Typography variant="caption" sx={{ display: 'block' }}>Koordinatör yükledi</Typography>}
                    </TableCell>
                    <TableCell>
                      <Chip size="small" label={ONAY_DURUMU[b.onayDurumu].etiket} color={ONAY_DURUMU[b.onayDurumu].renk} />
                      {b.redGerekcesi && <Typography variant="caption" sx={{ display: 'block' }}>{b.redGerekcesi}</Typography>}
                    </TableCell>
                    {koordinator && (
                      <TableCell sx={{ whiteSpace: 'nowrap' }}>
                        {b.onayDurumu === 'ONAY_BEKLIYOR' && (
                          <>
                            <Button size="small" color="success" onClick={() => belgeKarari(b.id, 'ONAYLA')}>Onayla</Button>
                            <Button size="small" color="error" onClick={() => belgeKarari(b.id, 'REDDET')}>Reddet</Button>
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
      </TableContainer>
      {islemPenceresi}
    </>
  );
}
