# Signal: UXR Problem Discovery Workspace

Platform riset produk dan UX Research untuk mengumpulkan keluhan pengguna lintas kanal, memilah temuan kualitatif, memetakan Empathy Map, serta menyusun prioritas fitur berbasis bukti kutipan nyata (`FND-xxx`).

## Arsitektur 3-Tier Hemat Token

1. **Tier 1 (Triage, Scoring & Empathy Map, 0 Token):**
   - Penyaringan temuan mentah di **Hasil Temuan** atau **Mode Triage Cepat** (terurut skor tertinggi, filter prioritas/sumber, serta arsip massal skor rendah) menjadi `Pain Point`, `Workaround`, `Positif / Delighter`, atau `Noise / Archived`.
   - Penilaian otomatis **Threshold & Parameter Skor** beserta opsi **Auto-Arsip Noise di Bawah Threshold** saat scraping dan deteksi mention dari **Akun Pantauan** (termasuk kategori kustom & filter kategori).
   - Pemetaan ke **Empathy Map** (*Says, Thinks, Feels, Does*) lewat tombol 1-klik **Petakan Otomatis** maupun catatan manual.
2. **Tier 2 (Clustering Semantik Lokal, 0 Token API):**
   - Pengelompokan temuan valid di `@signal/worker` menggunakan model ONNX lokal `Xenova/paraphrase-multilingual-MiniLM-L12-v2` (dengan cadangan leksikal `TF-IDF` + Cosine Similarity) berdasarkan ambang kemiripan dan kesamaan tag label.
3. **Tier 3 (Sintesis LLM On-Demand):**
   - Ekstraksi *Problem Brief*, *Impact Matrix*, kandidat poin **MoSCoW**, dan ruang diskusi validasi **Human Talk** memakai **Claude (Anthropic)**, **OpenRouter**, atau **Custom Provider (OpenAI-Compatible)**, dilengkapi cache database (`AiInsightCache`), batas payload kutipan per panggilan, serta kuota token bulanan aktual server.
   - Seluruh alur dari tab `Keyword` hingga cetak PDF di tab `Resume` tetap berjalan penuh saat **Strict 0% AI Mode** diaktifkan.

## Struktur Monorepo

- `packages/shared` (`@signal/shared`): Tipe domain, kontrak DTO API, deduplikasi temuan, dan kalkulator skor prioritas.
- `apps/web` (`@signal/web`, port `3000`): Antarmuka Next.js 16 (App Router), TypeScript, Tailwind CSS v4, Framer Motion, dan TanStack Query.
- `apps/api` (`@signal/api`, port `4000`): Server REST NestJS, autentikasi JWT (*Ingat perangkat ini* 30 hari / sesi tab), reset password kode OTP 6 digit via SMTP (`nodemailer`) + fallback Super Admin, manajemen anggota (`super_admin` / `member`), Prisma ORM (PostgreSQL 16), dan klien LLM.
- `apps/worker` (`@signal/worker`): Worker antrean BullMQ + Redis 7 untuk scraping multi-kanal (Google Play Store, OpenAlex, serta sesi login/cookie X, Instagram, TikTok, Threads), clustering ONNX lokal, tangkapan sesi login Playwright, dan penjadwal sinkronisasi berkala.

## Persiapan & Menjalankan Produksi (Full Stack)

1. **Jalankan PostgreSQL 16 dan Redis 7 melalui Docker:**
   ```bash
   docker compose up -d
   ```

2. **Salin konfigurasi environment:**
   ```bash
   cp .env.example .env
   ```
   Isi `JWT_SECRET` (misalnya hasil `openssl rand -hex 32`), `ADMIN_EMAIL`, dan `ADMIN_PASSWORD` sebelum menjalankan *seed*. Untuk pengiriman kode verifikasi 6 digit reset password ke email, isi juga variabel opsional `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, dan `SMTP_FROM`.

3. **Instal dependensi, jalankan migrasi database, dan inisialisasi konfigurasi awal:**
   ```bash
   pnpm install
   pnpm db:generate
   pnpm --filter @signal/api prisma migrate deploy
   pnpm db:seed
   ```
   `db:seed` hanya membuat satu akun `super_admin` awal, konfigurasi standar workspace (`WorkspaceSetting`), dan bobot parameter skor (`ThresholdConfig`) tanpa proyek atau temuan sampel.

4. **Build, verifikasi, dan jalankan layanan:**
   ```bash
   # Mode pengembangan
   pnpm dev
   pnpm dev:worker

   # Verifikasi & build produksi (shared -> web -> api -> worker)
   pnpm typecheck
   pnpm build
   pnpm test

   # Menjalankan produksi langsung atau via PM2
   pnpm start
   pm2 start ecosystem.config.js
   ```

## Opsi Deploy di Server (Full Stack vs Tanpa DB/Redis)

- **Mode Produksi Penuh (`NEXT_PUBLIC_DATA_MODE=api`, direkomendasikan):** Membutuhkan **PostgreSQL 16** (wajib untuk autentikasi, penyimpanan riset multi-user, cache AI, kuota token) dan **Redis 7** (wajib untuk antrean job `@signal/worker`: scraping Play Store/sosial, clustering MiniLM-L12-v2, login cookie Playwright, dan scheduler). Jika tidak memakai Docker di server yang sama, database dapat diarahkan ke PostgreSQL/Redis terkelola lewat `DATABASE_URL` dan `REDIS_URL` di `.env`.
- **Mode Browser Lokal (`NEXT_PUBLIC_DATA_MODE=local`, hanya `apps/web` tanpa API/DB/Redis):** Dapat dideploy hanya bagian frontend (`apps/web`), tetapi seluruh data disimpan lokal di `localStorage` masing-masing browser (tidak sinkron antar pengguna/perangkat), scraping kanal eksternal & clustering worker tidak aktif, dan fitur LLM/SMTP server tidak tersedia. Mode ini hanya cocok untuk input manual/CSV, triage lokal, pemetaan Empathy Map, ekspor backup JSON, dan cetak laporan PDF di satu browser.
