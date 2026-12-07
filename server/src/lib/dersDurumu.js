// Ders planı satırının durumu, onaylı denemelerinden hesaplanır:
// herhangi bir deneme geçtiyse GECTI; yoksa son denemenin sonucu (ALINDI / KALDI); deneme yoksa PLANLANDI.
// Muaf ve çıkarılmış dersler denemeden etkilenmez.
export async function planDurumunuGuncelle(tx, planDersiId) {
  const plan = await tx.planDersi.findUnique({
    where: { id: planDersiId },
    include: {
      denemeler: {
        where: { onayDurumu: 'ONAYLANDI' },
        orderBy: [{ alinanDonem: { akademikYil: 'asc' } }, { alinanDonem: { tur: 'asc' } }],
      },
    },
  });
  if (['MUAF', 'CIKARILDI'].includes(plan.durum)) return null;

  let durum = 'PLANLANDI';
  if (plan.denemeler.some((d) => d.sonuc === 'GECTI')) durum = 'GECTI';
  else if (plan.denemeler.length) durum = plan.denemeler.at(-1).sonuc;

  if (durum === plan.durum) return null;
  await tx.planDersi.update({ where: { id: plan.id }, data: { durum } });
  return { eski: plan.durum, yeni: durum };
}
