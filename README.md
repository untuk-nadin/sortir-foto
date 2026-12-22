# Sortir Foto
Web statis untuk memisahkan foto buram, kembar, dan mata merem. Semua proses terjadi di browser.

## Coba di komputer
    npx serve .

## Deploy
1. Buat repository baru di GitHub, lalu unggah semua file ini ke root repo.
2. Di vercel.com pilih Add New > Project, lalu Import repo tersebut.
3. Framework Preset: Other. Build Command dan Output Directory dibiarkan kosong.
4. Klik Deploy.

## Mengaktifkan link Google Drive
1. Buka console.cloud.google.com dan buat project.
2. APIs & Services > Library > aktifkan "Google Drive API".
3. APIs & Services > Credentials > Create credentials > API key.
4. Edit key: Application restrictions = Websites, isi https://NAMA-PROJECT.vercel.app/* ; API restrictions = Google Drive API saja.
5. Tempel key ke config.js, lalu commit. Vercel akan deploy ulang otomatis.
6. Di Drive, bagikan folder sebagai "Siapa saja yang memiliki link" (Pelihat).

Key ini terlihat oleh pengunjung web, jadi pembatasan di langkah 4 wajib dilakukan.
Subfolder tidak ikut dibaca.
