-- Şifre güvenliği:
--  sifre_degistirmeli: geçici şifreyle açılan hesap, ilk girişte şifresini değiştirmeden başka işlem yapamaz.
--  sifre_degisme: şifrenin son değiştiği an. Bu andan önce verilmiş oturumlar geçersiz sayılır
--  (şifre değişince veya sıfırlanınca başka cihazdaki açık oturumlar kapanır).
ALTER TABLE "kullanici"
  ADD COLUMN "sifre_degistirmeli" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "sifre_degisme" TIMESTAMPTZ(6);
