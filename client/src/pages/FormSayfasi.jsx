import { useEffect, useState } from 'react';
import { useParams, useSearchParams } from 'react-router';
import { Alert, Box, Button } from '@mui/material';
import { useOturum } from '../auth/Oturum.jsx';
import { api } from '../api.js';
import { DONEM } from '../etiketler.js';

// Resmî formların sistemdeki verilerle doldurulmuş yazdırılabilir hali. Öğrenci formu yazdırıp imzalar
// ve "Belge Yükle" ile sisteme yükler. Form şablonları: docs/belgeler/04-FORM01 ve 06-Yandal-Formlari.
// ÇAP ve yandal programı Bilgisayar Mühendisliği'ndedir (FORM01 şablonunda fakülte yazılı).
const PROGRAM_FAKULTESI = 'Teknoloji Fakültesi';
const PROGRAM_BOLUMU = 'Bilgisayar Mühendisliği';
const BOS = '……………………………';

const FORMLAR = {
  form01: { baslik: 'ÇİFT ANADAL DERS KAYIT FORMU', program: 'CAP', donemli: true, satir: 10 },
  'yandal-protokol': { baslik: 'YAN DAL KABUL ve DERS PROTOKOL FORMU', program: 'YDP', donemli: false, satir: 10 },
  'yandal-kayit': { baslik: 'YAN DAL DERS KAYIT FORMU', program: 'YDP', donemli: true, satir: 6 },
};

export default function FormSayfasi() {
  const { form } = useParams();
  const [parametre] = useSearchParams();
  const { kullanici } = useOturum();
  const [kart, setKart] = useState(null);
  const [donemler, setDonemler] = useState([]);
  const [hata, setHata] = useState('');
  const tanim = FORMLAR[form];

  useEffect(() => {
    const yol = kullanici.rol === 'OGRENCI' ? '/kartim' : `/ogrenciler/${parametre.get('ogrenci')}/kart`;
    api(yol).then((v) => setKart(v.kart)).catch((e) => setHata(e.message));
    api('/donemler').then((v) => setDonemler(v.donemler)).catch((e) => setHata(e.message));
  }, [kullanici.rol, parametre]);

  if (!tanim) return <Alert severity="error" sx={{ m: 3 }}>Form bulunamadı.</Alert>;
  if (hata) return <Alert severity="error" sx={{ m: 3 }}>{hata}</Alert>;
  if (!kart) return null;
  if (kart.programTuru !== tanim.program) return <Alert severity="error" sx={{ m: 3 }}>Bu form öğrencinin programına uygun değil.</Alert>;

  // Dönemlik formlarda o dönem alınan (onaylı veya onay bekleyen) dersler, protokol formunda ders planı
  const etkin = (onay) => ['ONAY_BEKLIYOR', 'ONAYLANDI'].includes(onay);
  const donem = tanim.donemli ? donemler.find((d) => d.id === parametre.get('donem')) ?? null : null;
  const dersler = tanim.donemli
    ? kart.planDersleri.filter((p) => p.denemeler.some((d) => d.alinanDonem.id === donem?.id && etkin(d.onayDurumu))).map((p) => p.ders)
    : kart.planDersleri.filter((p) => etkin(p.onayDurumu) && p.durum !== 'CIKARILDI').map((p) => p.ders);
  const satirlar = [...dersler, ...Array(Math.max(tanim.satir - dersler.length, 0)).fill(null)];
  const bugun = new Date().toLocaleDateString('tr-TR');

  return (
    <Box sx={{ bgcolor: 'grey.200', minHeight: '100vh', py: 3, '@media print': { bgcolor: 'white', py: 0 } }}>
      <Box sx={{ textAlign: 'center', mb: 2, '@media print': { display: 'none' } }}>
        <Button variant="contained" onClick={() => window.print()}>Yazdır</Button>
        <Button sx={{ ml: 1 }} onClick={() => window.close()}>Kapat</Button>
        {tanim.donemli && dersler.length === 0 && (
          <Alert severity="warning" sx={{ maxWidth: 600, mx: 'auto', mt: 2 }}>
            Bu dönem için girilmiş ders yok. Önce dersler "Bu dönem alıyorum" ile girilmeli.
          </Alert>
        )}
      </Box>
      <Box sx={sayfa}>
        <table style={tablo}>
          <tbody>
            <tr>
              <td colSpan={3} style={{ ...hucre, textAlign: 'center', fontWeight: 700, fontSize: 15 }}>
                SELÇUK ÜNİVERSİTESİ<br />{tanim.baslik}
              </td>
            </tr>
            <tr>
              <td colSpan={3} style={hucre}>
                <div><b>{form === 'form01' ? 'Çift Anadal Öğrenci No’su' : 'Öğrenci No'}:</b> {form === 'form01' ? (kart.capOgrenciNo ?? kart.ogrenciNo) : kart.ogrenciNo}</div>
                <div><b>Adı Soyadı:</b> {kart.adSoyad}</div>
                <div style={{ display: 'flex', gap: 24, marginTop: 8 }}>
                  <div style={{ flex: 1 }}>
                    <b><u>{form === 'form01' ? 'ANADAL' : 'ANA DAL'}</u></b>
                    <div>Fakültesi: {BOS}</div>
                    <div>Bölümü/Anabilim Dalı: {kart.anadalBolum.ad}</div>
                  </div>
                  <div style={{ flex: 1 }}>
                    <b><u>{form === 'form01' ? 'ÇİFT ANADAL' : 'YAN DAL'}</u></b>
                    <div>Fakültesi: {PROGRAM_FAKULTESI}</div>
                    <div>Bölümü/Anabilim Dalı: {PROGRAM_BOLUMU}</div>
                    {form !== 'form01' && <div>Programı: {PROGRAM_BOLUMU}</div>}
                    {form === 'yandal-kayit' && <div>Yarıyıl: {donem ? `${donem.akademikYil} ${DONEM[donem.tur]}` : BOS}</div>}
                  </div>
                </div>
                {form === 'form01' && (
                  <div style={{ display: 'flex', gap: 24, marginTop: 8 }}>
                    <div style={{ flex: 1 }}><b>Tarih:</b> {bugun}</div>
                    <div style={{ flex: 1 }}>
                      <b>Öğretim Yılı ve Dönemi:</b> {donem?.akademikYil ?? '20…-20…'}{' '}
                      Güz: {donem?.tur === 'GUZ' ? '☒' : '☐'} Bahar: {donem?.tur === 'BAHAR' ? '☒' : '☐'}
                    </div>
                  </div>
                )}
              </td>
            </tr>
            {form === 'yandal-protokol' && (
              <tr><td colSpan={3} style={{ ...hucre, textAlign: 'center', fontWeight: 700 }}>ÖĞRENCİNİN YAN DAL PROGRAMINDA ALACAĞI DERSLER</td></tr>
            )}
            <tr>
              <th style={{ ...hucre, width: '25%', textAlign: 'left' }}>Ders Kodu</th>
              <th style={{ ...hucre, width: '12%' }}>{form === 'form01' ? 'Kredisi (AKTS)' : 'Kredisi'}</th>
              <th style={{ ...hucre, textAlign: 'left' }}>Ders Adı</th>
            </tr>
            {satirlar.map((d, i) => (
              <tr key={d ? d.id : `bos-${i}`} style={{ height: 24 }}>
                <td style={hucre}>{d?.kod}</td>
                <td style={{ ...hucre, textAlign: 'center' }}>{d?.akts}</td>
                <td style={hucre}>{d?.ad}</td>
              </tr>
            ))}
            <tr>
              <td colSpan={3} style={{ ...hucre, padding: '12px 8px 24px' }}>
                <Imzalar form={form} />
              </td>
            </tr>
          </tbody>
        </table>
        <div style={{ fontSize: 12, marginTop: 10 }}>
          <b>Not:</b> {NOTLAR[form]}
        </div>
        <div style={{ fontSize: 10, marginTop: 16, color: '#666' }}>
          Bu form ÇAP ve Yandal Takip Sistemi'nden {bugun} tarihinde oluşturuldu. İmzalandıktan sonra sisteme yüklenir.
        </div>
      </Box>
    </Box>
  );
}

// İmza alanları (şablonlardaki sırayla)
function Imzalar({ form }) {
  const satirlar = {
    form01: [['Öğrenci', 'Anadal Danışmanı', 'Çift Anadal Koordinatörü']],
    'yandal-protokol': [['Öğrenci', 'Ana Dal Danışmanı', 'Ana Dal Bölüm/Ana Bilim Dalı Başkanı'], ['Yan Dal Koordinatörü', 'Yan Dal Bölüm/Ana Bilim Dalı Başkanı']],
    'yandal-kayit': [['Öğrenci', 'Ana Dal Danışmanı', 'Yan Dal Koordinatörü']],
  }[form];
  return (
    <>
      {satirlar.map((satir) => (
        <div key={satir[0]} style={{ display: 'flex', justifyContent: 'space-around', textAlign: 'center', marginBottom: 28 }}>
          {satir.map((kim) => (
            <div key={kim} style={{ flex: 1 }}>
              <b>{kim}</b>
              <div style={{ marginTop: 40 }}><b>İmza</b></div>
            </div>
          ))}
        </div>
      ))}
      {form !== 'form01' && <div style={{ textAlign: 'center' }}><b>Tarih</b></div>}
    </>
  );
}

const NOTLAR = {
  form01: 'Bu form üç nüsha olarak düzenlenecek; bir tanesi öğrenci, bir tanesi çift anadal programının bulunduğu fakülte öğrenci işleri, bir tanesi de çift anadal koordinatörlüğü tarafından saklanacaktır.',
  'yandal-protokol': 'Bu form dört nüsha olarak düzenlenecek; bir tanesi öğrenci, bir tanesi ana dal danışmanı, bir tanesi yan dal koordinatörü, bir tanesi de yan dal bölüm/ana bilim dalı başkanlığı tarafından saklanacaktır.',
  'yandal-kayit': 'Bu form üç nüsha olarak düzenlenecek; bir tanesi öğrenci, bir tanesi yan dal programının bulunduğu fakülte öğrenci işleri, bir tanesi de yan dal koordinatörlüğü tarafından saklanacaktır.',
};

const sayfa = {
  width: '210mm', minHeight: '297mm', mx: 'auto', bgcolor: 'white', p: '15mm', boxShadow: 2,
  fontFamily: '"Times New Roman", serif', fontSize: 13, color: 'black',
  '@media print': { boxShadow: 'none', p: 0, width: 'auto', minHeight: 0 },
};
const tablo = { width: '100%', borderCollapse: 'collapse' };
const hucre = { border: '1px solid black', padding: '4px 8px', verticalAlign: 'top' };
