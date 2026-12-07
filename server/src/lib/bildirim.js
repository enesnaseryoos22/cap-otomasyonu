// Uygulama içi bildirim. Alıcı, üst çubuktaki zil simgesinde görür.
// (E-posta gönderimi için sunucu tanımlı değil; epostaGonderildi alanı boş kalır.)

// Bildirimi alacak koordinatörler (aktif hesaplar)
export async function koordinatorIdleri(tx) {
  return (await tx.kullanici.findMany({ where: { rol: 'KOORDINATOR', aktif: true }, select: { id: true } })).map((k) => k.id);
}

const kisalt = (metin, n = 140) => (metin.length > n ? `${metin.slice(0, n - 1)}…` : metin);

export async function bildir(tx, { alicilar, tur, baslik, metin, varlik, varlikId }) {
  const idler = alicilar.filter(Boolean);
  if (!idler.length) return;
  await tx.bildirim.createMany({
    data: idler.map((aliciId) => ({ aliciId, tur, baslik: kisalt(baslik, 120), metin: kisalt(metin), varlik, varlikId })),
  });
}
