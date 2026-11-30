# PPG Online V1.3 — pemilihan modul dan Kunci Login

Permintaan terakhir menggantikan alur V1.2: PIN tidak lagi diperiksa sebelum pilihan modul, dan bukan hanya PIN terpisah untuk chat.

## Alur pengguna

1. Buka Dashboard Kelompok, cari/pilih nama yang tepat, tekan Masuk. Tidak ada prosedur PIN pada tahap ini. Tampil dua pilihan: Database dan PPG Online.
2. Pilih Database. Jika akun sudah memiliki kunci, verifikasi PIN existing (atau biometrik existing bila dipakai). Jika belum, selalu sarankan Set sekarang atau Set nanti dengan penjelasan bahwa orang lain dapat memilih namanya. Setelah masuk, fitur dan kewenangan Database tetap mengikuti profil pengurus/viewer existing.
3. Pilih PPG Online. Dashboard meneruskan identitas tab yang sama ke `/ppg-online/`; tidak memilih nama lagi. Kunci diperiksa di halaman PPG Online. Jika belum ada, pilihan Set sekarang / Set nanti selalu ditampilkan pada setiap kunjungan sampai PIN dibuat.
4. Setelah masuk, sistem menentukan mode Orang Tua, Guru/Pengurus dan akses pengelolaan dari data server. Pengguna dengan beberapa peran dapat berpindah mode. Set nanti tetap mengizinkan fitur sesuai kewenangan, termasuk operasional kelas.
5. Konsultasi/komunikasi wajib mempunyai dan memverifikasi kunci. Set nanti tidak tersedia untuk komunikasi. PIN yang sudah diverifikasi saat masuk PPG langsung membuka komunikasi di sesi tersebut; pengguna tidak membuat PIN kedua. Kunci komunikasi menghapus token privat dari memori dan mencabutnya di server tanpa menutup laporan/kelas.
6. Pilihan modul kembali ke Dashboard dengan identitas yang sama. Keluar akun mencabut sesi pilihan nama dan membersihkan data tab terkait.

## Implementasi

- `ubnb-module-access.js` menyediakan pemilihan identitas dan dialog kunci bersama. Kunci canonical adalah `private.ubnb_login_lock` yang sudah digunakan Dashboard, sehingga PIN existing tidak direset. Pengguna umum/orang tua juga dapat mendaftarkan kunci melalui RPC modul baru tanpa harus menjadi pengurus.
- PIN tidak disimpan di browser. Sesi pilihan nama, entry modul dan grant operasional ditaruh di sessionStorage untuk navigasi satu tab; token komunikasi tetap hanya di memori. Token disimpan sebagai hash di server. Entry modul terikat pada sesi pilihan nama, DID dan jenis modul. Entry tanpa PIN menjadi tidak berlaku jika kunci kemudian dibuat. Entry terverifikasi memeriksa versi kunci.
- `ppg_online_*` RPC memiliki guard entry tersendiri; API komunikasi/foto/kontak/tindak lanjut/push juga memeriksa token PIN privat dan keanggotaan percakapan. PIN canonical memakai bcrypt; percobaan salah dibatasi per akun. Verifikasi berhasil menghapus hitungan kesalahan. Tidak ada tombol “jangan tanyakan lagi” pada alur modul baru.
- Database dipisahkan dari 83 blok PPG yang dahulu berada di `dashboard-kelompok.html`. File inti Database existing dipindahkan tanpa menulis ulang logic data ke `dashboard-core-current.js`. Entrypoint alternatif `dashboard-kelompok-v1.html` memakai portal modul yang sama dan tidak memuat `ppg.js` lagi. Autentikasi Absen baru dipanggil setelah masuk Database dan memakai grant existing.
- Halaman utama PPG adalah `ppg-online.html`, dengan alias `ppg-online/index.html` agar `/ppg-online` dapat diakses sebagai route direktori. Laporan keluarga dan kelas memakai renderer/API yang diuji pada V1.2, dengan guard modul baru.
- Untuk mempertahankan pengaturan PPG existing (kelas, guru, kurikulum, simpatisan, riwayat, export, scope dan persistence), dokumen `ppg-online-workspace.html` memuat runtime PPG existing dengan helper inti Database bersama. Dokumen tersebut disajikan di dalam area Pengelolaan PPG untuk akun yang memang mempunyai hak existing; profil/entry diperiksa oleh server sebelum inisialisasi. Database UI tersembunyi di dokumen ini. Tidak ada penambahan hak pengelolaan bagi orang tua/guru yang sebelumnya tidak mempunyainya; guru tersebut tetap memakai operasional kelas sesuai penugasan pada halaman utama.
- Data kelas, koreksi, audit, revision/concurrency dan sinkronisasi tetap memakai tabel existing. Tidak ada migrasi isi kelas atau perubahan saldo/data operasional.
- Worker notifikasi terpisah `/ppg-online-sw.js`, scope `/ppg-online-push/`, serta manifest Online. Subscription ditandai dengan aplikasi Online agar pengirim mengarahkan klik ke `/ppg-online/?thread=...`. Worker root dan subscription JAWARA tetap tidak diubah.

## Validasi

- `tests/ppg-online-uat.sql`: lulus dengan jamaah/keluarga/penugasan sintetis dan rollback. Mencakup pilih nama tanpa PIN/data modul, status kunci setelah pilih modul, Set nanti untuk orang tua dan guru, laporan/operasional kelas, blok komunikasi/kontak/push tanpa PIN, hash canonical, PIN yang sama untuk kedua modul, penolakan PIN salah dan skip pada akun terkunci, invalidasi entry lama saat membuat kunci, serta isolasi entry modul/identitas.
- `tests/ppg-module-lock.cjs`: lulus untuk dialog bersama, pengingat berulang, Set nanti, konsultasi tanpa opsi skip, PIN existing yang sama, kesalahan PIN, pembatalan dan pembersihan nilai rahasia.
- `tests/ppg-online-flow.cjs`: menjalankan script asli kedua Dashboard, halaman PPG Online, dan workspace di DOM uji dengan API sintetis. Lulus untuk pemisahan PIN/data sampai pemilihan modul, inisialisasi Database, tidak adanya PPG shell di Dashboard, penerusan identitas tanpa login nama kedua, guard konsultasi dan dependensi workspace.
- Suite V1.2 tetap dijalankan untuk regresi laporan/kelas/chat/worker dan pengirim push. Tes pengirim menambahkan deep link Online. Tidak ada komunikasi atau notifikasi dikirim ke jamaah nyata oleh UAT.
- Pengiriman notifikasi pada HP fisik dan biometrik perangkat nyata belum diuji. Dukungan biometrik existing dipertahankan melalui Edge Function existing, bukan dibuat ulang.

Advisor Supabase juga diperiksa. RPC guarded SECURITY DEFINER tetap memunculkan peringatan executable; tabel entry dan token privat memakai RLS tanpa policy langsung secara sengaja. Temuan tersebut tidak diklaim hilang seluruhnya. Preview browser lokal terakhir tidak dapat dibuka karena koneksi server preview ditolak; pengujian antarmuka yang lulus adalah suite DOM dokumen asli.

## Status penerapan

RPC/tabel Online bersifat tambahan; migrasi backend telah diterapkan dan UAT di-rollback. Alur halaman produksi belum diubah: perubahan frontend berada di branch review/PR #38 sampai persetujuan penerapan. Halaman review V1.1/V1.2 serta endpoint existing tetap tersedia selama transisi.

Pengingat PIN dan login pilih nama mengikuti kebijakan yang diminta: nama adalah pilihan identitas, bukan bukti kepemilikan. Akun yang belum membuat kunci memang boleh mengakses fitur non-komunikasi atas nama tersebut setelah Set nanti.

Jalankan `npm ci --prefix tests` kemudian `npm test --prefix tests`. Jalankan SQL UAT sebagai pemilik database dalam satu transaksi utuh dan pertahankan ROLLBACK.
