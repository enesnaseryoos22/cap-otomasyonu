import { useState } from 'react';
import {
  Alert, Button, Checkbox, Dialog, DialogActions, DialogContent, DialogTitle, FormControlLabel, MenuItem, Stack,
  TextField, Typography,
} from '@mui/material';

// Tek pencerede kısa bir işlem formu: gerekçe, dönem, harf notu gibi alanlar.
// Kullanım:
//   const [islemAc, islemPenceresi] = useIslemDialog();
//   islemAc({ baslik, aciklama, alanlar: [{ ad: 'gerekce', etiket: 'Gerekçe', tur: 'metin' }], gonder: async (d) => {...} });
//   ... return <>{islemPenceresi}</>
// Alan türleri: metin (çok satırlı), satir (tek satır), tarih, secim (secenekler: [{ deger, etiket }]), onay (işaret kutusu),
// dosya (tek dosya; değeri File ya da null).
// goster: (degerler) => boolean verilirse alan yalnız gerektiğinde görünür (ör. şartlı harf notunda sonuç); gizli alan gönderilmez.
// gonder hata fırlatırsa mesaj pencerede gösterilir; başarılıysa pencere kapanır.
export function useIslemDialog() {
  const [istek, setIstek] = useState(null);
  const ac = (yeni) => setIstek({ ...yeni, anahtar: Date.now() });
  const pencere = istek && <IslemDialog key={istek.anahtar} istek={istek} kapat={() => setIstek(null)} />;
  return [ac, pencere];
}

function IslemDialog({ istek, kapat }) {
  const { baslik, aciklama, alanlar = [], gonder, dugme = 'Kaydet', renk = 'primary' } = istek;
  const [degerler, setDegerler] = useState(() => Object.fromEntries(alanlar.map((a) => [a.ad, a.baslangic ?? (a.tur === 'onay' ? false : a.tur === 'dosya' ? null : '')])));
  const [hata, setHata] = useState('');
  const [gonderiliyor, setGonderiliyor] = useState(false);
  const gorunen = alanlar.filter((a) => !a.goster || a.goster(degerler));
  const degistir = (ad, deger) => setDegerler((d) => ({ ...d, [ad]: deger }));

  async function kaydet(e) {
    e.preventDefault();
    setHata('');
    const eksik = gorunen.find((a) => a.zorunlu !== false && a.tur !== 'onay' && (a.tur === 'dosya' ? !degerler[a.ad] : !String(degerler[a.ad]).trim()));
    if (eksik) return setHata(`${eksik.etiket} boş bırakılamaz.`);
    setGonderiliyor(true);
    try {
      await gonder({ ...degerler, ...Object.fromEntries(alanlar.filter((a) => !gorunen.includes(a)).map((a) => [a.ad, undefined])) });
      kapat();
    } catch (err) {
      setHata(err.message);
    } finally {
      setGonderiliyor(false);
    }
  }


  return (
    <Dialog open onClose={kapat} fullWidth maxWidth="sm">
      <DialogTitle>{baslik}</DialogTitle>
      <DialogContent>
        <Stack component="form" id="islem-formu" onSubmit={kaydet} spacing={2} sx={{ mt: 1 }}>
          {aciklama && <Typography variant="body2" color="text.secondary">{aciklama}</Typography>}
          {hata && <Alert severity="error">{hata}</Alert>}
          {gorunen.map((a) => {
            if (a.tur === 'onay') {
              return (
                <FormControlLabel
                  key={a.ad}
                  control={<Checkbox checked={degerler[a.ad]} onChange={(e) => degistir(a.ad, e.target.checked)} />}
                  label={a.etiket}
                />
              );
            }
            if (a.tur === 'dosya') {
              return (
                <Stack key={a.ad} direction="row" spacing={1} sx={{ alignItems: 'center' }}>
                  <Button variant="outlined" component="label">
                    {a.etiket}
                    <input hidden type="file" accept={a.kabul} onChange={(e) => degistir(a.ad, e.target.files[0] ?? null)} />
                  </Button>
                  <Typography variant="body2" color="text.secondary">{degerler[a.ad]?.name ?? a.yardim}</Typography>
                </Stack>
              );
            }
            return (
              <TextField
                key={a.ad}
                label={a.etiket}
                select={a.tur === 'secim'}
                type={a.tur === 'tarih' ? 'date' : undefined}
                slotProps={a.tur === 'tarih' ? { inputLabel: { shrink: true }, htmlInput: { min: a.min } } : undefined}
                multiline={a.tur === 'metin'}
                minRows={a.tur === 'metin' ? 2 : undefined}
                value={degerler[a.ad]}
                onChange={(e) => degistir(a.ad, e.target.value)}
                helperText={a.yardim}
                autoFocus={alanlar[0] === a}
                fullWidth
              >
                {a.tur === 'secim' && a.secenekler.map((s) => <MenuItem key={s.deger} value={s.deger}>{s.etiket}</MenuItem>)}
              </TextField>
            );
          })}
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button onClick={kapat}>Vazgeç</Button>
        <Button type="submit" form="islem-formu" variant="contained" color={renk} disabled={gonderiliyor}>{dugme}</Button>
      </DialogActions>
    </Dialog>
  );
}
