import { createContext, useContext, useEffect, useState } from 'react';
import { Navigate } from 'react-router';
import { Box, CircularProgress } from '@mui/material';
import { api } from '../api.js';
import HataSayfasi from '../pages/HataSayfasi.jsx';

const OturumContext = createContext(null);

// Giriş yapan kullanıcıyı tüm sayfalara sağlar.
export function OturumSaglayici({ children }) {
  const [kullanici, setKullanici] = useState(null);
  const [yukleniyor, setYukleniyor] = useState(true);

  useEffect(() => {
    api('/kimlik/ben')
      .then((v) => setKullanici(v.kullanici))
      .catch(() => setKullanici(null))
      .finally(() => setYukleniyor(false));
  }, []);

  async function girisYap(eposta, sifre) {
    const v = await api('/kimlik/giris', { method: 'POST', govde: { eposta, sifre } });
    setKullanici(v.kullanici);
    return v.kullanici;
  }

  async function cikisYap() {
    // Sunucuya ulaşılamasa da tarayıcıdaki oturum kapatılır
    await api('/kimlik/cikis', { method: 'POST' }).catch(() => {});
    setKullanici(null);
  }

  // Şifre değişince sunucunun döndürdüğü güncel kullanıcı bilgisi
  const oturumuGuncelle = (k) => setKullanici(k);

  return (
    <OturumContext.Provider value={{ kullanici, yukleniyor, girisYap, cikisYap, oturumuGuncelle }}>
      {children}
    </OturumContext.Provider>
  );
}

export const useOturum = () => useContext(OturumContext);

export const ROL_SAYFASI = {
  KOORDINATOR: '/koordinator',
  OGRENCI: '/ogrenci',
  BOLUM_BASKANI: '/bolum-baskani',
};

const Yukleniyor = () => (
  <Box sx={{ display: 'flex', justifyContent: 'center', mt: 10 }}>
    <CircularProgress />
  </Box>
);

// Sayfayı yalnız izin verilen role (veya rollere) gösterir; diğer rollere "Erişim yok" sayfası gösterilir.
// Geçici şifreyle giren kullanıcı önce şifre değiştirme sayfasına gönderilir.
// (Asıl yetki kontrolü sunucudadır; bu yalnız kullanıcıyı doğru sayfaya götürür.)
// rol verilmezse giriş yapmış her kullanıcıya açıktır.
export function RolKorumasi({ rol, children }) {
  const { kullanici, yukleniyor } = useOturum();
  if (yukleniyor) return <Yukleniyor />;
  if (!kullanici) return <Navigate to="/giris" replace />;
  if (kullanici.sifreDegistirmeli) return <Navigate to="/sifre-degistir" replace />;
  if (rol && ![].concat(rol).includes(kullanici.rol)) return <HataSayfasi kod={403} />;
  return children;
}

// Giriş yapmamış kullanıcı giriş sayfasına, giriş yapmış kullanıcı 404 sayfasına gider
export function BilinmeyenSayfa() {
  const { kullanici, yukleniyor } = useOturum();
  if (yukleniyor) return <Yukleniyor />;
  if (!kullanici) return <Navigate to="/giris" replace />;
  return <HataSayfasi kod={404} />;
}
