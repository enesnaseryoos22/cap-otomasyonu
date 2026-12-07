import { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router';
import { Alert, Button, LinearProgress, Stack } from '@mui/material';
import AnaDuzen from '../components/AnaDuzen.jsx';
import OgrenciKarti from '../components/OgrenciKarti.jsx';
import KatalogDialog from '../components/KatalogDialog.jsx';
import BelgeYukleDialog from '../components/BelgeYukleDialog.jsx';
import Mesajlar from '../components/Mesajlar.jsx';
import KoordinatorNotlari from '../components/KoordinatorNotlari.jsx';
import GecmisDersDugmesi from '../components/GecmisDersDugmesi.jsx';
import { useIslemDialog } from '../components/IslemDialog.jsx';
import { useOturum } from '../auth/Oturum.jsx';
import { api } from '../api.js';

// Koordinatör ve bölüm başkanının açtığı öğrenci kartı. İşlem düğmeleri yalnız koordinatörde.
export default function KartSayfasi() {
  const { id } = useParams();
  const { kullanici } = useOturum();
  const navigate = useNavigate();
  const [kart, setKart] = useState(null);
  const [hata, setHata] = useState('');
  const [katalogAcik, setKatalogAcik] = useState(false);
  const [belgeAcik, setBelgeAcik] = useState(false);
  const [islemAc, islemPenceresi] = useIslemDialog();
  const koordinator = kullanici.rol === 'KOORDINATOR';

  const yukle = () => api(`/ogrenciler/${id}/kart`).then((v) => setKart(v.kart)).catch((e) => setHata(e.message));
  useEffect(() => { yukle(); }, [id]);

  const geri = <Button sx={{ mb: 2 }} onClick={() => navigate(-1)}>← Geri</Button>;
  if (hata) return <AnaDuzen baslik="Öğrenci Kartı">{geri}<Alert severity="error">{hata}</Alert></AnaDuzen>;
  if (!kart) return <AnaDuzen baslik="Öğrenci Kartı"><LinearProgress /></AnaDuzen>;

  const plandakiKodlar = new Set(kart.planDersleri
    .filter((p) => ['ONAY_BEKLIYOR', 'ONAYLANDI'].includes(p.onayDurumu) && p.durum !== 'CIKARILDI')
    .map((p) => p.ders.kod));

  // Koordinatör listeye ders ekler: gerekçe zorunlu, kayıt doğrudan onaylıdır
  const dersEkle = (d) => islemAc({
    baslik: `Ders ekle: ${d.kod} ${d.ad}`,
    aciklama: 'Ders öğrencinin listesine onaylı olarak eklenir; gerekçe ve tarih kaydedilir.',
    alanlar: [{ ad: 'gerekce', etiket: 'Gerekçe', tur: 'metin' }],
    dugme: 'Ekle',
    gonder: async ({ gerekce }) => {
      await api(`/ogrenciler/${kart.id}/plan`, { method: 'POST', govde: { dersId: d.id, gerekce } });
      setKatalogAcik(false);
      yukle();
    },
  });

  return (
    <AnaDuzen baslik="Öğrenci Kartı">
      {geri}
      <OgrenciKarti
        kart={kart}
        rol={kullanici.rol}
        yenile={yukle}
        ustDugme={koordinator && (
          <Stack direction="row" spacing={1} sx={{ alignItems: 'center' }}>
            <Button variant="contained" onClick={() => setKatalogAcik(true)}>Ders Ekle</Button>
            <GecmisDersDugmesi ogrenciId={kart.id} islemAc={islemAc} yenile={yukle} />
          </Stack>
        )}
        belgeDugmesi={koordinator && <Button variant="contained" onClick={() => setBelgeAcik(true)}>Belge Yükle</Button>}
      />
      {koordinator && <KoordinatorNotlari ogrenciId={kart.id} islemAc={islemAc} />}
      <Mesajlar rol={kullanici.rol} ogrenciId={kart.id} />
      {koordinator && (
        <KatalogDialog
          acik={katalogAcik} kapat={() => setKatalogAcik(false)} sec={dersEkle} plandakiKodlar={plandakiKodlar}
          baslik={`Ders ekle: ${kart.adSoyad}`}
        />
      )}
      {koordinator && (
        <BelgeYukleDialog acik={belgeAcik} kapat={() => setBelgeAcik(false)} ogrenciId={kart.id} yuklendi={() => { setBelgeAcik(false); yukle(); }} />
      )}
      {islemPenceresi}
    </AnaDuzen>
  );
}
