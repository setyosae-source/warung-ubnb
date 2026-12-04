# Checkpoint keamanan — 27 November 2026

Sumber: main 2f2414a dan katalog/definisi database langsung. Menggantikan checkpoint 25 November yang tertinggal; jangan menerapkan ulang paket lama dari status tersebut.

## Advisor terbaru

UBNB: ERROR 0, WARN 428 (213 anon definer + 213 authenticated definer + extension 1 + leaked password 1), INFO 84. Panel-system: ERROR 0, WARN 16 (7 + 8 + password 1), INFO 20. Warning tetap dibanding 26 November; bukan bukti seluruh akses aman.

## Tahap terbatas: verifikasi jalur login pengurus lama

Tahap 1 belum selesai. Inventaris 26 November tetap merupakan inventaris awal; klasifikasi berdasarkan nama saja belum cukup. Run ini meninjau isi empat fungsi public dan dua helper private, serta pemanggil pada main terbaru.

| Fungsi | Klasifikasi dan bukti | Prioritas |
|---|---|---|
| dashboard_pengurus_profile | Perlu guard/review: menerima DID, mengembalikan nama/scope/peran/can_edit tanpa verifikasi sesi di badan fungsi. Pemanggil dashboard-core.js baris 236/540, dashboard-kelompok.html 1921/2225, peninjau-daerah.html 1909/2214, ubaid/acara.html 1860. Respons ini tidak boleh menjadi bukti identitas. | P1 |
| dashboard_login_lock_set_pin | Perlu guard: hanya memeriksa pengurus aktif dan format PIN serta belum adanya kunci. Tidak membuktikan kepemilikan DID sebelum memasang PIN pertama dan menerbitkan grant. Risiko pendaftaran kunci oleh pihak lain; belum diuji eksploitasi pada akun nyata. Pemanggil assets/js/dashboard-current.js:3155. | P1 |
| dashboard_login_lock_verify_pin | Publik diperlukan untuk login, review lanjutan: crypt terhadap hash dan pembatasan 5 kegagalan/10 menit sudah ada; penerbitan grant 8 jam. Scope, konkurensi limit, status aktif dan konsumsi grant belum selesai diverifikasi. | P1 |
| dashboard_login_lock_status | Perlu guard/review privasi: DID mengungkap status/metode/waktu verifikasi. Pemeriksaan FOUND setelah SELECT count tidak membuktikan keberadaan record lock; kandidat bug fungsional, belum diubah. | P1 |
| private.ubnb_pengurus_active | Internal: hanya memeriksa keberadaan pengurus aktif, bukan identitas pemanggil. | P2 |
| private.ubnb_login_issue_grant | Internal: token acak 32 byte, simpan SHA256, expiry 8 jam; helper mempercayai DID dari pemanggil, sehingga guard wajib di endpoint penerbitnya. | P1 |

## Perubahan dan pengujian

Tidak ada perubahan perilaku database/frontend; tidak ada data finansial, data pengguna, akun atau kredensial dipublikasikan. Pemeriksaan berupa pembacaan definisi database dan pencocokan referensi main. Tidak menjalankan fungsi mutasi, membuat fixture, atau mengeluarkan grant. Uji positif/negatif dalam transaksi rollback belum dilakukan; wajib dilakukan saat menyiapkan pengganti. Tidak ada akun uji dibuat. Rollback dokumentasi dengan revert commit.

## Berikutnya

Selesaikan pemetaan sesi/grant pengurus dan seluruh pemanggil sebelum membatasi endpoint. Siapkan pembuktian identitas untuk enrollment PIN pertama dan pengikatan DID; publikasikan frontend pengganti dan verifikasi situs sebelum pembatasan database. Jangan mencabut jalur lama sekarang. Inventaris fungsi lain, panel/perangkat, scope editor, keuangan dan regresi masih belum selesai. pg_net tidak disentuh; perlindungan password bocor belum diaktifkan, tidak ada perubahan paket/biaya.


# Pembaruan 28 November 2026

Main terbaru yang diamati: f3e29e2085329e6ee261c9630f06b4b9d2221d02. Tahap 1 tetap belum selesai; tidak ada pembatasan login baru diaktifkan.

Advisor langsung: UBNB ERROR 0, WARN 446 (222 anon definer + 222 authenticated definer + extension 1 + password 1), INFO 97. Panel ERROR 0, WARN 16 (7+8+1), INFO 20. UBNB naik 18 warning dibanding kemarin; penyebab individual belum dipastikan. Query katalog memastikan tabel public UBNB tanpa RLS = 0.

Bukti tambahan dari definisi database:
- dashboard_login_lock_grant_check memanggil private.ubnb_login_grant_valid. Helper mengikat hash token pada DID dan expiry; tidak memeriksa pengurus masih aktif. Ini kandidat kebutuhan pencabutan saat peran berubah, bukan perubahan yang sudah diterapkan.
- private.ubnb_secure_actor membaca sesi ber-fingerprint kredensial lewat x-ubnb-staff, atau fallback sesi dk_attendance_session lewat x-ubnb-dk. Tidak membaca grant Kunci Login. Jadi validitas grant tidak otomatis memberi sesi staff terverifikasi.
- private.ubnb_assert_editor mengikat pengurus_did bila tersedia; admin/pemilik dikecualikan, fallback lain mencocokkan nama/username dengan nama jamaah. Pencocokan nama belum merupakan identitas unik dan perlu pengganti berbasis pemetaan akun eksplisit.
- ubnb_assert_legacy_editor juga memiliki fallback pencocokan nama. Keduanya masuk kategori internal perlu penguatan P1; jangan memotong fallback sebelum pemetaan dan pengganti tersedia.

Pengujian: BEGIN, SET LOCAL ROLE anon, headers kosong dan JWT role anon; dashboard_login_lock_grant_check untuk DID/token sintetis tidak valid mengembalikan ok=false; ROLLBACK berhasil. Tidak ada fixture akun, grant, transaksi finansial atau data pengguna dibuat. Uji positif dan lintas akun belum selesai. Pembacaan assets/js/dashboard-core.js lewat konektor mengembalikan konten kosong; tidak dipakai sebagai bukti pemanggil terbaru. Referensi pemanggil 27 November bersifat historis sampai diverifikasi ulang dari checkout terbaru.

Perubahan run ini hanya checkpoint. Rollback: revert commit dokumentasi. Berikutnya: ambil checkout main baru untuk pemanggil sesi aktual, periksa schema sesi dan pemetaan staff-pengurus, buat fixture terisolasi dalam rollback untuk uji positif/negatif sebelum menyiapkan guard pengganti. Inventaris menyeluruh, panel/perangkat, keuangan dan regresi tetap belum selesai. Tidak ada klaim seluruh warning aman; pg_net dan paket biaya tidak diubah.


# Pembaruan 30 November 2026

Checkout main baru berhasil diambil, head awal 2102195464ed8036381a43235149085018e7089a. Tahap terbatas hari ini: pengujian grant positif/negatif terisolasi dan verifikasi pemanggil, bagian tahap 1 yang belum selesai.

Advisor langsung: UBNB ERROR 0, WARN 480 (239 anon definer +239 authenticated definer +extension1 +password1), INFO105. Panel ERROR0, WARN16 (7+8+1), INFO20. UBNB +34 warning dibanding pemeriksaan 28 November; belum ada atribusi individual dan belum dinyatakan aman.

Uji database nyata dalam BEGIN/ROLLBACK: dua grant sintetis dimasukkan ke private.ubnb_login_unlock_grant menggunakan DID fiktif yang tidak terkait akun; satu belum kedaluwarsa, satu sudah kedaluwarsa. Sebagai role anon dengan headers kosong dan claims anon, RPC grant_check menghasilkan: token sesuai DID=true; token sama pada DID lain=false; token kedaluwarsa=false. ROLLBACK berhasil, pemeriksaan terpisah remaining_fixture_grants=0. Tidak ada akun uji, pengguna aktual, atau transaksi finansial dibuat/diubah. Token fixture tidak memberi akses akun nyata dan tidak dipublikasikan.

Bukti pemanggil terbaru: assets/js/dashboard-current.js:2961 memanggil grant_check dengan CU.did dan token tersimpan; kegagalan menghapus grant dari sessionStorage. Enrollment PIN masih dirujuk pada baris3155. Ini memverifikasi pengecekan DID/expiry, bukan membuktikan enrollment PIN aman atau identitas pengurus valid. Helper grant masih tidak mensyaratkan status pengurus aktif; uji positif DID sintetis juga menunjukkan grant sendiri bukan bukti status pengurus.

Tidak ada perubahan perilaku produksi pada run ini; hasil teknis adalah uji regresi positif/negatif yang sebelumnya belum dijalankan serta checkout/pemanggil terbaru. Rollback data uji selesai dan diverifikasi; rollback dokumentasi dengan revert commit. Belum ada frontend pengganti dipublikasikan atau guard baru diaktifkan. Pekerjaan berikut: pemetaan staff-pengurus unik dan uji sesi editor lintas akun; selesaikan klasifikasi fungsi termasuk penambahan baru sebelum menyatakan tahap1 selesai. pg_net, Auth password setting dan biaya tidak diubah.


# Pembaruan 3 Desember 2026

Main remote terbaru diperiksa: 3a042308e58d3c24c4c76b3bd04a32ed76b40585. Checkpoint dibaca ulang dari main. Tahap1 masih belum selesai. Lingkup terbatas: prasyarat pemetaan identitas editor dan regresi anonim; tidak ada guard produksi baru.

Advisor langsung: UBNB ERROR0 WARN542 (270 anon definer +270 authenticated definer +extension1 +password1), INFO114. Panel ERROR0 WARN16 (7+8+1), INFO20. Warning UBNB +62 sejak 30 November; penyebab individual belum ditentukan. Semua tabel public UBNB masih RLS aktif (tanpa RLS=0).

Schema dan definisi guard diverifikasi ulang. private.dk_attendance_session memiliki FK legacy_user_id ke users(id), pengurus_did nullable dan token sebagai PK. Kolom users yang bernama did/jamaah/pengurus tidak ditemukan; ini menunjukkan pemetaan eksplisit tidak tersedia melalui kolom tersebut, bukan bukti tidak adanya tabel pemetaan lain. Sesi DK yang belum kedaluwarsa saat pemeriksaan=0; tidak dapat menyimpulkan semua akun tidak aktif atau login tak digunakan.

private.ubnb_assert_editor masih menerima pengurus_did yang cocok, pengecualian pemilik/admin, dan fallback pencocokan nama. Jangan menghapus fallback hanya karena sesi DK saat ini kosong. Pemetaan identitas berbasis nama tetap prioritas P1 dan memerlukan pemetaan eksplisit serta uji akun sebelum aktivasi.

Uji transaksi rollback sebagai anon, headers kosong dan JWT anon: public.ubnb_secure_session('staff') menghasilkan NULL. Ini membuktikan sesi staff tidak dipulihkan tanpa token pada kasus tersebut, bukan membuktikan seluruh RPC editor aman. Tidak membuat akun/grant/sesi fixture; tidak ada data finansial atau pengguna aktual diubah. Uji positif/lintas akun editor masih belum selesai, karena perlu fixture akun terisolasi yang memenuhi FK dan schema aktual. Tidak menggunakan akun nyata untuk membuat sesi uji.

Perubahan persisten hanya dokumentasi. Rollback dengan revert commit. Berikutnya: petakan tabel penghubung identitas yang mungkin sudah ada, periksa schema minimal users dan trigger, siapkan fixture akun sintetis dalam transaksi rollback untuk guard editor, lalu frontend pengganti sebelum guard database. Inventaris seluruh fungsi dan tahap2–7 belum selesai. Tidak ada klaim target tuntas; tidak ada perubahan pg_net, paket atau biaya.


# Pembaruan 4 Desember 2026

Main terbaru diperiksa: 6619f57674f78d521413f70ab9d55168fecf8cbb. Advisor langsung: UBNB ERROR0 WARN546 (272 anon definer +272 authenticated definer +extension1 +password1), INFO114; panel ERROR0 WARN16 (7+8+1), INFO20. UBNB +4 warning dari 3 Desember, atribusi individual belum selesai.

Tahap terbatas: persiapan dan percobaan fixture editor lintas identitas. Schema users dan trigger audit diperiksa langsung: id GENERATED ALWAYS, username unik, trigger fn_audit_log menyimpan perubahan tanpa kolom rahasia. Tidak ada webhook pada trigger users yang diperiksa. Fixture memakai ID negatif eksplisit untuk menghindari pemakaian sequence dan akun pengguna nyata.

Percobaan pertama ditolak karena identity ALWAYS. Percobaan kedua menggunakan OVERRIDING SYSTEM VALUE, tetapi harness fungsi sementara gagal karena schema pg_temp tidak tersedia pada sesi tersebut. Pengujian dihentikan setelah dua kegagalan; tidak ada hasil positif/lintas akun yang dinyatakan lulus. Kedua transaksi gagal atomik. Pemeriksaan terpisah sesudah masing-masing percobaan membuktikan fixture_users=0, fixture_sessions=0, fixture_audit=0. Tidak ada akun, sesi atau audit fixture tertinggal, tidak ada transaksi finansial aktual diubah.

Guard produksi dan frontend tidak diubah. Tahap1 dan penguatan identitas belum selesai. Kendala terbatas pada harness uji sementara, bukan akses database keseluruhan. Berikutnya: sediakan namespace temporary dengan CREATE TEMP TABLE sebelum membangun harness, atau gunakan harness lokal terisolasi; verifikasi semua hasil dan rollback sebelum menyiapkan perubahan guard. Jangan menganggap hasil gagal sebagai bukti keamanan. Inventaris fungsi baru, pemetaan akun-pengurus, keuangan, panel/perangkat dan regresi tetap terbuka. Rollback run ini sudah terverifikasi pada fixture; dokumentasi dapat direvert. Tidak ada perubahan perlindungan, pg_net, Auth setting atau biaya.
