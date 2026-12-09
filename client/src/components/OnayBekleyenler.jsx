import { useEffect, useState } from 'react';
import { Link as RouterLink } from 'react-router';
import {
  Alert, Box, Button, Link, Paper, Table, TableBody, TableCell, TableContainer, TableHead, TableRow, Typography,
} from '@mui/material';
import { api } from '../api.js';
import { kararVer } from '../planKarari.js';
import { useIslemDialog } from './IslemDialog.jsx';
import { BELGE_TURU, ONAY_DURUMU, boyutYaz, donemAdi, tarihYaz } from '../etiketler.js';

// Koordinatörün onay kuyruğu: ders seçimleri, dönem ders kayıtları, dönem sonu notları, belgeler
// ve katalog dışı ders talepleri. Bölüm başkanı listeyi görür ama düğmeleri görmez.
export default function OnayBekleyenler({ onaylayabilir = false, degisti = () => {} }) {
  const [kuyruk, setKuyruk] = useState({ bekleyenler: [], denemeler: [], notlar: [], talepler: [], sartliHarfler: [] });
  const [belgeler, setBelgeler] = useState([]);
  const [hata, setHata] = useState('');
  const [yuklendi, setYuklendi] = useState(false); // yüklenmeden 'kayıt yok' yazılmasın
  const [islemAc, islemPenceresi] = useIslemDialog();

  function yukle() {
    api('/onay-bekleyenler').then((v) => { setKuyruk(v); setYuklendi(true); }).catch((e) => setHata(e.message));
    api('/onay-bekleyen-belgeler').then((v) => setBelgeler(v.belgeler)).catch((e) => setHata(e.message));
  }
  useEffect(() => { yukle(); }, []);

  async function karar(kaynak, id, tur, sartliHarf) {
    setHata('');
    try {
      await kararVer(islemAc, kaynak, id, tur, () => { yukle(); degisti(); }, sartliHarf);
    } catch (e) {
      setHata(e.message);
    }
  }

  const ogrenciBaglantisi = (o) => (
    <Link component={RouterLink} to={`/ogrenci-karti/${o.id}`}>{o.ogrenciNo} {o.adSoyad}</Link>
  );
  const dugmeler = (kaynak, id, sartliHarf) => onaylayabilir && (
    <TableCell sx={{ whiteSpace: 'nowrap' }}>
      <Button size="small" color="success" onClick={() => karar(kaynak, id, 'ONAYLA', sartliHarf)}>Onayla</Button>
      <Button size="small" color="error" onClick={() => karar(kaynak, id, 'REDDET')}>Reddet</Button>
    </TableCell>
  );
  // Bir bölüm: başlık, sütun adları ve satırlar
  const bolum = (baslik, sutunlar, satirlar, aciklama) => satirlar.length > 0 && (
    <Box sx={{ mb: 1 }}>
      <Typography variant="subtitle2" sx={{ px: 2, pt: 1 }}>{baslik} ({satirlar.length})</Typography>
      {aciklama && <Typography variant="caption" color="text.secondary" sx={{ px: 2 }}>{aciklama}</Typography>}
      <Box sx={{ overflowX: 'auto' }}>
        <Table size="small" sx={{ minWidth: 560 }}>
          <TableHead>
            <TableRow>
              {sutunlar.map((s) => <TableCell key={s}>{s}</TableCell>)}
              {onaylayabilir && <TableCell />}
            </TableRow>
          </TableHead>
          <TableBody>{satirlar}</TableBody>
        </Table>
      </Box>
    </Box>
  );

  const { bekleyenler, denemeler, notlar, talepler } = kuyruk;
  const bos = !bekleyenler.length && !denemeler.length && !notlar.length && !talepler.length && !belgeler.length;

  // Kayıtlar öğrenciye göre gruplanır: her öğrencinin bekleyen işleri kendi kutusunda görünür.
  const ogrencisi = {
    bekleyenler: (b) => b.ogrenci, denemeler: (d) => d.planDersi.ogrenci, notlar: (n) => n.deneme.planDersi.ogrenci,
    belgeler: (b) => b.ogrenci, talepler: (t) => t.ogrenci,
  };
  const gruplar = new Map();
  for (const [tur, liste] of Object.entries({ bekleyenler, denemeler, notlar, belgeler, talepler })) {
    for (const kayit of liste) {
      const o = ogrencisi[tur](kayit);
      if (!gruplar.has(o.id)) gruplar.set(o.id, { ogrenci: o, bekleyenler: [], denemeler: [], notlar: [], belgeler: [], talepler: [] });
      gruplar.get(o.id)[tur].push(kayit);
    }
  }

  return (
    <TableContainer component={Paper}>
      <Typography variant="h6" sx={{ p: 2 }}>Onay Bekleyenler</Typography>
      {hata && <Alert severity="error" sx={{ mx: 2, mb: 2 }} onClose={() => setHata('')}>{hata}</Alert>}
      {yuklendi && bos && <Alert severity="success" sx={{ m: 2 }}>Onay bekleyen kayıt yok.</Alert>}

      {[...gruplar.values()].map((g) => (
        <Box key={g.ogrenci.id} sx={{ mx: 2, mb: 2, border: 1, borderColor: 'divider', borderRadius: 2, overflow: 'hidden' }}>
          <Typography variant="subtitle1" sx={{ px: 2, py: 1, bgcolor: 'grey.100', fontWeight: 600 }}>
            {ogrenciBaglantisi(g.ogrenci)}
            <Typography component="span" variant="body2" color="text.secondary">
              {' · '}{g.bekleyenler.length + g.denemeler.length + g.notlar.length + g.belgeler.length + g.talepler.length} kayıt
            </Typography>
          </Typography>
          {ogrenciBolumleri(g)}
        </Box>
      ))}
      {islemPenceresi}
    </TableContainer>
  );

  // Bir öğrencinin bekleyen işleri (öğrenci sütunu yok; başlıkta yazıyor)
  function ogrenciBolumleri({ bekleyenler, denemeler, notlar, belgeler, talepler }) {
    return (
      <>
      {bolum('Ders seçimleri', ['Tarih', 'Ders', 'AKTS'], bekleyenler.map((b) => (
        <TableRow key={b.id}>
          <TableCell>{tarihYaz(b.olusturma)}</TableCell>
          <TableCell>{b.ders.kod} {b.ders.ad}</TableCell>
          <TableCell>{b.ders.akts}</TableCell>
          {dugmeler('/plan', b.id)}
        </TableRow>
      )))}

      {bolum('Dönem ders kayıtları', ['Tarih', 'Ders', 'Dönem'], denemeler.map((d) => (
        <TableRow key={d.id}>
          <TableCell>{tarihYaz(d.olusturma)}</TableCell>
          <TableCell>{d.planDersi.ders.kod} {d.planDersi.ders.ad}</TableCell>
          <TableCell>{donemAdi(d.alinanDonem)}</TableCell>
          {dugmeler('/denemeler', d.id)}
        </TableRow>
      )))}

      {bolum('Dönem sonu notları', ['Tarih', 'Ders', 'Dönem', 'Not', 'Transkript'], notlar.map((n) => (
        <TableRow key={n.id}>
          <TableCell>{tarihYaz(n.olusturma)}</TableCell>
          <TableCell>{n.deneme.planDersi.ders.kod} {n.deneme.planDersi.ders.ad}</TableCell>
          <TableCell>{donemAdi(n.deneme.alinanDonem)}</TableCell>
          <TableCell><b>{n.harfNotu}</b></TableCell>
          <TableCell>
            <Link href={`/api/belgeler/${n.transkriptBelge.id}/dosya`}>{n.transkriptBelge.orijinalAd}</Link>
            {' '}({ONAY_DURUMU[n.transkriptBelge.onayDurumu].etiket})
          </TableCell>
          {dugmeler('/not-girisleri', n.id, kuyruk.sartliHarfler.includes(n.harfNotu) ? n.harfNotu : null)}
        </TableRow>
      )), 'Notu transkriptle karşılaştırıp onaylayın; onaylanan not ders denemesine yazılır.')}

      {bolum('Belgeler', ['Tarih', 'Belge', 'Dosya'], belgeler.map((b) => (
        <TableRow key={b.id}>
          <TableCell>{tarihYaz(b.olusturma)}</TableCell>
          <TableCell>{BELGE_TURU[b.tur]} (sürüm {b.surumNo})</TableCell>
          <TableCell>
            <Link href={`/api/belgeler/${b.id}/dosya`}>{b.orijinalAd}</Link> ({boyutYaz(b.boyut)})
          </TableCell>
          {dugmeler('/belgeler', b.id)}
        </TableRow>
      )))}

      {bolum('Katalog dışı ders talepleri', ['Tarih', 'İstenen ders', 'Açıklama'], talepler.map((t) => (
        <TableRow key={t.id}>
          <TableCell>{tarihYaz(t.olusturma)}</TableCell>
          <TableCell>{t.dersKodu} {t.dersAdi}</TableCell>
          <TableCell>{t.aciklama}</TableCell>
          {onaylayabilir && (
            <TableCell><Button size="small" component={RouterLink} to="/katalog">Yanıtla</Button></TableCell>
          )}
        </TableRow>
      )))}
      </>
    );
  }
}
