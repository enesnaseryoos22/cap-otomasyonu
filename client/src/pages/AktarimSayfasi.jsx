import { useState } from 'react';
import { useNavigate } from 'react-router';
import {
  Alert, Box, Button, Chip, Paper, Stack, Table, TableBody, TableCell, TableHead, TableRow, Typography,
} from '@mui/material';
import AnaDuzen from '../components/AnaDuzen.jsx';
import { api, formVerisi } from '../api.js';

// Sütunlar ve örnek dosyalar. Örnekler sentetiktir; Excel'de açılıp doldurulabilir.
const AKTARIMLAR = [
  {
    baslik: '1. Öğrenci Listesi',
    yol: '/aktarim/ogrenciler',
    dosyaAdi: 'ornek-ogrenci-listesi.csv',
    aciklama: 'Sistemde olmayan öğrenciler eklenir. Öğrenci numarası zaten kayıtlıysa satır atlanır (bilgileri değiştirilmez). Hesaplar sonra öğrenci listesinden açılır.',
    sutunlar: [
      ['Öğrenci No', 'Anadal öğrenci numarası (benzersiz)', '214309901'],
      ['Ad Soyad', '', 'Deniz Örnek'],
      ['E-posta', 'Okul e-postası', 'deniz.ornek@ornek.edu.tr'],
      ['Program', 'ÇAP veya Yandal', 'ÇAP'],
      ['Anadal Bölüm', 'Bölüm kodu', 'EEM'],
      ['Kabul Dönemi', 'Yıl ve dönem', '2023-2024 Güz'],
      ['ÇAP No', 'İsteğe bağlı', ''],
    ],
    ornek: [
      'Öğrenci No;Ad Soyad;E-posta;Program;Anadal Bölüm;Kabul Dönemi;ÇAP No',
      '214309901;Deniz Örnek;deniz.ornek@ornek.edu.tr;ÇAP;EEM;2023-2024 Güz;',
      '214309902;Can Deneme;can.deneme@ornek.edu.tr;Yandal;MAK;2024-2025 Bahar;',
    ],
  },
  {
    baslik: '2. Geçmiş Dersler ve Notlar',
    yol: '/aktarim/dersler',
    dosyaAdi: 'ornek-gecmis-dersler.csv',
    aciklama: 'Öğrencilerin önceki dönemlerde aldığı dersler ve notları. Ders planda yoksa eklenir; kayıtlar onaylı girilir ve onay kuyruğuna düşmez. Aynı ders ve dönem zaten girilmişse satır atlanır. Önce öğrenci listesini aktarın.',
    sutunlar: [
      ['Öğrenci No', 'Sistemde kayıtlı olmalı', '214309901'],
      ['Ders Kodu', 'Katalogdaki kod', '3301156'],
      ['Dönem', 'Dersin alındığı dönem (muafta boş)', '2023-2024 Güz'],
      ['Harf Notu', 'AA…FF; boş: not yok (devam ediyor); MUAF: muaf', 'BA'],
      ['Sonuç', 'İsteğe bağlı. Yalnız şartlı geçer notunda (DC) transkriptteki sonuç: Geçti / Kaldı', 'Geçti'],
    ],
    ornek: [
      'Öğrenci No;Ders Kodu;Dönem;Harf Notu;Sonuç',
      '214309901;3301156;2023-2024 Güz;BA;',
      '214309901;3301351;2023-2024 Bahar;FF;',
      '214309901;3301351;2024-2025 Bahar;CB;',
      '214309901;3301353;2024-2025 Güz;DC;Geçti',
      '214309901;3301352;;MUAF;',
    ],
  },
];

const DURUM = {
  TAMAM: { etiket: (uygulandi) => (uygulandi ? 'Eklendi' : 'Eklenecek'), renk: 'success' },
  ATLANDI: { etiket: (uygulandi) => (uygulandi ? 'Atlandı' : 'Atlanacak'), renk: 'default' },
  HATA: { etiket: () => 'Hata', renk: 'error' },
};

// Örnek dosyayı indirir. Başındaki BOM, Excel'in Türkçe karakterleri doğru açması içindir.
function ornekIndir(a) {
  const blob = new Blob([`﻿${a.ornek.join('\r\n')}\r\n`], { type: 'text/csv;charset=utf-8' });
  const baglanti = document.createElement('a');
  baglanti.href = URL.createObjectURL(blob);
  baglanti.download = a.dosyaAdi;
  baglanti.click();
  URL.revokeObjectURL(baglanti.href);
}

// Koordinatör mevcut öğrencilerin verisini CSV ile toplu aktarır.
// Dosya seçilince önizleme yapılır (hiçbir şey yazılmaz); hata yoksa "İçe Aktar" ile yazılır.
export default function AktarimSayfasi() {
  const navigate = useNavigate();
  return (
    <AnaDuzen baslik="Veri Aktarımı (CSV)">
      <Button sx={{ mb: 2 }} onClick={() => navigate(-1)}>← Geri</Button>
      <Alert severity="info" sx={{ mb: 3 }}>
        Excel'de doldurduğunuz listeyi "CSV" olarak kaydedip yükleyin (ayırıcı noktalı virgül veya virgül olabilir).
        Önce önizleme gösterilir. Bir satırda bile hata varsa hiçbir satır yazılmaz; dosyayı düzeltip yeniden yükleyin.
        Aynı dosyayı iki kez yüklemek kayıtları çoğaltmaz.
      </Alert>
      <Stack spacing={3}>
        {AKTARIMLAR.map((a) => <AktarimKarti key={a.yol} aktarim={a} />)}
      </Stack>
    </AnaDuzen>
  );
}

function AktarimKarti({ aktarim }) {
  const [dosya, setDosya] = useState(null);
  const [sonuc, setSonuc] = useState(null);
  const [hata, setHata] = useState('');
  const [bekliyor, setBekliyor] = useState(false);

  async function gonder(secilen, uygula) {
    setHata('');
    setBekliyor(true);
    try {
      setSonuc(await api(aktarim.yol, { method: 'POST', govde: formVerisi({ dosya: secilen, uygula: String(uygula) }) }));
    } catch (e) {
      setSonuc(null);
      setHata(e.message);
    } finally {
      setBekliyor(false);
    }
  }

  function sec(e) {
    const secilen = e.target.files[0];
    e.target.value = ''; // aynı dosya düzeltilip yeniden seçilebilsin
    if (!secilen) return;
    setDosya(secilen);
    gonder(secilen, false);
  }

  const ozet = sonuc?.ozet;
  return (
    <Paper sx={{ p: 2 }}>
      <Typography variant="h6">{aktarim.baslik}</Typography>
      <Typography variant="body2" color="text.secondary" sx={{ mb: 1 }}>{aktarim.aciklama}</Typography>
      <Box sx={{ overflowX: 'auto' }}>
        <Table size="small" sx={{ mb: 2 }}>
          <TableHead>
            <TableRow><TableCell>Sütun</TableCell><TableCell>Açıklama</TableCell><TableCell>Örnek</TableCell></TableRow>
          </TableHead>
          <TableBody>
            {aktarim.sutunlar.map(([ad, aciklama, ornek]) => (
              <TableRow key={ad}><TableCell>{ad}</TableCell><TableCell>{aciklama}</TableCell><TableCell>{ornek}</TableCell></TableRow>
            ))}
          </TableBody>
        </Table>
      </Box>
      <Stack direction="row" spacing={1} sx={{ alignItems: 'center', flexWrap: 'wrap' }}>
        <Button onClick={() => ornekIndir(aktarim)}>Örnek Dosya İndir</Button>
        <Button variant="outlined" component="label" disabled={bekliyor}>
          CSV Dosyası Seç
          <input hidden type="file" accept=".csv,.txt" onChange={sec} />
        </Button>
        {dosya && <Typography variant="body2">{dosya.name}</Typography>}
        {bekliyor && <Typography variant="body2" color="text.secondary">İşleniyor…</Typography>}
      </Stack>

      {hata && <Alert severity="error" sx={{ mt: 2 }}>{hata}</Alert>}
      {ozet && (
        <Box sx={{ mt: 2 }}>
          {sonuc.uygulandi ? (
            <Alert severity="success">Aktarım tamamlandı: {ozet.tamam} kayıt eklendi, {ozet.atlandi} satır zaten kayıtlı olduğu için atlandı.</Alert>
          ) : ozet.hata > 0 ? (
            <Alert severity="error">{ozet.hata} satırda hata var; hiçbir satır yazılmadı. Dosyayı düzeltip yeniden seçin.</Alert>
          ) : (
            <Alert
              severity="info"
              action={ozet.tamam > 0 && <Button color="inherit" variant="outlined" disabled={bekliyor} onClick={() => gonder(dosya, true)}>İçe Aktar</Button>}
            >
              Önizleme: {ozet.tamam} kayıt eklenecek, {ozet.atlandi} satır atlanacak. Henüz hiçbir şey yazılmadı.
            </Alert>
          )}
          <Box sx={{ maxHeight: 360, overflowY: 'auto', mt: 1 }}>
            <Table size="small" stickyHeader>
              <TableHead>
                <TableRow><TableCell>Satır</TableCell><TableCell>Durum</TableCell><TableCell>Açıklama</TableCell></TableRow>
              </TableHead>
              <TableBody>
                {sonuc.satirlar.map((s) => (
                  <TableRow key={s.satir} sx={s.durum === 'HATA' ? { bgcolor: '#fdecea' } : undefined}>
                    <TableCell>{s.satir}</TableCell>
                    <TableCell><Chip size="small" label={DURUM[s.durum].etiket(sonuc.uygulandi)} color={DURUM[s.durum].renk} /></TableCell>
                    <TableCell>{s.mesaj}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </Box>
        </Box>
      )}
    </Paper>
  );
}
