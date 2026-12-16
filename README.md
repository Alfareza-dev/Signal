# Signal: UXR Problem Discovery Workspace

Platform riset produk dan UX Research untuk mengumpulkan umpan balik pengguna lintas kanal, memilah temuan kualitatif berbasis konteks brand, memetakan *Empathy Map*, mengelompokkan topik secara lokal, serta menyusun prioritas fitur berbasis bukti kutipan nyata (`FND-xxx`).

## Arsitektur 3-Tier Hemat Token

1. **Tier 1 — Triage, Relevance Gate & Empathy Map (0 Token):**
   - **Kurasi & Pemisahan Sentimen/Analisa:** Penyaringan temuan mentah di **Hasil Temuan** atau **Mode Pilah Manual** (*Quick Triage*) memisahkan label sentimen (`Pain Point`, `Workaround`, `Positif / Delighter`) dari status kelayakan analisa (`Masuk Analisa` vs `Tidak Relevan / Noise`).
   - **Relevance Gate & Anti-Spam Saat Ingestion:** Pengaturan **Produk / Brand Target** (`brandKeywords`) di level proyek, *domain anchor gate*, filter lintas-domain, filter relevansi aplikasi Play Store, pengecualian postingan akun resmi brand, serta penyaringan spam struktural (nomor CS palsu, template CS resmi, promo/giveaway, tutorial/hashtag stuffing).
   - **Scoring & Akun Pantauan:** Penilaian otomatis berbasis bobot (`ThresholdConfig`) beserta daftar `noiseKeywords`, opsi **Auto-Arsip Noise di Bawah Threshold**, dan deteksi `@mention` di konten dari **Akun Pantauan** (terfilter otomatis sesuai brand proyek).
   - **Empathy Map:** Pemetaan temuan ke kuadran *Says, Thinks, Feels, Does* melalui mode **Petakan Otomatis** (heuristik lokal atau AI), *Sticky Notes*, maupun penyuntingan manual.

2. **Tier 2 — Clustering Semantik Lokal (0 Token API):**
   - Pengelompokan temuan di `@signal/worker` menggunakan model ONNX lokal `Xenova/paraphrase-multilingual-MiniLM-L12-v2` (dengan cadangan leksikal `TF-IDF` + *Cosine Similarity*) terpisah per *lane* (`Kendala`, `Workaround & Saran`, `Apresiasi`), cakupan temuan valid saja atau termasuk *raw*, serta dukungan pembuatan klaster manual.

3. **Tier 3 — Sintesis LLM On-Demand & Validasi Tim:**
   - **Multi-Provider AI:** Mendukung mode **Heuristik Lokal (0 Token)** dan **AI Eksternal** (**Google Gemini**, **OpenAI**, **Anthropic Claude**, **OpenRouter**, maupun **Custom Endpoint OpenAI-Compatible / Ollama**), dilengkapi cache per pengguna (`AiInsightCache`), batas kuota token bulanan, parsing `Retry-After`, serta eksekusi latar belakang dengan progres streaming SSE dan pembatalan job.
   - **Empathy-Grounded Synthesis & Impor JSON:** Ekstraksi *Problem Brief*, *Impact Matrix*, dan kandidat poin **MoSCoW** memanfaatkan konteks pemetaan *Empathy Map*, serta mendukung **Impor JSON** hasil analisa eksternal langsung ke tab *Hasil Temuan* atau *AI Synthesis*.
   - **Human Talk, MoSCoW & Resume:** Ruang validasi poin riset (`accurate`, `edited`, `rejected`, `manual`) dengan diskusi AI dan penerapan revisi otomatis ke matriks **MoSCoW** (*Impact* & *Effort*), diakhiri cetak laporan PDF (*A4* / *Letter*) di tab **Resume**.
   - Seluruh alur dari tab `Keyword` hingga cetak PDF di tab `Resume` tetap dapat berjalan penuh saat **Strict 0% AI Mode** aktif.

## Kanal Pengumpulan Data & Koneksi Akun Sosial

Signal mendukung pengumpulan data dari **7 kanal online** plus **impor CSV / input manual**:

- **Tanpa Login:** Google **Play Store** (ulasan aplikasi, dengan filter rating maksimal) dan **Jurnal (OpenAlex)**.
- **Media Sosial (Memerlukan Sesi Login):** **X / Twitter**, **Instagram**, **TikTok**, **Threads**, dan **Facebook**.
- **Scope Keyword & Penjadwalan:** Mendukung scope *Global* (operator `AND` / `OR`), *Konten Akun Target*, *Mention ke Akun Target*, dan *URL Postingan Spesifik*, dilengkapi filter rentang waktu (`7` / `30` / `90` hari), kata pengecualian, batas target & timeout per kanal, log sinkronisasi (`ScrapeLog`), retry per kanal, serta penjadwal berkala (`Per Jam`, `Sekali`, `Harian`, `Mingguan`).
- **Multi-Akun & Cooldown Pool:** Setiap pengguna dapat menautkan beberapa akun per platform sosial dengan penyimpanan sesi terenkripsi (`ENCRYPTION_KEY`) dan cooldown otomatis bertingkat saat terkena *rate limit*.
- **4 Mode Menghubungkan Akun Sosial:**
  1. **Ekstensi Chrome `Signal Connector` (1-Klik):** Sinkronisasi cookie langsung dari browser pengguna (`extensions/signal-connector` atau unduh `signal-connector.zip` di modal koneksi).
  2. **Browser Server (Remote Login):** Worker membuka halaman login platform di *headless Chrome*, mengalirkan frame CDP *screencast* via SSE terproteksi ke pemilik sesi, dan meneruskan klik/ketikan pengguna untuk menyelesaikan login, SSO (Google/Apple), 2FA, atau CAPTCHA secara langsung (dibatasi allowlist host per platform & proteksi alamat privat/loopback).
  3. **Login Password:** Autentikasi kredensial langsung dengan dukungan input kode verifikasi/OTP.
  4. **Token Manual:** Tempel cookie sesi secara manual.

## Struktur Monorepo

- `packages/shared` (`@signal/shared`): Tipe domain, kontrak DTO API, parser query (`AND`/`OR`), filter relevansi brand & anti-spam, deduplikasi temuan, kalkulator skor prioritas, parser impor JSON sintesis, serta helper *remote login* & cookie sosial.
- `apps/web` (`@signal/web`, port `3000`): Antarmuka Next.js 16 (App Router), TypeScript, Tailwind CSS v4, Framer Motion, TanStack Query, SSE realtime, *Interactive Spotlight Onboarding Tour*, dan dukungan mode API maupun lokal.
- `apps/api` (`@signal/api`, port `4000`): Server REST NestJS + Prisma ORM (PostgreSQL 16), autentikasi JWT (*Ingat perangkat ini*), manajemen sesi perangkat (`UserSession`), reset password OTP 6 digit via SMTP (`nodemailer`) dengan batas percobaan, manajemen pengguna (`super_admin` / `member`), isolasi data per pengguna, SSE event stream (`/api/v1/events/stream`), relay *remote login*, dan orkestrator LLM.
- `apps/worker` (`@signal/worker`): Worker BullMQ + Redis 7 untuk antrean scraping 7 kanal (*network-first interception* & Playwright fallback dengan batas konkurensi `PLAYWRIGHT_MAX_CONCURRENCY`), sesi *Browser Server* remote login, clustering ONNX `MiniLM-L12-v2`, serta penjadwal keyword berkala.
- `extensions/signal-connector`: Ekstensi Chrome Manifest V3 untuk sinkronisasi sesi login media sosial ke workspace Signal dalam 1 klik.
- `scripts/`: Utilitas monorepo (`build.mjs`, `start.mjs`, `db-migrate.mjs`, `db-seed.mjs`, `verify-core.mjs`, `verify-scrapers.mjs`).

## Persiapan & Menjalankan Produksi (Full Stack)

1. **Jalankan PostgreSQL 16 dan Redis 7 melalui Docker:**
   ```bash
   docker compose up -d
   ```

2. **Salin dan lengkapi konfigurasi environment:**
   ```bash
   cp .env.example .env
   ```
   Konfigurasi inti di `.env`:
   - `DATABASE_URL` & `REDIS_URL` (atau `REDIS_HOST` / `REDIS_PORT`).
   - `JWT_SECRET` dan `ENCRYPTION_KEY` (wajib diisi string acak kuat, misalnya via `openssl rand -hex 32`; `ENCRYPTION_KEY` dipakai untuk mengenkripsi API key LLM dan cookie sesi sosial).
   - `ADMIN_EMAIL`, `ADMIN_NAME`, dan `ADMIN_PASSWORD` untuk akun awal `super_admin` saat seeding.
   - `API_PORT`, `CORS_ORIGIN`, `NEXT_PUBLIC_API_URL`, dan `NEXT_PUBLIC_DATA_MODE=api`.
   - Opsional SMTP (`SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM`) untuk pengiriman kode OTP reset password via email.
   - Opsional worker & runtime: `PLAYWRIGHT_MAX_CONCURRENCY` (default `1`), `BROWSER_CHANNEL` (mis. `chrome` atau `chromium`), `PRISMA_CONNECTION_LIMIT`, `PRISMA_POOL_TIMEOUT`, `SIGNAL_ENFORCE_TOKEN_BUDGET=true`.

3. **Instal dependensi, jalankan migrasi database, dan inisialisasi konfigurasi awal:**
   ```bash
   pnpm install
   pnpm db:generate
   pnpm db:migrate
   pnpm db:seed
   ```
   `db:seed` membuat akun awal `super_admin`, pengaturan standar workspace (`WorkspaceSetting`), dan bobot parameter skor (`ThresholdConfig`) tanpa proyek atau temuan sampel.

4. **Verifikasi, build, dan jalankan layanan:**
   ```bash
   # Mode pengembangan
   pnpm dev
   pnpm dev:worker

   # Verifikasi tipe, unit test inti & scraper, dan build produksi (shared -> web -> api -> worker)
   pnpm typecheck
   pnpm test
   pnpm build

   # Menjalankan produksi langsung atau via PM2
   pnpm start
   pm2 start ecosystem.config.js
   ```

## Opsi Deploy di Server (Full Stack vs Tanpa DB/Redis)

- **Mode Produksi Penuh (`NEXT_PUBLIC_DATA_MODE=api`, direkomendasikan):** Membutuhkan **PostgreSQL 16** (autentikasi, isolasi data per pengguna, manajemen sesi perangkat, log scraping, cache AI, kuota token) dan **Redis 7** (antrean job `@signal/worker` untuk scraping multi-kanal, *Browser Server* remote login, clustering MiniLM-L12-v2, penjadwal berkala, serta pub/sub event SSE real-time). Database dan Redis dapat diarahkan ke layanan terkelola melalui `DATABASE_URL` dan `REDIS_URL`.
- **Mode Browser Lokal (`NEXT_PUBLIC_DATA_MODE=local`, hanya `apps/web` tanpa API/DB/Redis):** Dapat dideploy hanya bagian frontend (`apps/web`), tetapi seluruh data tersimpan lokal di `localStorage` masing-masing browser (tidak sinkron antar pengguna/perangkat), scraping kanal eksternal, *Browser Server*, clustering worker, dan fitur LLM/SMTP server tidak tersedia. Mode ini hanya cocok untuk input manual/CSV, triage lokal, pemetaan *Empathy Map*, ekspor backup JSON, dan cetak laporan PDF di satu browser.
