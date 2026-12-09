import { useState } from 'react';
import {
  Alert, Box, Button, Chip, Link, Menu, MenuItem, Paper, Table, TableBody, TableCell, TableContainer, TableHead,
  TableRow, Typography,
} from '@mui/material';
import { api } from '../api.js';
import { kararVer } from '../planKarari.js';
import { DERS_DURUMU, KAYNAK, ONAY_DURUMU, donemAdi, donemSecenekleri, sartliSonucAlani, tarihYaz } from '../etiketler.js';

const etkin = (k) => ['ONAY_BEKLIYOR', 'ONAYLANDI'].includes(k.onayDurumu);
const gerekceAlani = { ad: 'gerekce', etiket: 'Gerekçe', tur: 'metin' };

const OnayEtiketi = ({ kayit }) => (
  <Chip size="small" label={ONAY_DURUMU[kayit.onayDurumu].etiket} color={ONAY_DURUMU[kayit.onayDurumu].renk} />
);

// Ders planı: her ders, her denemesi (alındığı dönem, not, sonuç, geçtiği dönem) ve not girişleri.
// rol: KOORDINATOR işlem yapar, OGRENCI dönem ders kaydı girer, BOLUM_BASKANI yalnız görür.
export default function DersPlaniTablosu({ kart, rol, donemler, harfNotlari, sartliHarfler, yenile, islemAc, ustDugme }) {
  const [hata, setHata] = useState('');
  const [menu, setMenu] = useState(null); // { anchor, plan }
  const koordinator = rol === 'KOORDINATOR';
  const ogrenci = rol === 'OGRENCI';

  const post = (yol, govde) => api(yol, { method: 'POST', govde });
  async function calistir(is) {
    setHata('');
    try {
      await is();
    } catch (e) {
      setHata(e.message);
    }
  }
  const karar = (kaynak, id, tur) => calistir(() => kararVer(islemAc, kaynak, id, tur, yenile));
  const harfSecenekleri = harfNotlari.map((h) => ({ deger: h, etiket: h }));

  // --- Koordinatör işlemleri (menüden) ---
  function islem(tur) {
    const p = menu.plan;
    setMenu(null);
    const ders = `${p.ders.kod} ${p.ders.ad}`;
    const gonderVeYenile = (yol, govde) => post(yol, govde).then(yenile);

    if (tur === 'deneme') {
      islemAc({
        baslik: `Deneme ekle: ${ders}`,
        aciklama: 'Koordinatörün girdiği deneme doğrudan onaylıdır. Mevcut öğrencilerin önceki dönemleri için "geçmiş aktarım" işaretlenir.',
        alanlar: [
          { ad: 'donemId', etiket: 'Alındığı dönem', tur: 'secim', secenekler: donemSecenekleri(donemler) },
          { ad: 'harfNotu', etiket: 'Harf notu (boş: dönem devam ediyor)', tur: 'secim', zorunlu: false, secenekler: [{ deger: '', etiket: 'Not yok' }, ...harfSecenekleri] },
          sartliSonucAlani(sartliHarfler),
          { ad: 'gecmisAktarim', etiket: 'Geçmiş dönem aktarımı', tur: 'onay' },
        ],
        gonder: (d) => gonderVeYenile(`/ogrenciler/${kart.id}/denemeler`, { ...d, planDersiId: p.id, harfNotu: d.harfNotu || null }),
      });
    } else if (tur === 'yuva') {
      const secenekler = kart.protokol.satirlar
        .filter((s) => s.yuvaAdi || s.ders?.kod === p.ders.kod)
        .map((s) => ({
          deger: s.id,
          etiket: `${s.sira}. ${s.ders ? s.ders.ad : s.yuvaAdi} (${s.akts} AKTS)${s.karsilayan && s.karsilayan.planDersiId !== p.id ? ` · dolu: ${s.karsilayan.kod}` : ''}`,
        }));
      islemAc({
        baslik: `Protokol satırı: ${ders}`,
        aciklama: 'Seçmeli ders, protokoldeki hangi seçmeli yuvasını karşılıyor?',
        alanlar: [{ ad: 'satir', etiket: 'Protokol satırı', tur: 'secim', baslangic: p.protokolSatiriId ?? 'YOK', secenekler: [{ deger: 'YOK', etiket: 'Protokol dışı' }, ...secenekler] }],
        gonder: ({ satir }) => gonderVeYenile(`/plan/${p.id}/yuva`, { protokolSatiriId: satir === 'YOK' ? null : satir }),
      });
    } else if (tur === 'muaf') {
      const formlar = kart.belgeler.filter((b) => b.tur === 'MUAFIYET_FORMU' && b.onayDurumu === 'ONAYLANDI');
      islemAc({
        baslik: `Muaf say: ${ders}`,
        aciklama: formlar.length
          ? 'Protokoldeki özel şart sağlandığında ders, öğrencinin onaylı muafiyet formuna dayanılarak muaf sayılır.'
          : 'Öğrencinin onaylanmış bir Özel Şartlı Derslerin Muafiyeti Formu yok. Önce formun yüklenip onaylanması gerekir.',
        alanlar: [
          { ad: 'belgeId', etiket: 'Muafiyet formu', tur: 'secim', secenekler: formlar.map((b) => ({ deger: b.id, etiket: `${b.orijinalAd} (sürüm ${b.surumNo})` })) },
          { ...gerekceAlani, etiket: 'Gerekçe (ör. özel şart no ve anadal dersi)' },
        ],
        gonder: (d) => gonderVeYenile(`/plan/${p.id}/muaf`, d),
      });
    } else if (tur === 'cikar') {
      islemAc({
        baslik: `Listeden çıkar: ${ders}`,
        aciklama: 'Ders öğrencinin listesinden çıkarılır; kayıt gerekçe ve tarihle arşivde kalır. Geçilmiş dersler çıkarılamaz.',
        alanlar: [gerekceAlani], dugme: 'Çıkar', renk: 'warning',
        gonder: (d) => gonderVeYenile(`/plan/${p.id}/cikar`, d),
      });
    } else if (tur === 'iptal') {
      islemAc({
        baslik: `Kaydı iptal et: ${ders}`,
        aciklama: 'Hatalı veya şartlara uymayan kayıt "iptal" olarak işaretlenir; silinmez.',
        alanlar: [gerekceAlani], dugme: 'İptal et', renk: 'error',
        gonder: (d) => gonderVeYenile(`/plan/${p.id}/iptal`, d),
      });
    }
  }

  const denemeDuzelt = (d) => islemAc({
    baslik: `Notu düzelt: ${donemAdi(d.alinanDonem)}`,
    aciklama: 'Düzeltme, eski ve yeni değeriyle işlem kaydına yazılır.',
    alanlar: [
      { ad: 'harfNotu', etiket: 'Harf notu', tur: 'secim', baslangic: d.harfNotu ?? '', zorunlu: false, secenekler: [{ deger: '', etiket: 'Not yok (dönem devam ediyor)' }, ...harfSecenekleri] },
      sartliSonucAlani(sartliHarfler),
      gerekceAlani,
    ],
    gonder: (v) => post(`/denemeler/${d.id}/duzelt`, { harfNotu: v.harfNotu || null, sartliSonuc: v.sartliSonuc, gerekce: v.gerekce }).then(yenile),
  });
  const denemeIptal = (d) => islemAc({
    baslik: `Denemeyi iptal et: ${donemAdi(d.alinanDonem)}`,
    aciklama: 'Hatalı deneme "iptal" olarak işaretlenir; silinmez.',
    alanlar: [gerekceAlani], dugme: 'İptal et', renk: 'error',
    gonder: (v) => post(`/denemeler/${d.id}/iptal`, v).then(yenile),
  });
  const donemKaydi = (p) => islemAc({
    baslik: `Bu dönem alıyorum: ${p.ders.kod} ${p.ders.ad}`,
    aciklama: 'Kayıt koordinatör onaylayana kadar "Onay bekliyor" durumunda kalır.',
    alanlar: [{ ad: 'donemId', etiket: 'Dönem', tur: 'secim', baslangic: donemler[0]?.id ?? '', secenekler: donemSecenekleri(donemler) }],
    dugme: 'Gönder',
    gonder: (v) => post('/denemeler', { planDersiId: p.id, donemId: v.donemId }).then(yenile),
  });

  const kucukDugme = (etiket, onClick, renk) => (
    <Button size="small" color={renk} onClick={onClick} sx={{ minWidth: 0, px: 0.5, py: 0 }}>{etiket}</Button>
  );

  // Bir denemenin satırı: dönem, not, sonuç, onay durumu; bekleyen not girişi ve koordinatör düğmeleri
  function denemeSatiri(d) {
    const arsiv = !etkin(d);
    const bekleyenNot = d.notGirisleri.find((n) => n.onayDurumu === 'ONAY_BEKLIYOR');
    const reddedilenNot = d.notGirisleri.filter((n) => n.onayDurumu === 'REDDEDILDI').at(-1);
    return (
      <Box key={d.id} sx={{ mb: 0.5, opacity: arsiv ? 0.55 : 1 }}>
        <Typography variant="body2" sx={{ whiteSpace: 'nowrap' }}>
          {donemAdi(d.alinanDonem)} · {d.harfNotu ?? '—'} · {DERS_DURUMU[d.sonuc]}
          {d.kaynak === 'GECMIS_AKTARIM' && ' · geçmiş aktarım'}
          {d.kaynak === 'CSV_AKTARIM' && ' · CSV aktarımı'}
          {d.onayDurumu !== 'ONAYLANDI' && <> · <OnayEtiketi kayit={d} /></>}
          {koordinator && d.onayDurumu === 'ONAY_BEKLIYOR' && (
            <> {kucukDugme('Onayla', () => karar('/denemeler', d.id, 'ONAYLA'), 'success')}
              {kucukDugme('Reddet', () => karar('/denemeler', d.id, 'REDDET'), 'error')}</>
          )}
          {koordinator && d.onayDurumu === 'ONAYLANDI' && (
            <> {kucukDugme('Düzelt', () => denemeDuzelt(d))}{kucukDugme('İptal', () => denemeIptal(d), 'error')}</>
          )}
        </Typography>
        {(d.redGerekcesi || d.iptalGerekcesi) && (
          <Typography variant="caption" color="text.secondary">Gerekçe: {d.redGerekcesi || d.iptalGerekcesi}</Typography>
        )}
        {bekleyenNot && (
          <Typography variant="body2" color="warning.main">
            Girilen not: <b>{bekleyenNot.harfNotu}</b> (onay bekliyor) ·{' '}
            <Link href={`/api/belgeler/${bekleyenNot.transkriptBelgeId}/dosya`}>transkript</Link>
            {koordinator && (
              <> {kucukDugme('Onayla', () => karar('/not-girisleri', bekleyenNot.id, 'ONAYLA'), 'success')}
                {kucukDugme('Reddet', () => karar('/not-girisleri', bekleyenNot.id, 'REDDET'), 'error')}</>
            )}
          </Typography>
        )}
        {!bekleyenNot && !d.harfNotu && reddedilenNot && (
          <Typography variant="caption" color="error">Not ({reddedilenNot.harfNotu}) reddedildi: {reddedilenNot.redGerekcesi}</Typography>
        )}
      </Box>
    );
  }

  // Satırın altındaki açıklama: kim ekledi, neden çıkarıldı / iptal edildi / reddedildi
  function aciklama(p) {
    const satirlar = [];
    if (p.kaynak !== 'OGRENCI') satirlar.push(`${KAYNAK[p.kaynak]} ekledi${p.eklemeGerekcesi ? `: ${p.eklemeGerekcesi}` : ''}`);
    if (p.durum === 'CIKARILDI') satirlar.push(`Çıkarıldı (${tarihYaz(p.cikarmaTarihi)}): ${p.cikarmaGerekcesi}`);
    if (p.redGerekcesi) satirlar.push(`Ret gerekçesi: ${p.redGerekcesi}`);
    if (p.iptalGerekcesi) satirlar.push(`İptal (${tarihYaz(p.iptalTarihi)}): ${p.iptalGerekcesi}`);
    return satirlar.map((s) => <Typography key={s} variant="caption" color="text.secondary" sx={{ display: 'block' }}>{s}</Typography>);
  }

  const islemYapilabilir = (p) => koordinator && p.onayDurumu === 'ONAYLANDI' && p.durum !== 'CIKARILDI';
  const donemeKaydolabilir = (p) => ogrenci && p.onayDurumu === 'ONAYLANDI' && ['PLANLANDI', 'KALDI'].includes(p.durum)
    && !p.denemeler.some((d) => d.onayDurumu === 'ONAY_BEKLIYOR');

  return (
    <TableContainer component={Paper}>
      <Box sx={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 1, p: 2 }}>
        <Typography variant="h6" sx={{ flexGrow: 1 }}>Ders Planı ve Ders Takibi</Typography>
        {ustDugme}
      </Box>
      {hata && <Alert severity="error" sx={{ mx: 2, mb: 2 }} onClose={() => setHata('')}>{hata}</Alert>}
      {kart.planDersleri.length === 0 ? (
        <Alert severity="info" sx={{ m: 2 }}>Ders planında henüz ders yok.</Alert>
      ) : (
        <Box sx={{ overflowX: 'auto' }}>
          <Table size="small">
            <TableHead>
              <TableRow>
                <TableCell>Ders</TableCell>
                <TableCell>Yarıyıl</TableCell>
                <TableCell>AKTS</TableCell>
                <TableCell>Denemeler (alındığı dönem · not · sonuç)</TableCell>
                <TableCell>Geçtiği dönem</TableCell>
                <TableCell>Durum</TableCell>
                <TableCell>Onay</TableCell>
                {(koordinator || ogrenci) && <TableCell />}
              </TableRow>
            </TableHead>
            <TableBody>
              {kart.planDersleri.map((p) => (
                <TableRow key={p.id} sx={!etkin(p) || p.durum === 'CIKARILDI' ? { opacity: 0.6 } : undefined}>
                  <TableCell>
                    {p.ders.kod} {p.ders.ad}
                    {aciklama(p)}
                  </TableCell>
                  <TableCell>{p.ders.yariyil}</TableCell>
                  <TableCell>{p.ders.akts}</TableCell>
                  <TableCell>{p.denemeler.length === 0 ? '—' : p.denemeler.map(denemeSatiri)}</TableCell>
                  <TableCell>{donemAdi(p.denemeler.find((d) => d.onayDurumu === 'ONAYLANDI' && d.gecilenDonem)?.gecilenDonem) || '—'}</TableCell>
                  <TableCell>{DERS_DURUMU[p.durum]}</TableCell>
                  <TableCell><OnayEtiketi kayit={p} /></TableCell>
                  {(koordinator || ogrenci) && (
                    <TableCell sx={{ whiteSpace: 'nowrap' }}>
                      {koordinator && p.onayDurumu === 'ONAY_BEKLIYOR' && (
                        <>
                          {kucukDugme('Onayla', () => karar('/plan', p.id, 'ONAYLA'), 'success')}
                          {kucukDugme('Reddet', () => karar('/plan', p.id, 'REDDET'), 'error')}
                        </>
                      )}
                      {islemYapilabilir(p) && (
                        <Button size="small" variant="outlined" onClick={(e) => setMenu({ anchor: e.currentTarget, plan: p })}>İşlemler</Button>
                      )}
                      {donemeKaydolabilir(p) && <Button size="small" variant="outlined" onClick={() => donemKaydi(p)}>Bu dönem alıyorum</Button>}
                    </TableCell>
                  )}
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </Box>
      )}

      <Menu anchorEl={menu?.anchor} open={!!menu} onClose={() => setMenu(null)}>
        <MenuItem onClick={() => islem('deneme')}>Deneme / not ekle</MenuItem>
        {kart.protokol && <MenuItem onClick={() => islem('yuva')}>Protokol satırını değiştir</MenuItem>}
        {menu && !['GECTI', 'MUAF'].includes(menu.plan.durum) && <MenuItem onClick={() => islem('muaf')}>Muaf say (özel şart)</MenuItem>}
        {menu && !['GECTI', 'MUAF'].includes(menu.plan.durum) && <MenuItem onClick={() => islem('cikar')}>Listeden çıkar</MenuItem>}
        <MenuItem onClick={() => islem('iptal')} sx={{ color: 'error.main' }}>Kaydı iptal et</MenuItem>
      </Menu>
    </TableContainer>
  );
}
