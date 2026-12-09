import 'dotenv/config';
import { defineConfig } from 'vitest/config';

// Testler ayrı bir veritabanında çalışır; geliştirme verisi bozulmaz.
const testAdresi = (adres) => adres.replace(/\/cap_otomasyonu(\?|$)/, '/cap_otomasyonu_test$1');

// Yalnız yerel test veritabanındaki deneme hesaplarının şifresi (canlı ortamdaki şifre değildir).
process.env.DEMO_SIFRE = 'Demo.2026!';

export default defineConfig({
  test: {
    env: { DATABASE_URL: testAdresi(process.env.DATABASE_URL), DIRECT_URL: testAdresi(process.env.DIRECT_URL), DEMO_SIFRE: process.env.DEMO_SIFRE },
    globalSetup: './tests/hazirlik.js',
    fileParallelism: false,
  },
});
