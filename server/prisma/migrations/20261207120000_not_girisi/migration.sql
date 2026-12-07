-- Dönem sonu not girişi: öğrencinin girdiği not, koordinatör onaylayana kadar ayrı bir kayıtta bekler.
-- Onaylı ders denemesi öğrenciye kilitlidir; not onaylanınca denemeye koordinatör yazar.

-- CreateTable
CREATE TABLE "not_girisi" (
    "id" UUID NOT NULL,
    "deneme_id" UUID NOT NULL,
    "harf_notu" TEXT NOT NULL,
    "transkript_belge_id" UUID NOT NULL,
    "onay_durumu" "onay_durumu" NOT NULL DEFAULT 'ONAY_BEKLIYOR',
    "red_gerekcesi" TEXT,
    "olusturan_id" UUID NOT NULL,
    "onaylayan_id" UUID,
    "onay_tarihi" TIMESTAMPTZ(6),
    "olusturma" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "guncelleme" TIMESTAMPTZ(6) NOT NULL,
    CONSTRAINT "not_girisi_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "not_girisi_deneme_id_idx" ON "not_girisi"("deneme_id");

-- AddForeignKey
ALTER TABLE "not_girisi" ADD CONSTRAINT "not_girisi_deneme_id_fkey" FOREIGN KEY ("deneme_id") REFERENCES "ders_denemesi"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "not_girisi" ADD CONSTRAINT "not_girisi_transkript_belge_id_fkey" FOREIGN KEY ("transkript_belge_id") REFERENCES "belge"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "not_girisi" ADD CONSTRAINT "not_girisi_olusturan_id_fkey" FOREIGN KEY ("olusturan_id") REFERENCES "kullanici"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "not_girisi" ADD CONSTRAINT "not_girisi_onaylayan_id_fkey" FOREIGN KEY ("onaylayan_id") REFERENCES "kullanici"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Veritabanı kuralları (bkz. *_veritabani_kurallari)
ALTER TABLE not_girisi
  ADD CONSTRAINT not_girisi_harf_bicimi CHECK (harf_notu ~ '^[A-Z]{1,3}$'),
  ADD CONSTRAINT not_girisi_red_gerekcesi CHECK (onay_durumu <> 'REDDEDILDI' OR red_gerekcesi IS NOT NULL),
  ADD CONSTRAINT not_girisi_onay_tarihi CHECK (onay_durumu <> 'ONAYLANDI' OR onay_tarihi IS NOT NULL);

-- Bir ders denemesi için tek etkin not girişi
CREATE UNIQUE INDEX not_girisi_etkin_tekil ON not_girisi (deneme_id)
  WHERE onay_durumu IN ('ONAY_BEKLIYOR', 'ONAYLANDI');

-- Silme ve boşaltma yok
CREATE TRIGGER not_girisi_silme_engeli BEFORE DELETE ON not_girisi
  FOR EACH ROW EXECUTE FUNCTION silme_engeli();
CREATE TRIGGER not_girisi_bosaltma_engeli BEFORE TRUNCATE ON not_girisi
  FOR EACH STATEMENT EXECUTE FUNCTION silme_engeli();

-- Onaylayan yalnız koordinatördür
CREATE TRIGGER not_girisi_onaylayan_rol BEFORE INSERT OR UPDATE OF onaylayan_id ON not_girisi
  FOR EACH ROW EXECUTE FUNCTION rol_kontrol('onaylayan_id', 'KOORDINATOR');

-- Not girişini yalnız dersin sahibi öğrenci oluşturur ve kayıt "onay bekliyor" başlar.
-- Sonuçlanan (onaylanan veya reddedilen) not girişi değişmez; girilen not ve transkript hiç değişmez.
CREATE FUNCTION not_girisi_kontrol() RETURNS trigger AS $$
DECLARE
  sahip_kullanici uuid;
BEGIN
  IF TG_OP = 'INSERT' THEN
    SELECT o.kullanici_id INTO sahip_kullanici
    FROM ders_denemesi d
    JOIN plan_dersi p ON p.id = d.plan_dersi_id
    JOIN ogrenci o ON o.id = p.ogrenci_id
    WHERE d.id = NEW.deneme_id;
    IF sahip_kullanici IS DISTINCT FROM NEW.olusturan_id THEN
      RAISE EXCEPTION 'Öğrenci yalnız kendi dersine not girebilir' USING ERRCODE = 'check_violation';
    END IF;
    IF NEW.onay_durumu <> 'ONAY_BEKLIYOR' THEN
      RAISE EXCEPTION 'Not girişi onay bekliyor durumunda başlar' USING ERRCODE = 'check_violation';
    END IF;
    RETURN NEW;
  END IF;

  IF OLD.onay_durumu <> 'ONAY_BEKLIYOR' THEN
    RAISE EXCEPTION 'Sonuçlanmış not girişi değiştirilemez' USING ERRCODE = 'restrict_violation';
  END IF;
  IF (NEW.deneme_id, NEW.harf_notu, NEW.transkript_belge_id, NEW.olusturan_id, NEW.olusturma)
     IS DISTINCT FROM (OLD.deneme_id, OLD.harf_notu, OLD.transkript_belge_id, OLD.olusturan_id, OLD.olusturma) THEN
    RAISE EXCEPTION 'Girilen not ve transkript değiştirilemez' USING ERRCODE = 'restrict_violation';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER not_girisi_kontrol BEFORE INSERT OR UPDATE ON not_girisi
  FOR EACH ROW EXECUTE FUNCTION not_girisi_kontrol();
