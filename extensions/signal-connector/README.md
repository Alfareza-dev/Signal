# Signal Connector (Chrome Extension)

Ekstensi Chrome resmi untuk menghubungkan akun **TikTok**, **Instagram**, **X / Twitter**, **Threads**, dan **Facebook** ke workspace **Signal** langsung dari laman resmi masing-masing platform (mendukung QR login, 2FA, dan CAPTCHA resmi browser tanpa menyimpan password).

## Cara Pasang (Load Unpacked)
1. Buka `chrome://extensions` di Google Chrome.
2. Aktifkan **Developer mode** (pojok kanan atas).
3. Klik **Load unpacked** lalu pilih folder `extensions/signal-connector` (atau ekstrak file `signal-connector.zip` yang diunduh dari Signal).
4. Pin ikon **Signal Connector** di toolbar Chrome.

## Cara Menggunakan
1. Pastikan Anda sudah membuka dan login ke workspace **Signal** (`http://localhost:3000` atau domain produksi Anda) pada salah satu tab Chrome.
2. Login ke akun riset **TikTok / Instagram / X / Threads / Facebook** di Chrome seperti biasa.
3. Klik ikon **Signal Connector** di toolbar Chrome → klik **Sync** pada platform yang sudah login.
4. Kembali ke modal **Hubungkan Akun** di Signal dan klik **Cek Status Koneksi** (atau refresh halaman **Pengaturan → Sumber Data**).
